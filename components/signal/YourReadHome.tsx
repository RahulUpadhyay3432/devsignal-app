"use client";

// "Your read" Home — rebuilt from home-design.png (Claude Design v0.2).
// Top bar (nav) + left CONNECTED SOURCES rail + main (ranked accounts, the move,
// Draft the message) + right rail (Since last time, Recent scans, tracking).
// Wired to REAL data: /api/companion/accounts (accounts + score), /api/signal/home
// (delta + repo), /api/companion/funding (series), /api/companion/draft (the move).
// Honest throughout: real accounts only, why-now = the real score, funding series is
// real-or-absent. Connected sources show only what we actually watch. No em-dashes.

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReadResult, ReadEnrichment } from "@/lib/read/types";
import { deriveBaselineKeywords, deriveDescription } from "@/lib/signal/icp-derive";
import { tierFor as computeTier } from "@/lib/signal/scoring";
import type { FitBand } from "@/lib/signal/types";
import { Streamed, Skeleton, SkeletonText } from "./craft";
import { CockpitNav } from "./CockpitNav";
import { SegmentBar, Ticker } from "./viz";
import { Logo } from "./Logo";

const MONO = "var(--font-geist-mono)";

// Facet chip colours, shared with the Signals feed (engagement=clay, trigger=green,
// competitor=amber, hiring=neutral). One disciplined palette, no extra accents.
const FACET_STYLE: Record<string, { tint: string; border: string; fg: string; icon: string }> = {
  engagement: { tint: "var(--blue-muted)", border: "var(--blue-border)", fg: "var(--blue)", icon: "ph-git-fork" },
  trigger: { tint: "var(--good-tint)", border: "var(--good-line)", fg: "var(--good)", icon: "ph-lightning" },
  competitor: { tint: "var(--warning-muted)", border: "var(--warning)", fg: "var(--warning)", icon: "ph-crosshair" },
  hiring: { tint: "var(--surface-3)", border: "var(--border)", fg: "var(--ink-muted)", icon: "ph-briefcase" },
  fit: { tint: "var(--surface-3)", border: "var(--border)", fg: "var(--ink-muted)", icon: "ph-target" },
};

interface Reach { daysSince: number | null; freshness: string; urgency: string; note: string }
interface AccountRead {
  id: string; name: string; score: number; engagement: string;
  signalDetail: string; via: string; read: string; headlineMove: string;
  facets?: { kind: string; label: string }[];
  reach?: Reach | null;
  outbound?: boolean;   // not warm: a company to reach OUT to (competitor-OSS / hiring / ICP fit)
  lookalikeOf?: string | null;  // matches a served-customer sector ("PhysicsWallah (edtech)")
  fitBand?: string | null;      // does this company NEED the product (strong/weak/none)
  fitReasons?: string[];        // why they fit (the top fired rubric dimensions)
  fitScore?: number | null;     // 0-100 weighted rubric score; null = unknown
  signalScore?: number | null;  // raw signal (== score post-unblend)
}
interface IcpProfile { whoFor: string; buyer: string; techStack: string[]; competitors: string[]; painPoints: string[]; useCases: string[] }
interface Customer { name: string; note?: string }

// Freshness chip tones (clay = hottest, green = fresh, amber = cooling).
function reachTone(freshness: string): { tint: string; fg: string; border: string } {
  if (freshness === "fresh") return { tint: "var(--blue-muted)", fg: "var(--blue)", border: "var(--blue-border)" };
  if (freshness === "recent") return { tint: "var(--good-tint)", fg: "var(--good)", border: "var(--good-line)" };
  return { tint: "var(--warning-muted)", fg: "var(--warning)", border: "var(--warning)" };
}

// A deterministic conversation starter from the lead signal (no LLM). This coaches
// the FOUNDER on what to lead with. Recipient-first: the signal is why they are
// relevant, but the note should open with value for them, not the tracked action.
function openerFor(read: AccountRead): string {
  const facets = read.facets ?? [];
  const lead = facets[0]?.kind;
  const forked = facets.some((f) => f.label.toLowerCase().includes("fork"));
  if (lead === "engagement") {
    return forked
      ? "They are wiring in a tool like yours. Lead with the problem it solves for them, not the fork."
      : "They are scoping tools like yours. Open with the outcome you deliver, not the star.";
  }
  if (lead === "trigger") return "They just hit a public milestone. Tie your note to where they are headed next.";
  if (lead === "competitor") return "They use a competitor's OSS. Lead with your sharpest, most concrete difference.";
  if (lead === "hiring") return "They are hiring in your space. Reach the new lead with a concrete use case, not the job post.";
  return "Lead with the problem you solve for them, not a generic pitch.";
}
interface NewTrigger { account: string; type: string; detail: string }
interface Delta {
  newCompanies?: string[]; starsDelta?: number; freshMentions?: string[];
  newMentions?: string[]; isQuiet?: boolean; snapshotAt?: string; digestSentence?: string | null;
  newTriggers?: NewTrigger[];
}

// A concise "Since last time" line per trigger type (the long launch snippet is not shown).
function triggerLine(t: NewTrigger): string {
  if (t.type === "funding") return `${t.account} ${t.detail.replace(/^Raised/i, "raised a")}`;
  if (t.type === "launch") return `${t.account} just launched a product`;
  return `${t.account}: ${t.detail}`;
}
function freshSignalCount(delta: Delta | null): number {
  if (!delta || delta.isQuiet) return 0;
  return (delta.newTriggers?.length ?? 0) + (delta.newCompanies?.length ?? 0) + (delta.freshMentions?.length ?? 0) + ((delta.starsDelta ?? 0) > 0 ? 1 : 0);
}
interface OverviewCards { warm: number; hiring: number; competitor: number; newThisWeek: number; total: number }
interface Overview { loading?: boolean; cards?: OverviewCards; commentary?: string | null }
// Honest connected-source status from /api/signal/home (real-or-not, never aspirational).
interface SourceStatus { key: string; label: string; live: boolean; hint?: string; mode?: string }

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try { return JSON.parse(text) as Record<string, unknown>; }
  catch { throw new Error(res.ok ? "Unexpected response." : `Request failed (${res.status}).`); }
}

const TIER_CHIP = {
  act: { label: "Act now", tone: "accent" as const },
  heating: { label: "Heating up", tone: "amber" as const },
  watch: { label: "Watch", tone: "neutral" as const },
};
// The quadrant tier (signal AND fit), so a high-signal/no-fit account reads "Watch".
function tierChip(r: AccountRead): { label: string; tone: "accent" | "amber" | "neutral" } {
  return TIER_CHIP[computeTier({ signalScore: r.signalScore ?? r.score, fitScore: r.fitScore, fitBand: (r.fitBand as FitBand | null) ?? undefined })];
}

export function YourReadHome({ accessToken, email, onNavigate, onOpenAccount }: {
  accessToken: string;
  email: string;
  onNavigate: (tab: "companion" | "ask" | "accounts" | "customers" | "signals" | "competitor-signals" | "integrations" | "import" | "agent" | "playbook" | "settings") => void;
  onOpenAccount?: (a: { id: string; name: string }) => void;
}) {
  const [phase, setPhase] = useState<"loading" | "ready" | "empty" | "error">("loading");
  const [reads, setReads] = useState<AccountRead[]>([]);
  const [icpProfile, setIcpProfile] = useState<IcpProfile | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [delta, setDelta] = useState<Delta | null>(null);
  const [repo, setRepo] = useState<string>("");
  const [sources, setSources] = useState<SourceStatus[]>([]);
  const [lastScanAt, setLastScanAt] = useState<string | null>(null);
  const [funding, setFunding] = useState<Record<string, { series: string }>>({});
  const [rescanning, setRescanning] = useState(false);
  const [overview, setOverview] = useState<Overview>({});
  const [error, setError] = useState("");
  const [nudgeDismissed, setNudgeDismissed] = useState(false);
  // First-scan (empty cockpit): derive an ICP from the baseline + run the existing scan.
  const [baseline, setBaseline] = useState<{ readResult: ReadResult; enrichment?: ReadEnrichment } | null>(null);
  const [scanKeywords, setScanKeywords] = useState<string[]>([]);
  const [kwDraft, setKwDraft] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState("");

  const auth = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };

  const loadFunding = useCallback(async (names: string[]) => {
    if (!names.length) return;
    try {
      const res = await fetch("/api/companion/funding", { method: "POST", headers: auth, body: JSON.stringify({ companies: names }) });
      const data = await readJson(res);
      if (data.stages) setFunding(data.stages as Record<string, { series: string }>);
    } catch { /* funding is optional enrichment */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const load = useCallback(async () => {
    setPhase("loading");
    setError("");
    try {
      const [accRes, homeRes] = await Promise.all([
        fetch("/api/companion/accounts", { method: "POST", headers: auth }),
        fetch("/api/signal/home", { headers: { Authorization: `Bearer ${accessToken}` } }),
      ]);
      const acc = await readJson(accRes);
      if (acc.error) { setError(String(acc.error)); setPhase("error"); return; }
      const list = (acc.reads as AccountRead[]) ?? [];
      setReads(list);
      setIcpProfile((acc.icpProfile as IcpProfile | null) ?? null);
      setCustomers((acc.customers as Customer[]) ?? []);

      const home = await readJson(homeRes).catch(() => ({} as Record<string, unknown>));
      setDelta((home.lastDelta as Delta) ?? null);
      setSources((home.sources as SourceStatus[]) ?? []);
      setLastScanAt((home.lastScanAt as string) ?? null);
      const bl = home.baseline as { readResult?: ReadResult; enrichment?: ReadEnrichment } | undefined;
      const rr = bl?.readResult ?? null;
      setBaseline(rr ? { readResult: rr, enrichment: bl?.enrichment } : null);
      setRepo(rr?.repo?.fullName ?? "");
      // Empty cockpit + a baseline: seed the first-scan keywords from the read (keep edits).
      if (!list.length && rr) {
        setScanKeywords((prev) => (prev.length ? prev : deriveBaselineKeywords(rr, bl?.enrichment)));
      }

      setPhase(list.length ? "ready" : "empty");
      void loadFunding(list.map((r) => r.name));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your read.");
      setPhase("error");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, loadFunding]);

  useEffect(() => { void load(); }, [load]);

  // Proactive "weekly read": metric cards + one AI commentary that ties the signals
  // together, loaded once the accounts are ready. Cached server-side, so this is cheap
  // on repeat loads. On failure the panel simply does not render (honest).
  useEffect(() => {
    if (phase !== "ready") return;
    let cancelled = false;
    setOverview({ loading: true });
    (async () => {
      try {
        const res = await fetch("/api/signal/overview", { method: "POST", headers: auth });
        const json = await readJson(res);
        if (cancelled) return;
        if (json.error || !json.cards) { setOverview({}); return; }
        setOverview({ cards: json.cards as OverviewCards, commentary: (json.commentary as string | null) ?? null });
      } catch { if (!cancelled) setOverview({}); }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, lastScanAt]);

  async function rescan() {
    if (rescanning) return;
    setRescanning(true);
    try {
      await fetch("/api/signal/rescan", { method: "POST", headers: { Authorization: `Bearer ${accessToken}` } });
      await load();
    } catch { /* keep current view on failure */ }
    setRescanning(false);
  }

  // Run the FIRST account scan from the empty cockpit. Reuses /api/signal/scan
  // (which sets the ICP via applyICP), then reloads so the cockpit populates.
  async function runFirstScan() {
    if (scanning || !baseline) return;
    if (scanKeywords.length === 0) { setScanError("Add at least one keyword to scan."); return; }
    setScanError("");
    setScanning(true);
    try {
      const description = deriveDescription(baseline.readResult, baseline.enrichment);
      const res = await fetch("/api/signal/scan", {
        method: "POST", headers: auth,
        body: JSON.stringify({ icp: { description, keywords: scanKeywords, repo: baseline.readResult.repo.fullName } }),
      });
      const data = await readJson(res);
      if (data.error) { setScanError(String(data.error)); setScanning(false); return; }
      await load();
    } catch {
      setScanError("The scan failed. Try again.");
    }
    setScanning(false);
  }
  const addKeyword = () => {
    const v = kwDraft.trim().toLowerCase();
    if (v.length > 1 && !scanKeywords.includes(v)) setScanKeywords([...scanKeywords, v]);
    setKwDraft("");
  };
  const removeKeyword = (k: string) => setScanKeywords(scanKeywords.filter((x) => x !== k));

  const dateLabel = new Date().toLocaleDateString("en-GB", { weekday: "long", month: "long", day: "numeric" });
  const topName = reads[0]?.name ?? "";

  return (
    <div style={{ minHeight: "100vh", backgroundColor: "var(--canvas)", fontFamily: "var(--font-geist-sans)", color: "var(--ink)" }}>
      <div style={{ width: "100%", display: "flex", alignItems: "stretch", minHeight: "100vh" }}>
        <CockpitNav active="companion" email={email} onNavigate={onNavigate} context={<ConnectedSources sources={sources} repo={repo} />} />

        {/* Main column */}
        <main style={{ flex: 1, minWidth: 0, padding: "26px 28px" }}>
          {/* Header */}
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "16px", marginBottom: "18px" }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "11.5px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "7px" }}>
                <span style={{ color: "var(--blue)" }}>●</span> {dateLabel}
              </div>
              <h1 style={{ fontSize: "28px", fontWeight: 700, letterSpacing: "-0.03em", margin: "0 0 6px" }}>Your read</h1>
              <p style={{ fontSize: "14.5px", color: "var(--ink-muted)", margin: 0, lineHeight: 1.5 }}>
                {reads.length > 0
                  ? <>{reads.length} {reads.length === 1 ? "account" : "accounts"} ranked by why-now. <span style={{ color: "var(--ink)", fontWeight: 600 }}>{topName}</span> is the one to act on today.</>
                  : "Run a scan to surface the accounts worth your time."}
              </p>
            </div>
            <button onClick={rescan} disabled={rescanning} className="ds-press" style={{
              display: "inline-flex", alignItems: "center", gap: "8px", flexShrink: 0,
              backgroundColor: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: "9px",
              padding: "9px 14px", fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600,
              color: "var(--ink)", cursor: rescanning ? "default" : "pointer", boxShadow: "0 1px 2px rgba(0,0,0,.03)",
            }}>
              <i className="ph ph-arrows-clockwise" style={{ fontSize: "15px" }} aria-hidden="true" /> {rescanning ? "Rescanning…" : "Rescan"}
            </button>
          </div>

          {!nudgeDismissed && freshSignalCount(delta) > 0 && (
            <NudgeBanner delta={delta!} onDismiss={() => setNudgeDismissed(true)} onView={() => onNavigate("signals")} />
          )}

          <AskBox topName={topName} onNavigate={onNavigate} />

          {phase === "ready" && <WeeklyRead overview={overview} reads={reads} />}
          {phase === "ready" && reads.length > 0 && <WeeklyPlanCard reads={reads} onOpen={(a) => onOpenAccount?.(a)} />}

          {phase === "loading" && <AccountsLoading />}
          {phase === "error" && <Muted tone="danger" style={{ marginTop: "20px" }}>{error}</Muted>}
          {phase === "empty" && (
            <FirstScanCard
              repo={repo} hasBaseline={!!baseline} keywords={scanKeywords}
              kwDraft={kwDraft} setKwDraft={setKwDraft} onAddKw={addKeyword} onRemoveKw={removeKeyword}
              onScan={() => void runFirstScan()} scanning={scanning} error={scanError}
            />
          )}

          {phase === "ready" && (() => {
            // Fit-first split: ACT NOW = a real fit WITH a live signal (engagement / hiring /
            // trigger / competitor); WATCHING = a real fit with NO signal yet (the proactive
            // watchlist of customer lookalikes + ICP fits we are watching for movement). The
            // "fit" facet is the fit itself, NOT a live signal, so it does not count here.
            const LIVE_SIGNAL = new Set(["engagement", "hiring", "trigger", "competitor"]);
            const hasSignal = (r: AccountRead) => (r.facets ?? []).some((f) => LIVE_SIGNAL.has(f.kind));
            const actNow = reads.filter(hasSignal);
            // WATCHING is a FIT bucket, so rank it by fit (strongest ideal first), not by
            // the signal score it does not have yet.
            const watching = reads.filter((r) => !hasSignal(r)).sort((a, b) => (b.fitScore ?? -1) - (a.fitScore ?? -1));
            return (
              <>
                {actNow.length > 0 && (
                  <>
                    <SectionLabel icon="ph-fill ph-lightning" text="Showing a signal" hint="A live public signal right now, strongest fits first. The tier badge shows which are a real fit to act on." />
                    <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "12px" }}>
                      {actNow.map((r, i) => (
                        <div key={r.id} className="ds-row-in" style={{ animationDelay: `${Math.min(i, 12) * 35}ms` }}>
                          <AccountRow
                            read={r}
                            rank={i + 1}
                            series={funding[r.name]?.series}
                            onOpen={() => onOpenAccount?.({ id: r.id, name: r.name })}
                          />
                        </div>
                      ))}
                    </div>
                  </>
                )}
                {watching.length > 0 && <OutboundSection reads={watching} profile={icpProfile} customers={customers} onOpen={(a) => onOpenAccount?.(a)} />}
              </>
            );
          })()}
        </main>

        <RightRail delta={delta} lastScanAt={lastScanAt} rescanning={rescanning} accountCount={reads.length} repo={repo} accessToken={accessToken} />
      </div>
    </div>
  );
}

// ─── First-scan card (empty cockpit) ─────────────────────────────────────────
// Turns the dead empty state into the action a new user CAN take: derive the ICP
// from their baseline read and run the existing scan to populate the cockpit.

function FirstScanCard({ repo, hasBaseline, keywords, kwDraft, setKwDraft, onAddKw, onRemoveKw, onScan, scanning, error }: {
  repo: string; hasBaseline: boolean; keywords: string[];
  kwDraft: string; setKwDraft: (v: string) => void; onAddKw: () => void; onRemoveKw: (k: string) => void;
  onScan: () => void; scanning: boolean; error: string;
}) {
  if (!hasBaseline) {
    return (
      <div className="ds-soft-card" style={{ marginTop: "20px", borderRadius: "14px", padding: "22px 24px", maxWidth: "640px" }}>
        <p style={{ margin: 0, fontSize: "14.5px", color: "var(--ink-muted)", lineHeight: 1.55 }}>
          Run your first read to get started. Once your repo is read, we will find the accounts engaging it.
        </p>
      </div>
    );
  }
  return (
    <div className="ds-soft-card" style={{ marginTop: "20px", borderRadius: "14px", padding: "22px 24px", maxWidth: "640px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "8px" }}>
        <div style={{ width: "32px", height: "32px", borderRadius: "9px", backgroundColor: "var(--blue-muted)", border: "1px solid var(--blue-border)", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <i className="ph-fill ph-target" style={{ fontSize: "16px", color: "var(--blue)" }} aria-hidden="true" />
        </div>
        <h2 style={{ fontSize: "18px", fontWeight: 700, letterSpacing: "-0.02em", margin: 0 }}>Find the accounts engaging your repo</h2>
      </div>
      <p style={{ fontSize: "14px", color: "var(--ink-muted)", lineHeight: 1.55, margin: "0 0 18px" }}>
        We will scan {repo ? <span style={{ color: "var(--ink)", fontWeight: 600 }}>{repo}</span> : "your repo"} for who is starring, forking, and hiring in your space. Tune the keywords if you like.
      </p>

      <div style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "9px" }}>Keywords</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "7px", marginBottom: "16px" }}>
        {keywords.map((k) => (
          <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12.5px", fontWeight: 500, color: "var(--ink-muted)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "7px", padding: "4px 9px" }}>
            {k}
            <button onClick={() => onRemoveKw(k)} aria-label={`Remove ${k}`} style={{ background: "none", border: "none", cursor: "pointer", padding: 0, display: "flex", color: "var(--ink-subtle)" }}>
              <i className="ph ph-x" style={{ fontSize: "11px" }} aria-hidden="true" />
            </button>
          </span>
        ))}
        <input
          value={kwDraft}
          onChange={(e) => setKwDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onAddKw(); } }}
          placeholder="add keyword"
          style={{ width: "120px", fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", color: "var(--ink)", backgroundColor: "transparent", border: "1px dashed var(--border-strong)", borderRadius: "7px", padding: "4px 9px", outline: "none" }}
        />
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
        <button onClick={onScan} disabled={scanning || keywords.length === 0} className="ds-press" style={{
          display: "inline-flex", alignItems: "center", gap: "8px",
          backgroundColor: "var(--blue)", color: "#fff", border: "none", borderRadius: "9px", padding: "11px 18px",
          fontFamily: "var(--font-geist-sans)", fontSize: "14px", fontWeight: 600,
          cursor: scanning || keywords.length === 0 ? "default" : "pointer", boxShadow: "var(--accent-shadow)",
          opacity: keywords.length === 0 ? 0.6 : 1,
        }}>
          <i className={`ph-fill ${scanning ? "ph-spinner-gap" : "ph-magnifying-glass"}`} style={{ fontSize: "15px", animation: scanning ? "spin-slow 700ms linear infinite" : undefined }} aria-hidden="true" />
          {scanning ? `Scanning ${repo || "your repo"}…` : "Find my accounts"}
        </button>
        {error && <span style={{ fontSize: "12.5px", color: "var(--danger)" }}>{error}</span>}
      </div>
    </div>
  );
}

// ─── Weekly read (proactive: metric cards + AI commentary) ───────────────────
// The dashboard greeting: honest counts of what we have + one AI line tying the
// signals together. Cards are real counts; commentary loads in and hides on failure.

function WeeklyRead({ overview, reads }: { overview: Overview; reads: AccountRead[] }) {
  const c = overview.cards;
  const cards: { label: string; value: number; icon: string; tone: "accent" | "neutral" | "good" }[] = c
    ? [
        { label: "Engaging your repo", value: c.warm, icon: "ph-git-fork", tone: "accent" },
        { label: "Hiring in your space", value: c.hiring, icon: "ph-briefcase", tone: "neutral" },
        { label: "On a competitor", value: c.competitor, icon: "ph-swap", tone: "neutral" },
        { label: "New this week", value: c.newThisWeek, icon: "ph-sparkle", tone: "good" },
      ]
    : [];

  // The glanceable answer: the shape of the surfaced read, split into act-now (a real
  // fit WITH a live signal) vs watching (a fit, no signal yet). Real counts from reads.
  const LIVE_SIGNAL = new Set(["engagement", "hiring", "trigger", "competitor"]);
  const actNow = reads.filter((r) => (r.facets ?? []).some((f) => LIVE_SIGNAL.has(f.kind))).length;
  const watching = reads.length - actNow;

  return (
    <div style={{ marginTop: "20px" }}>
      {reads.length > 0 && (
        <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "15px 17px", marginBottom: "10px" }}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "10px", flexWrap: "wrap", marginBottom: "12px" }}>
            <span style={{ fontSize: "10.5px", fontWeight: 700, color: "var(--ink-subtle)" }}>Your read right now</span>
            <span style={{ fontSize: "13px", color: "var(--ink-muted)" }}>
              <span style={{ color: "var(--ink)", fontWeight: 700 }}>{actNow}</span> showing a signal{watching > 0 ? <>, <span style={{ color: "var(--ink)", fontWeight: 700 }}>{watching}</span> watching</> : null}
            </span>
          </div>
          <SegmentBar
            height={12}
            segments={[
              { value: actNow, tone: "accent", label: "Signal now" },
              { value: watching, tone: "neutral", label: "Watching" },
            ]}
          />
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "10px" }}>
        {cards.length === 0 && overview.loading
          ? [0, 1, 2, 3].map((i) => (
              <div key={i} className="ds-soft-card" style={{ borderRadius: "12px", padding: "13px 15px" }}>
                <Skeleton w="62%" h={10} style={{ marginBottom: "12px" }} />
                <Skeleton w={34} h={22} />
              </div>
            ))
          : cards.map((card) => (
              <div key={card.label} className="ds-soft-card" style={{ borderRadius: "12px", padding: "13px 15px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "7px", marginBottom: "8px" }}>
                  <i className={`ph ${card.icon}`} style={{ fontSize: "14px", color: card.tone === "accent" ? "var(--blue)" : card.tone === "good" ? "var(--good)" : "var(--ink-subtle)" }} aria-hidden="true" />
                  <span style={{ fontSize: "11px", fontWeight: 500, color: "var(--ink-subtle)", lineHeight: 1.25 }}>{card.label}</span>
                </div>
                <div style={{ fontSize: "24px", fontWeight: 700, letterSpacing: "-0.02em", color: "var(--ink)", fontVariantNumeric: "tabular-nums" }}><Ticker value={card.value} /></div>
              </div>
            ))}
      </div>

      {(overview.loading || overview.commentary) && (
        <div style={{ marginTop: "10px", border: "1px solid var(--blue-border)", borderRadius: "13px", backgroundColor: "var(--blue-muted)", padding: "14px 16px", display: "flex", gap: "11px", alignItems: "flex-start" }}>
          <i className="ph-fill ph-sparkle" style={{ fontSize: "16px", color: "var(--blue)", marginTop: "1px", flexShrink: 0 }} aria-hidden="true" />
          {overview.loading && !overview.commentary ? (
            <span style={{ fontSize: "13.5px", color: "var(--ink-subtle)", lineHeight: 1.55 }}>Reading your week<span className="ds-caret" aria-hidden="true" /></span>
          ) : (
            <div style={{ maxWidth: "720px" }}>
              <div style={{ fontSize: "10px", fontWeight: 600, color: "var(--blue-hover)", marginBottom: "5px" }}>What your signals say</div>
              <Streamed as="p" text={overview.commentary ?? ""} style={{ margin: 0, fontSize: "14px", lineHeight: 1.6, color: "var(--ink)" }} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Connected sources (the contextual panel beside the shared nav rail) ──────

// Honest: a green dot ONLY on a source the pipeline genuinely watches for this user.
// A not-live source (social until the worker feeds it, funding without search) shows a
// muted "connect"/hint, never a fake green dot. Icons are accurate: HN + forums (not
// Discord, which we do not query), a briefcase for public hiring boards (not LinkedIn).
const SOURCE_ICON: Record<string, string> = {
  github: "ph-github-logo",
  forums: "ph-chats-circle",
  hiring: "ph-briefcase",
  funding: "ph-lightning",
  social: "ph-share-network",
};
const SOURCE_FALLBACK: SourceStatus[] = [
  { key: "github", label: "GitHub repo", live: false, hint: "add your repo" },
  { key: "forums", label: "HN + forums", live: true },
  { key: "hiring", label: "Hiring boards", live: true },
  { key: "funding", label: "Funding + launches", live: true },
  { key: "social", label: "Twitter + Reddit", live: false, hint: "connect" },
];

function ConnectedSources({ sources, repo }: { sources: SourceStatus[]; repo: string }) {
  const rows = sources.length ? sources : SOURCE_FALLBACK;
  return (
    <div>
      <div style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "12px" }}>
        Connected sources
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: "13px" }}>
        {rows.map((s) => (
          <SourceRow
            key={s.key}
            icon={SOURCE_ICON[s.key] ?? "ph-circle"}
            label={s.key === "github" && s.live ? (repo || s.label) : s.label}
            live={s.live}
            hint={s.hint}
            mode={s.mode}
          />
        ))}
      </div>
    </div>
  );
}

function SourceRow({ icon, label, live, hint, mode }: { icon: string; label: string; live: boolean; hint?: string; mode?: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "9px", fontSize: "12.5px", color: "var(--ink-muted)" }}>
      <i className={`ph ${icon}`} style={{ fontSize: "15px", color: live ? "var(--ink)" : "var(--ink-placeholder)" }} aria-hidden="true" />
      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: live ? "var(--ink-muted)" : "var(--ink-placeholder)" }}>{label}</span>
      {live ? (
        <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
          {mode && <span style={{ fontSize: "9.5px", color: "var(--ink-subtle)" }}>{mode}</span>}
          <i className="ph-fill ph-circle" style={{ fontSize: "7px", color: "var(--good)" }} aria-hidden="true" />
        </span>
      ) : (
        <span style={{ fontSize: "10px", color: "var(--ink-placeholder)" }}>{hint || "not connected"}</span>
      )}
    </div>
  );
}

// ─── New-data nudge (the background scrapers surfaced something) ──────────────
// The cron rescan runs in the background and folds new public triggers into the
// accounts. When the user opens the cockpit, this surfaces "new data came through"
// from the latest delta. Dismissible; honest (only when real fresh signals exist).

function NudgeBanner({ delta, onDismiss, onView }: { delta: Delta; onDismiss: () => void; onView: () => void }) {
  const n = freshSignalCount(delta);
  const headline = delta.newTriggers && delta.newTriggers.length
    ? triggerLine(delta.newTriggers[0])
    : (delta.digestSentence?.trim() || `${n} new signal${n === 1 ? "" : "s"} since your last scan`);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "14px", padding: "12px 15px", borderRadius: "12px", backgroundColor: "var(--good-tint)", border: "1px solid var(--good-line)", animation: "rise .3s var(--ease) both" }}>
      <i className="ph-fill ph-bell-ringing" style={{ fontSize: "17px", color: "var(--good)", flexShrink: 0 }} aria-hidden="true" />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: "13.5px", fontWeight: 600, color: "var(--ink)", lineHeight: 1.4 }}>New data came through</div>
        <div style={{ fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{headline}</div>
      </div>
      <button onClick={onView} className="ds-press" style={{ flexShrink: 0, fontSize: "12.5px", fontWeight: 600, color: "var(--good)", background: "var(--surface-1)", border: "1px solid var(--good-line)", borderRadius: "8px", padding: "6px 12px", cursor: "pointer", fontFamily: "var(--font-geist-sans)" }}>
        View signals
      </button>
      <button onClick={onDismiss} aria-label="Dismiss" style={{ flexShrink: 0, background: "none", border: "none", cursor: "pointer", padding: "4px", display: "flex", color: "var(--ink-subtle)" }}>
        <i className="ph ph-x" style={{ fontSize: "14px" }} aria-hidden="true" />
      </button>
    </div>
  );
}

// ─── Ask box ─────────────────────────────────────────────────────────────────

function AskBox({ topName, onNavigate }: { topName: string; onNavigate: (t: "ask" | "signals") => void }) {
  const chips = [
    topName ? `Why is ${topName} #1?` : "Who are my warmest accounts?",
    "What changed since Friday?",
    "Who's gone quiet?",
  ];
  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: "13px", backgroundColor: "var(--surface-1)", boxShadow: "var(--shadow-card)", padding: "13px 15px" }}>
      <button onClick={() => onNavigate("ask")} className="ws-row" style={{ width: "100%", display: "flex", alignItems: "center", gap: "11px", background: "transparent", border: "none", cursor: "pointer", textAlign: "left", padding: 0 }}>
        <i className="ph-fill ph-sparkle" style={{ fontSize: "17px", color: "var(--blue)" }} aria-hidden="true" />
        <span style={{ flex: 1, fontSize: "14.5px", color: "var(--ink-subtle)" }}>Ask about any account or signal…</span>
        <kbd style={{ fontFamily: MONO, fontSize: "11px", color: "var(--ink-subtle)", border: "1px solid var(--border)", borderRadius: "5px", padding: "2px 6px", backgroundColor: "var(--surface-2)" }}>Chat</kbd>
      </button>
      <div style={{ display: "flex", gap: "7px", marginTop: "12px", flexWrap: "wrap" }}>
        {chips.map((c) => (
          <button key={c} onClick={() => onNavigate("ask")} style={{
            fontSize: "12px", fontWeight: 500, color: "var(--ink-muted)", backgroundColor: "var(--surface-2)",
            border: "1px solid var(--border-subtle)", borderRadius: "7px", padding: "5px 10px", cursor: "pointer", fontFamily: "var(--font-geist-sans)",
          }}>{c}</button>
        ))}
        {topName && (
          <button onClick={() => onNavigate("ask")} style={{
            fontSize: "12px", fontWeight: 600, color: "var(--blue-hover)", backgroundColor: "var(--blue-muted)",
            border: "1px solid var(--blue-border)", borderRadius: "7px", padding: "5px 10px", cursor: "pointer", fontFamily: "var(--font-geist-sans)",
          }}>Draft outreach to {topName}</button>
        )}
      </div>
    </div>
  );
}

// ─── Account row ─────────────────────────────────────────────────────────────

// "This week" — the 3 accounts to act on now, each with a deterministic opener.
// Forces the outreach cadence founders skip. Top 3 by why-now (already ranked).
function WeeklyPlanCard({ reads, onOpen }: { reads: AccountRead[]; onOpen: (a: { id: string; name: string }) => void }) {
  const picks = reads.slice(0, 3);
  if (!picks.length) return null;
  return (
    <div className="ds-soft-card" style={{ borderRadius: "14px", padding: "18px 20px", marginTop: "20px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "9px", marginBottom: "4px" }}>
        <i className="ph-fill ph-target" style={{ fontSize: "16px", color: "var(--blue)" }} aria-hidden="true" />
        <h3 className="ds-display" style={{ fontSize: "16px", fontWeight: 700, letterSpacing: "-0.01em", margin: 0, color: "var(--ink)" }}>This week</h3>
      </div>
      <p style={{ margin: "0 0 14px", fontSize: "12.5px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>The three worth a note this week. Each has a real reason to hear from you, so lead with what helps them.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
        {picks.map((r, i) => (
          <button key={r.id} onClick={() => onOpen({ id: r.id, name: r.name })} className="ws-row" style={{
            width: "100%", textAlign: "left", display: "flex", alignItems: "flex-start", gap: "11px",
            padding: "11px 13px", borderRadius: "10px", border: "1px solid var(--border-subtle)", backgroundColor: "var(--surface-2)", cursor: "pointer",
          }}>
            <span style={{ flexShrink: 0, fontFamily: MONO, fontSize: "12px", fontWeight: 700, color: "var(--blue)", paddingTop: "2px" }}>{i + 1}</span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <span className="ds-display" style={{ fontSize: "14px", fontWeight: 600, color: "var(--ink)" }}>{r.name}</span>
                {r.reach?.urgency && (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "10.5px", fontWeight: 600, padding: "2px 7px", borderRadius: "6px", ...(() => { const t = reachTone(r.reach!.freshness); return { backgroundColor: t.tint, color: t.fg, border: `1px solid ${t.border}` }; })() }}>
                    <i className="ph-fill ph-clock" style={{ fontSize: "10px" }} aria-hidden="true" />{r.reach.urgency}
                  </span>
                )}
              </div>
              <p style={{ margin: "3px 0 0", fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.45 }}>{openerFor(r)}</p>
            </div>
            <i className="ph ph-arrow-right" style={{ flexShrink: 0, fontSize: "13px", color: "var(--ink-subtle)", paddingTop: "3px" }} aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  );
}

// A small section header (mono-ish display label + hint).
function SectionLabel({ icon, text, hint }: { icon: string; text: string; hint?: string }) {
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: "9px", marginTop: "28px" }}>
      <i className={icon} style={{ fontSize: "15px", color: "var(--blue)", position: "relative", top: "1px" }} aria-hidden="true" />
      <h2 className="ds-display" style={{ fontSize: "17px", fontWeight: 700, letterSpacing: "-0.02em", margin: 0, color: "var(--ink)" }}>{text}</h2>
      {hint && <span style={{ fontSize: "12.5px", color: "var(--ink-subtle)" }}>{hint}</span>}
    </div>
  );
}

// WATCHING — strong fits we are proactively watching: customer lookalikes + ICP fits
// that match who you have won but have not shown a signal yet. When one moves (raises,
// launches, starts hiring, engages), it jumps to Act now. The ICP profile frames who.
function OutboundSection({ reads, profile, customers, onOpen }: { reads: AccountRead[]; profile: IcpProfile | null; customers: Customer[]; onOpen: (a: { id: string; name: string }) => void }) {
  return (
    <div style={{ marginTop: "28px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "9px", marginBottom: "3px" }}>
        <i className="ph-fill ph-binoculars" style={{ fontSize: "16px", color: "var(--ink-muted)" }} aria-hidden="true" />
        <h2 className="ds-display" style={{ fontSize: "17px", fontWeight: 700, letterSpacing: "-0.02em", margin: 0, color: "var(--ink)" }}>Watching</h2>
        <span style={{ fontFamily: MONO, fontSize: "11px", color: "var(--ink-subtle)" }}>{reads.length}</span>
      </div>
      <p style={{ margin: "0 0 12px", fontSize: "13px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>
        Strong fits that match who you have won but have not shown a signal yet. We watch them, so the moment one starts hiring, raises, or engages, it jumps to Act now.
      </p>
      {(profile?.whoFor || customers.length > 0) && (
        <div style={{ margin: "0 0 14px", padding: "11px 14px", borderRadius: "10px", backgroundColor: "var(--surface-2)", border: "1px solid var(--border-subtle)" }}>
          {customers.length > 0 && (
            <p style={{ margin: "0 0 6px", fontSize: "13px", color: "var(--ink)", lineHeight: 1.5 }}>
              <span style={{ fontWeight: 600 }}>You have won</span> {customers.slice(0, 6).map((c) => c.name).join(", ")}. The closest untapped companies are below.
            </p>
          )}
          {profile?.whoFor && (
            <>
              <span style={{ fontSize: "10px", fontWeight: 600, color: "var(--ink-subtle)" }}>Who you should target</span>
              <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--ink)", lineHeight: 1.5 }}>{profile.whoFor}</p>
            </>
          )}
          {profile?.painPoints && profile.painPoints.length > 0 && (
            <p style={{ margin: "4px 0 0", fontSize: "12px", color: "var(--ink-muted)", lineHeight: 1.5 }}>Wedge: {profile.painPoints.slice(0, 3).join(", ")}.</p>
          )}
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        {reads.map((r, i) => (
          <button key={r.id} onClick={() => onOpen({ id: r.id, name: r.name })} className="ws-row" style={{
            width: "100%", textAlign: "left", display: "flex", alignItems: "flex-start", gap: "12px",
            padding: "14px 16px", borderRadius: "12px", border: "1px dashed var(--border)", backgroundColor: "var(--surface-2)", cursor: "pointer",
            animation: "ds-row-in .34s var(--ease) both", animationDelay: `${Math.min(i, 10) * 0.045}s`,
          }}>
            <AccountMark name={r.name} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "9px", flexWrap: "wrap" }}>
                <span className="ds-display" style={{ fontSize: "15px", fontWeight: 600, color: "var(--ink)" }}>{r.name}</span>
                {r.lookalikeOf ? (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "10.5px", fontWeight: 600, padding: "2px 8px", borderRadius: "999px", backgroundColor: "var(--blue-muted)", color: "var(--blue)", border: "1px solid var(--blue-border)" }}>
                    <i className="ph-fill ph-users-three" style={{ fontSize: "10px" }} aria-hidden="true" />Like {r.lookalikeOf}
                  </span>
                ) : (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "10.5px", fontWeight: 600, padding: "2px 8px", borderRadius: "999px", backgroundColor: "var(--surface-3)", color: "var(--ink-muted)", border: "1px solid var(--border)" }}>
                    <i className="ph ph-target" style={{ fontSize: "10px" }} aria-hidden="true" />Outbound fit
                  </span>
                )}
              </div>
              {r.fitReasons && r.fitReasons.length > 0 ? (
                <p style={{ margin: "5px 0 0", fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
                  <span style={{ color: "var(--ink-subtle)", fontWeight: 600 }}>Why they fit: </span>{r.fitReasons[0]}
                </p>
              ) : (
                <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.5 }}>{r.read}</p>
              )}
            </div>
            <span style={{ flexShrink: 0, fontFamily: MONO, fontSize: "12px", color: "var(--ink-subtle)", paddingTop: "3px", whiteSpace: "nowrap" }}>Open →</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function AccountRow({ read, rank, series, onOpen }: {
  read: AccountRead; rank: number; series?: string; onOpen: () => void;
}) {
  const tier = tierChip(read);
  const meta = [series, read.engagement].filter(Boolean).join("  ·  ");
  const facets = read.facets ?? [];
  return (
    <div className="ds-soft-card" style={{ borderRadius: "14px", overflow: "hidden", animation: "ds-row-in .34s var(--ease) both", animationDelay: `${Math.min(rank - 1, 10) * 0.045}s` }}>
      <button onClick={onOpen} className="ws-row" style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", cursor: "pointer", padding: "18px 20px", display: "flex", alignItems: "flex-start", gap: "13px" }}>
        <span style={{ flexShrink: 0, fontFamily: MONO, fontSize: "12.5px", fontWeight: 700, color: "var(--ink-placeholder)", fontVariantNumeric: "tabular-nums", paddingTop: "9px" }}>
          {String(rank).padStart(2, "0")}
        </span>
        <AccountMark name={read.name} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <span className="ds-display" style={{ fontSize: "18.5px", fontWeight: 600, letterSpacing: "-0.01em", color: "var(--ink)" }}>{read.name}</span>
            <TierPill tier={tier} score={read.score} />
            {read.reach?.urgency && (
              <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11px", fontWeight: 600, padding: "3px 9px", borderRadius: "7px", ...(() => { const t = reachTone(read.reach!.freshness); return { backgroundColor: t.tint, color: t.fg, border: `1px solid ${t.border}` }; })() }}>
                <i className="ph-fill ph-clock" style={{ fontSize: "11px" }} aria-hidden="true" />
                {read.reach.urgency}
              </span>
            )}
          </div>
          {meta && <div style={{ fontSize: "12.5px", color: "var(--ink-subtle)", fontWeight: 500, marginTop: "4px" }}>{meta}</div>}
          {facets.length > 0 && (
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "9px" }}>
              {facets.map((f, i) => <FacetChip key={i} kind={f.kind} label={f.label} />)}
            </div>
          )}
          {read.fitReasons && read.fitReasons.length > 0 && (
            <p style={{ fontSize: "13px", color: "var(--ink-subtle)", margin: "8px 0 0", lineHeight: 1.5 }}>
              <span style={{ fontWeight: 600 }}>Why they fit:</span> {read.fitReasons[0]}
            </p>
          )}
          <p style={{ fontSize: "14.5px", color: "var(--ink-muted)", margin: "9px 0 0", lineHeight: 1.55, maxWidth: "680px" }}>{read.read}</p>
        </div>
        <span style={{ flexShrink: 0, fontFamily: MONO, fontSize: "12px", color: "var(--ink-subtle)", paddingTop: "9px", whiteSpace: "nowrap" }}>
          Open the read →
        </span>
      </button>
    </div>
  );
}

function FacetChip({ kind, label }: { kind: string; label: string }) {
  const s = FACET_STYLE[kind] ?? FACET_STYLE.hiring;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", fontWeight: 600, padding: "3px 9px", borderRadius: "7px", backgroundColor: s.tint, color: s.fg, border: `1px solid ${s.border}` }}>
      <i className={`ph ${s.icon}`} style={{ fontSize: "12px" }} aria-hidden="true" />
      {label}
    </span>
  );
}

// Skeleton account rows while the read loads (the companion working, not a spinner).
function AccountsLoading() {
  return (
    <div style={{ marginTop: "20px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13.5px", color: "var(--ink-subtle)", marginBottom: "16px" }}>
        <i className="ph-fill ph-sparkle" style={{ fontSize: "14px", color: "var(--blue)" }} aria-hidden="true" />
        Reading your accounts<span className="ds-caret" aria-hidden="true" />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        {[0, 1, 2].map((i) => (
          <div key={i} className="ds-soft-card" style={{ borderRadius: "14px", padding: "18px 20px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "13px", marginBottom: "12px" }}>
              <Skeleton w={34} h={34} r={9} />
              <Skeleton w={150} h={15} />
              <span style={{ marginLeft: "auto" }}><Skeleton w={72} h={12} /></span>
            </div>
            <SkeletonText lines={2} />
          </div>
        ))}
      </div>
    </div>
  );
}

// Rolls the displayed number to a new value (ease-out) when it CHANGES, e.g. a rescan
// re-grades a score. Static on first render; instant under reduced motion. tabular-nums
// is set on the parent so the width never jitters.
function NumberTicker({ value }: { value: number }) {
  const [display, setDisplay] = useState(value);
  const prev = useRef(value);
  useEffect(() => {
    const from = prev.current, to = value;
    prev.current = to;
    if (from === to) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setDisplay(to); return; }
    const dur = 450, start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / dur);
      setDisplay(Math.round(from + (to - from) * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{display}</>;
}

function AccountMark({ name, url }: { name: string; url?: string | null }) {
  return <Logo name={name} url={url} size={34} radius={9} />;
}

function TierPill({ tier, score }: { tier: { label: string; tone: "accent" | "amber" | "neutral" }; score: number }) {
  const base: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11px", fontWeight: 700, padding: "3px 9px", borderRadius: "999px" };
  const tones: Record<string, React.CSSProperties> = {
    accent: { backgroundColor: "var(--blue)", color: "#fff" },
    amber: { backgroundColor: "var(--warning-muted)", color: "var(--warning)", border: "1px solid var(--warning)" },
    neutral: { backgroundColor: "var(--surface-3)", color: "var(--ink-muted)", border: "1px solid var(--border)" },
  };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
      <span style={{ ...base, ...tones[tier.tone] }}>
        {tier.tone === "accent" && <i className="ph-fill ph-lightning" style={{ fontSize: "10px" }} aria-hidden="true" />}
        {tier.label}
      </span>
      <span style={{ fontFamily: MONO, fontSize: "12px", fontWeight: 600, color: tier.tone === "accent" ? "var(--blue-hover)" : "var(--ink-subtle)", fontVariantNumeric: "tabular-nums" }}>
        why-now <NumberTicker value={Math.round(score)} />
      </span>
    </span>
  );
}

// ─── Right rail ──────────────────────────────────────────────────────────────

function RightRail({ delta, lastScanAt, rescanning, accountCount, repo, accessToken }: { delta: Delta | null; lastScanAt: string | null; rescanning: boolean; accountCount: number; repo: string; accessToken: string }) {
  return (
    <aside style={{ width: "300px", flexShrink: 0, borderLeft: "1px solid var(--border-subtle)", backgroundColor: "var(--surface-2)", padding: "26px 20px", minHeight: "calc(100vh - 56px)", display: "flex", flexDirection: "column", gap: "26px" }}>
      <SinceFriday delta={delta} />
      <AgentDemandCard accessToken={accessToken} />
      {repo && <CommunityPulseCard repo={repo} />}
      <RecentScans lastScanAt={lastScanAt} rescanning={rescanning} accountCount={accountCount} />
      <TrackingSummary accountCount={accountCount} />
    </aside>
  );
}

// Agent demand — what AI agents researched through the user's DevSignal MCP tools. The
// honest core of an "Agent Intent Gateway": captured, never scraped. Ships mostly empty
// today (near-zero agent traffic), with a truthful empty state, so it is a real readiness
// surface, not a fabricated one. Fills as agents call the tools with the user's key.
interface AgentDemand { totalCalls: number; subjects: { subject: string; kind: string; count: number }[]; tools: { tool: string; count: number }[] }

function AgentDemandCard({ accessToken }: { accessToken: string }) {
  const [d, setD] = useState<AgentDemand | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/signal/agent-demand", { headers: { Authorization: `Bearer ${accessToken}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (live && j && typeof j.totalCalls === "number") setD(j as AgentDemand); })
      .catch(() => {});
    return () => { live = false; };
  }, [accessToken]);

  const named = (d?.subjects ?? []).filter((s) => s.subject && (s.kind === "company" || s.kind === "list" || s.kind === "repo"));
  return (
    <div>
      <RailLabel icon="ph-robot">Agent demand</RailLabel>
      {!d || d.totalCalls === 0 ? (
        <p style={{ margin: 0, fontSize: "12.5px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>
          No agent activity yet. When an agent calls your DevSignal tools with your MCP key, what it researches shows up here.
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div style={{ fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
            Agents made <span style={{ color: "var(--ink)", fontWeight: 600 }}>{d.totalCalls}</span> call{d.totalCalls === 1 ? "" : "s"} to your tools recently.
          </div>
          {named.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
              {named.slice(0, 6).map((s, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "12.5px" }}>
                  <span style={{ flex: 1, minWidth: 0, color: "var(--ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.subject}</span>
                  <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)" }}>{s.count}x</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Entry point to the Community Pulse dashboard for the user's OWN repo (the baseline
// repo). A card, not a nav item, so the locked nav (Your read / Chat / Signals) is
// untouched. `repo` is already "owner/repo", so it maps straight to the route.
function CommunityPulseCard({ repo }: { repo: string }) {
  const name = repo.split("/")[1] || "your repo";
  return (
    <div>
      <RailLabel icon="ph-users-three">Community pulse</RailLabel>
      <a
        href={`/community/${repo}`}
        className="ds-press"
        style={{ display: "block", textDecoration: "none", border: "1px solid var(--border-subtle)", borderRadius: "11px", backgroundColor: "var(--surface-1)", padding: "15px" }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "9px" }}>
          <span style={{ flex: 1, fontSize: "13px", color: "var(--ink)", fontWeight: 600 }}>See your community</span>
          <i className="ph ph-arrow-right" style={{ fontSize: "14px", color: "var(--blue)" }} aria-hidden="true" />
        </div>
        <div style={{ fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.5, marginTop: "7px" }}>
          Who is in {name} and what they keep raising.
        </div>
      </a>
    </div>
  );
}

function RailLabel({ icon, children, right }: { icon?: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "11px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "14px" }}>
      {icon && <i className={`ph ${icon}`} style={{ fontSize: "14px" }} aria-hidden="true" />}
      <span>{children}</span>
      {right && <span style={{ marginLeft: "auto" }}>{right}</span>}
    </div>
  );
}

function SinceFriday({ delta }: { delta: Delta | null }) {
  const lines: { icon: string; tint: string; line: string }[] = [];
  if (delta && !delta.isQuiet) {
    for (const t of (delta.newTriggers ?? []).slice(0, 3)) lines.push({ icon: "ph-lightning", tint: "good", line: triggerLine(t) });
    for (const name of (delta.newCompanies ?? []).slice(0, 3)) lines.push({ icon: "ph-plus", tint: "good", line: `${name} entered your read` });
    if ((delta.starsDelta ?? 0) > 0) lines.push({ icon: "ph-arrow-up", tint: "accent", line: `${delta.starsDelta} new stars on your repo` });
    for (const m of (delta.freshMentions ?? []).slice(0, 2)) {
      let host = m; try { host = new URL(m).hostname.replace(/^www\./, ""); } catch { /* keep raw */ }
      lines.push({ icon: "ph-chat-circle", tint: "accent", line: `New mention on ${host}` });
    }
  }
  return (
    <div>
      <RailLabel icon="ph-clock-counter-clockwise">Since last time</RailLabel>
      {lines.length === 0 ? (
        <p style={{ margin: 0, fontSize: "12.5px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>
          Quiet since the last scan. No new accounts, stars, or mentions yet. Still watching.
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "13px" }}>
          {lines.map((l, i) => (
            <div key={i} style={{ display: "flex", gap: "11px" }}>
              <div style={{ width: "24px", height: "24px", borderRadius: "7px", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: l.tint === "good" ? "var(--good-tint)" : "var(--blue-muted)", border: `1px solid ${l.tint === "good" ? "var(--good-line)" : "var(--blue-border)"}` }}>
                <i className={`ph-fill ${l.icon}`} style={{ fontSize: "11px", color: l.tint === "good" ? "var(--good)" : "var(--blue)" }} aria-hidden="true" />
              </div>
              <div style={{ fontSize: "13px", fontWeight: 600, lineHeight: 1.4, color: "var(--ink)" }}>{l.line}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function RecentScans({ lastScanAt, rescanning, accountCount }: { lastScanAt: string | null; rescanning: boolean; accountCount: number }) {
  let when = "not yet";
  if (lastScanAt) { try { when = new Date(lastScanAt).toLocaleDateString("en-GB", { month: "short", day: "numeric" }); } catch { /* keep */ } }
  return (
    <div>
      <RailLabel right={<span style={{ color: "var(--good)", fontFamily: "var(--font-geist-sans)", fontWeight: 600, fontSize: "10.5px", display: "flex", alignItems: "center", gap: "4px" }}><i className="ph-fill ph-circle" style={{ fontSize: "6px" }} aria-hidden="true" /> live</span>}>Recent scans</RailLabel>
      <div style={{ border: "1px solid var(--border-subtle)", borderRadius: "11px", backgroundColor: "var(--surface-1)", overflow: "hidden" }}>
        <ScanLine icon={rescanning ? "ph-spinner-gap" : "ph-check-circle"} fill={!rescanning} label="Daily rescan" right={rescanning ? "running" : when} />
        <ScanLine icon="ph-check-circle" fill label={`${accountCount} ${accountCount === 1 ? "account" : "accounts"} tracked`} right="" last />
      </div>
    </div>
  );
}

function ScanLine({ icon, fill, label, right, last }: { icon: string; fill?: boolean; label: string; right: string; last?: boolean }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "9px", padding: "10px 13px", borderBottom: last ? "none" : "1px solid var(--border-subtle)" }}>
      <i className={`${fill ? "ph-fill" : "ph"} ${icon}`} style={{ fontSize: "14px", color: fill ? "var(--good)" : "var(--blue)", animation: icon === "ph-spinner-gap" ? "spin-slow 700ms linear infinite" : undefined }} aria-hidden="true" />
      <span style={{ flex: 1, fontSize: "12.5px", color: "var(--ink-muted)" }}>{label}</span>
      {right && <span style={{ fontSize: "11.5px", color: "var(--ink-subtle)" }}>{right}</span>}
    </div>
  );
}

function TrackingSummary({ accountCount }: { accountCount: number }) {
  return (
    <div style={{ border: "1px solid var(--border-subtle)", borderRadius: "11px", backgroundColor: "var(--surface-1)", padding: "15px" }}>
      <div style={{ fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.55 }}>
        Tracking <span style={{ color: "var(--ink)", fontWeight: 600 }}>{accountCount} {accountCount === 1 ? "account" : "accounts"}</span> across forks, hiring, and chatter.
      </div>
      <div style={{ height: "1px", backgroundColor: "var(--border-subtle)", margin: "13px 0" }} />
      <div style={{ display: "flex", alignItems: "center", gap: "9px", fontSize: "12.5px", color: "var(--ink-subtle)" }}>
        <i className="ph ph-clock-counter-clockwise" style={{ fontSize: "15px", color: "var(--ink-subtle)" }} aria-hidden="true" />
        Rescans daily and remembers every change.
      </div>
    </div>
  );
}

// ─── Atoms ───────────────────────────────────────────────────────────────────

function Muted({ children, tone, style }: { children: React.ReactNode; tone?: "danger"; style?: React.CSSProperties }) {
  return <p style={{ fontSize: "13px", color: tone === "danger" ? "var(--danger)" : "var(--ink-muted)", margin: 0, lineHeight: 1.5, ...style }}>{children}</p>;
}
