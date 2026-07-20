"use client";

// Accounts table — built from design screen 06, wired to real data only.
// Left filter rail + sortable-by-why-now table. Every column is real: company +
// domain, tier pill + the real why-now score, stage from the funding lookup,
// a deterministic top-signal line, and an honest "changed" (new / up / down from
// the previous score). The design's "AI visibility" column is dropped (not a
// connected source). Rows open the deep-dive. No em-dashes in user-facing copy.

import { useCallback, useEffect, useMemo, useState } from "react";
import { CockpitNav } from "./CockpitNav";
import { TierBadge, FitBadge, Thinking } from "./viz";
import { tierFor as computeTier } from "@/lib/signal/scoring";
import { Skeleton } from "./craft";
import { Logo } from "./Logo";
import { PipelineOverview } from "./PipelineOverview";
import type { Evidence } from "@/lib/signal/types";
import { tierLabel, topSignal, signalKinds, signalCounts } from "@/lib/companion/deepdive";

const MONO = "var(--font-geist-mono)";
const MARK_COLORS = ["#1C2B4A", "#7A3FA8", "#3F6B8A", "#B5742A", "#2E7D6B"];
const GRID = "1.7fr 0.95fr 0.8fr 0.8fr 0.95fr 1.3fr 0.8fr";
type Nav = "companion" | "accounts" | "ask" | "signals" | "competitor-signals" | "integrations" | "import" | "agent" | "playbook" | "customers" | "settings";

interface AccountRow {
  id: string; name: string; url: string | null; score: number;
  tier: "warm" | "new"; prevScore: number | null; firstSeenAt: string;
  matchedKeywords: string[]; evidence: Evidence[];
  outbound?: boolean;   // not warm: a company to reach OUT to (competitor-OSS / fit / hiring)
  fitBand?: "strong" | "weak" | "none" | null;   // grounded need grade (the AI Fit column)
  fitScore?: number | null;    // 0-100 weighted rubric score; null = unknown
  signalScore?: number | null; // raw signal (== score post-unblend)
}

// A real, sourced precedent for the founder's own situation (from the case-study
// corpus), shown as a teaching card above the table so the Accounts view learns
// from what worked. Null when nothing genuinely matches.
interface CaseInsight {
  company: string; space: string; challenge: string; play: string; outcome: string; context: string; sourceUrl: string;
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try { return JSON.parse(text) as Record<string, unknown>; }
  catch { throw new Error(res.ok ? "Unexpected response." : `Request failed (${res.status}).`); }
}

// The quadrant tier: signal AND fit (a high-signal/no-fit account is "watch", not "act").
function tierKey(a: AccountRow): "act" | "heating" | "watch" {
  return computeTier({ signalScore: a.signalScore ?? a.score, fitScore: a.fitScore, fitBand: a.fitBand ?? undefined });
}

function stageBucket(series?: string): "seed-a" | "b-d" | null {
  if (!series) return null;
  const s = series.toLowerCase();
  if (s.includes("seed") || s.includes("angel") || s.includes("pre-") || s.includes("series a")) return "seed-a";
  if (s.includes("series b") || s.includes("series c") || s.includes("series d")) return "b-d";
  return null;
}

// "Tracked since" — real recency from firstSeenAt. Genuinely-new accounts (never
// re-scored, so prevScore is null) are flagged "new" instead of a relative time.
function trackedSince(firstSeenAt: string, isNew: boolean): { text: string; isNew: boolean } {
  if (isNew) return { text: "new", isNew: true };
  const t = Date.parse(firstSeenAt);
  if (Number.isNaN(t)) return { text: "·", isNew: false };
  const days = Math.floor((Date.now() - t) / 86_400_000);
  if (days <= 0) return { text: "today", isNew: false };
  if (days === 1) return { text: "1d ago", isNew: false };
  if (days < 7) return { text: `${days}d ago`, isNew: false };
  if (days < 30) return { text: `${Math.floor(days / 7)}w ago`, isNew: false };
  if (days < 365) return { text: `${Math.floor(days / 30)}mo ago`, isNew: false };
  return { text: `${Math.floor(days / 365)}y ago`, isNew: false };
}

// A code-host, blog, or link-aggregator is never a company's own domain, so showing it
// as the company's domain reads as a resolution failure. Suppress it (show nothing).
function isGenericHost(h: string): boolean {
  if (!h) return true;
  if (["github.com", "gist.github.com", "gitlab.com", "bitbucket.org", "linktr.ee", "dev.to", "medium.com", "substack.com", "blogspot.com", "twitter.com", "x.com", "linkedin.com", "facebook.com", "youtube.com", "reddit.com", "news.ycombinator.com", "notion.so"].includes(h)) return true;
  return /\.(github\.io|tistory\.com|blogspot\.com|wordpress\.com|medium\.com|substack\.com|notion\.site|netlify\.app|vercel\.app|herokuapp\.com|pages\.dev|gitbook\.io|web\.app|firebaseapp\.com)$/.test(h);
}
function host(url: string | null): string {
  if (!url) return "";
  try { const h = new URL(url).hostname.replace(/^www\./, ""); return isGenericHost(h) ? "" : h; } catch { return ""; }
}

export function AccountsTable({ accessToken, email, onNavigate, onOpenAccount }: {
  accessToken: string;
  email: string;
  onNavigate: (tab: Nav) => void;
  onOpenAccount: (a: { id: string; name: string }) => void;
}) {
  const [accounts, setAccounts] = useState<AccountRow[]>([]);
  const [caseInsight, setCaseInsight] = useState<CaseInsight | null>(null);
  const [funding, setFunding] = useState<Record<string, { series: string }>>({});
  const [fundingLoading, setFundingLoading] = useState(false);
  const [phase, setPhase] = useState<"loading" | "ready" | "empty" | "error">("loading");
  const [error, setError] = useState("");
  const [rescanning, setRescanning] = useState(false);
  const [tierF, setTierF] = useState<Set<string>>(new Set());
  const [sigF, setSigF] = useState<Set<string>>(new Set());
  const [stageF, setStageF] = useState<Set<string>>(new Set());
  const [view, setView] = useState<"table" | "overview">("table");

  const auth = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };

  const loadFunding = useCallback(async (names: string[]) => {
    if (!names.length) return;
    setFundingLoading(true);
    try {
      const res = await fetch("/api/companion/funding", { method: "POST", headers: auth, body: JSON.stringify({ companies: names }) });
      const data = await readJson(res);
      if (data.stages) setFunding(data.stages as Record<string, { series: string }>);
    } catch { /* stage is optional enrichment */ }
    finally { setFundingLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const load = useCallback(async () => {
    setPhase("loading"); setError("");
    try {
      const res = await fetch("/api/companion/accounts", { headers: auth });
      const data = await readJson(res);
      if (data.error) { setError(String(data.error)); setPhase("error"); return; }
      const list = (data.accounts as AccountRow[]) ?? [];
      setAccounts(list);
      setCaseInsight((data.caseInsight as CaseInsight | null) ?? null);
      setPhase(list.length ? "ready" : "empty");
      void loadFunding(list.map((a) => a.name));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your accounts.");
      setPhase("error");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, loadFunding]);

  useEffect(() => { void load(); }, [load]);

  async function rescan() {
    if (rescanning) return;
    setRescanning(true);
    try { await fetch("/api/signal/rescan", { method: "POST", headers: { Authorization: `Bearer ${accessToken}` } }); await load(); }
    catch { /* keep current view on failure */ }
    setRescanning(false);
  }

  const tierCounts = useMemo(() => {
    const c = { act: 0, heating: 0, watch: 0 };
    for (const a of accounts) c[tierKey(a)]++;
    return c;
  }, [accounts]);

  const filtered = useMemo(() => accounts.filter((a) => {
    if (tierF.size && !tierF.has(tierKey(a))) return false;
    if (sigF.size) {
      const k = signalKinds(a.evidence);
      const ok = (sigF.has("repo") && k.repo) || (sigF.has("hiring") && k.hiring) || (sigF.has("outbound") && !!a.outbound);
      if (!ok) return false;
    }
    if (stageF.size) {
      const b = stageBucket(funding[a.name]?.series);
      if (!b || !stageF.has(b)) return false;
    }
    return true;
  }), [accounts, tierF, sigF, stageF, funding]);

  const toggle = (set: Set<string>, setter: (s: Set<string>) => void, key: string) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key); else next.add(key);
    setter(next);
  };
  const clearAll = () => { setTierF(new Set()); setSigF(new Set()); setStageF(new Set()); };
  const anyFilter = tierF.size + sigF.size + stageF.size > 0;

  const TIER_LABELS: Record<string, string> = { act: "Act now", heating: "Heating up", watch: "Watch" };
  const SIG_LABELS: Record<string, string> = { repo: "Repo activity", hiring: "Hiring", outbound: "Outbound" };
  const STAGE_LABELS: Record<string, string> = { "seed-a": "Seed – A", "b-d": "B – D" };

  return (
    <div style={{ minHeight: "100vh", backgroundColor: "var(--canvas)", fontFamily: "var(--font-geist-sans)", color: "var(--ink)" }}>
      <div style={{ width: "100%", display: "flex", alignItems: "stretch", minHeight: "100vh" }}>
        <CockpitNav
          active="accounts"
          email={email}
          onNavigate={onNavigate}
          context={view === "table" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink-subtle)" }}>Filters</span>
                {anyFilter && <button onClick={clearAll} style={{ background: "none", border: "none", cursor: "pointer", fontSize: "11.5px", fontWeight: 600, color: "var(--blue-hover)", fontFamily: "inherit" }}>Clear</button>}
              </div>
              <FilterGroup title="Tier">
                {(["act", "heating", "watch"] as const).map((k) => (
                  <Check key={k} on={tierF.has(k)} onClick={() => toggle(tierF, setTierF, k)} label={TIER_LABELS[k]} count={tierCounts[k]} />
                ))}
              </FilterGroup>
              <FilterGroup title="Signal type">
                {(["repo", "hiring", "outbound"] as const).map((k) => (
                  <Check key={k} on={sigF.has(k)} onClick={() => toggle(sigF, setSigF, k)} label={SIG_LABELS[k]} />
                ))}
              </FilterGroup>
              <FilterGroup title="Stage">
                {(["seed-a", "b-d"] as const).map((k) => (
                  <Check key={k} on={stageF.has(k)} onClick={() => toggle(stageF, setStageF, k)} label={STAGE_LABELS[k]} />
                ))}
              </FilterGroup>
            </div>
          ) : undefined}
        />

        {/* Main: header + applied chips + table */}
        <main style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ padding: "26px 28px 0" }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "16px", gap: "16px" }}>
              <div>
                <h1 style={{ fontSize: "26px", fontWeight: 700, letterSpacing: "-0.03em", margin: "0 0 5px" }}>Accounts</h1>
                <p style={{ fontSize: "13.5px", color: "var(--ink-muted)", margin: 0 }}>
                  {view === "table"
                    ? `${accounts.length} tracked, ranked by why-now. The few that matter, surfaced first.`
                    : "Your whole pipeline at a glance. Every number below is a real distribution."}
                </p>
              </div>
              <button onClick={rescan} disabled={rescanning} className="ds-press" style={{
                display: "inline-flex", alignItems: "center", gap: "8px", flexShrink: 0,
                backgroundColor: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: "9px", padding: "9px 14px",
                fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, color: "var(--ink)", cursor: rescanning ? "default" : "pointer", boxShadow: "0 1px 2px rgba(0,0,0,.03)",
              }}>
                <i className="ph ph-arrows-clockwise" style={{ fontSize: "15px" }} aria-hidden="true" /> {rescanning ? "Rescanning…" : "Rescan all"}
              </button>
            </div>

            {/* Table | Overview toggle */}
            <div style={{ display: "inline-flex", gap: "3px", padding: "3px", borderRadius: "10px", border: "1px solid var(--border)", backgroundColor: "var(--surface-2)", marginBottom: "16px" }}>
              <ViewToggle active={view === "table"} onClick={() => setView("table")} icon="ph-table" label="Table" />
              <ViewToggle active={view === "overview"} onClick={() => setView("overview")} icon="ph-chart-bar" label="Overview" />
            </div>

            {view === "table" && (
              <>
                {anyFilter && (
                  <div style={{ display: "flex", alignItems: "center", gap: "7px", marginBottom: "14px", flexWrap: "wrap" }}>
                    <span style={{ fontSize: "11.5px", color: "var(--ink-subtle)" }}>Filters:</span>
                    {tierF.size > 0 && <AppliedChip accent label={[...tierF].map((k) => TIER_LABELS[k]).join(" + ")} onClear={() => setTierF(new Set())} />}
                    {sigF.size > 0 && <AppliedChip label={[...sigF].map((k) => SIG_LABELS[k]).join(" + ")} onClear={() => setSigF(new Set())} />}
                    {stageF.size > 0 && <AppliedChip label={`Stage ${[...stageF].map((k) => STAGE_LABELS[k]).join(" + ")}`} onClear={() => setStageF(new Set())} />}
                  </div>
                )}
                {phase === "ready" && caseInsight && <CaseInsightCard c={caseInsight} />}
              </>
            )}
          </div>

          {view === "overview" ? (
            <PipelineOverview accessToken={accessToken} />
          ) : (
            <>
              {phase === "loading" && <TableSkeleton />}
              {phase === "error" && <Center><span style={{ fontSize: "14px", color: "var(--danger)" }}>{error}</span></Center>}
              {phase === "empty" && <Center><span style={{ fontSize: "14px", color: "var(--ink-muted)" }}>No accounts yet. Run a scan from Signals to surface who is engaging your repo.</span></Center>}

              {phase === "ready" && (
                <div style={{ flex: 1, borderTop: "1px solid var(--border-subtle)", overflowX: "auto" }}>
                  <div style={{ minWidth: "840px" }}>
                  <div style={{ display: "grid", gridTemplateColumns: GRID, padding: "11px 28px", backgroundColor: "var(--surface-2)", borderBottom: "1px solid var(--border-subtle)", fontSize: "11px", fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase", color: "var(--ink-subtle)" }}>
                    <span>Company</span><span>Tier · why-now</span><span>Fit</span><span>Stage</span><span>Signals</span><span>Top signal</span><span>Tracked since</span>
                  </div>
                  {filtered.length === 0 ? (
                    <div style={{ padding: "28px", fontSize: "13.5px", color: "var(--ink-muted)" }}>No accounts match these filters.</div>
                  ) : (
                    filtered.map((a, i) => (
                      <div key={a.id} className="ds-row-in" style={{ animationDelay: `${Math.min(i, 16) * 22}ms` }}>
                        <Row a={a} series={funding[a.name]?.series} loadingStage={fundingLoading} onOpen={() => onOpenAccount({ id: a.id, name: a.name })} />
                      </div>
                    ))
                  )}
                  </div>
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function ViewToggle({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: string; label: string }) {
  return (
    <button onClick={onClick} style={{
      display: "inline-flex", alignItems: "center", gap: "7px", padding: "7px 14px", borderRadius: "8px", border: "none", cursor: "pointer",
      backgroundColor: active ? "var(--surface-1)" : "transparent", color: active ? "var(--ink)" : "var(--ink-muted)",
      fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, boxShadow: active ? "0 1px 2px rgba(0,0,0,.05)" : "none",
    }}>
      <i className={`ph${active ? "-fill" : ""} ${icon}`} style={{ fontSize: "15px", color: active ? "var(--blue)" : "var(--ink-subtle)" }} aria-hidden="true" /> {label}
    </button>
  );
}

// ─── Case-study insight ───────────────────────────────────────────────────────
// A FOUNDER-LEVEL lesson: one real, sourced play for the founder's OWN challenge, so
// the Accounts view teaches from what worked at a comparable company. This is a GENERAL
// play (chosen from the founder's diagnosis, not any one account), deliberately distinct
// from the per-account "a play that worked" precedent each account carries in its read.
// The copy says so, so it never reads as a claim about the accounts in the table.

function CaseInsightCard({ c }: { c: CaseInsight }) {
  return (
    <div className="rise" style={{
      display: "flex", gap: "12px", alignItems: "flex-start", marginBottom: "16px", padding: "13px 15px",
      borderRadius: "12px", border: "1px solid color-mix(in srgb, var(--hue-amber) 26%, transparent)",
      backgroundColor: "color-mix(in srgb, var(--hue-amber) 8%, transparent)",
    }}>
      <i className="ph-fill ph-book-open-text" style={{ fontSize: "17px", color: "var(--hue-amber)", flexShrink: 0, marginTop: "1px" }} aria-hidden="true" />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: "9.5px", fontWeight: 700, color: "var(--hue-amber)", marginBottom: "3px" }}>
          A GTM play for your challenge · {c.challenge}
        </div>
        <p style={{ margin: 0, fontSize: "13px", lineHeight: 1.5, color: "var(--ink)" }}>
          <b>{c.company}</b> <span style={{ color: "var(--ink-muted)" }}>({c.space}).</span> {c.play} <span style={{ color: "var(--ink-muted)" }}>{c.outcome}</span>
        </p>
        {c.context && <p style={{ margin: "5px 0 0", fontSize: "11.5px", color: "var(--ink-subtle)" }}>{c.context}</p>}
        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginTop: "7px", flexWrap: "wrap" }}>
          <a href={c.sourceUrl} target="_blank" rel="noopener noreferrer" className="ds-press" style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", fontWeight: 600, color: "var(--hue-amber)", textDecoration: "none" }}>
            <i className="ph ph-arrow-square-out" style={{ fontSize: "12px" }} aria-hidden="true" /> See how they did it
          </a>
          <span style={{ fontSize: "11px", color: "var(--ink-subtle)" }}>Each account below carries its own precedent in its read.</span>
        </div>
      </div>
    </div>
  );
}

// ─── Row ──────────────────────────────────────────────────────────────────────

function Row({ a, series, loadingStage, onOpen }: { a: AccountRow; series?: string; loadingStage?: boolean; onOpen: () => void }) {
  const tier = tierLabel(a.score);
  const sig = topSignal(a.evidence);
  const ts = trackedSince(a.firstSeenAt, a.prevScore == null);
  const domain = host(a.url);
  const scoreColor = tier.tone === "accent" ? "var(--blue-hover)" : tier.tone === "amber" ? "var(--ink-muted)" : "var(--ink-subtle)";
  return (
    <button onClick={onOpen} className="ws-row" style={{
      display: "grid", gridTemplateColumns: GRID, width: "100%", textAlign: "left", alignItems: "center",
      padding: "13px 28px", borderBottom: "1px solid var(--border-subtle)", background: "var(--surface-1)",
      border: "none", borderTop: "none", cursor: "pointer", fontFamily: "inherit",
    }}>
      <span style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
        <Mark name={a.name} url={a.url} />
        <span style={{ minWidth: 0 }}>
          <span className="ds-display" style={{ fontSize: "14.5px", fontWeight: 600, display: "block", color: "var(--ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.name}</span>
          {domain && <span style={{ fontSize: "11.5px", color: "var(--ink-subtle)" }}>{domain}</span>}
        </span>
      </span>
      <span style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        <TierBadge signalScore={a.signalScore ?? a.score} fitScore={a.fitScore} fitBand={a.fitBand ?? undefined} size="sm" />
        <span style={{ fontSize: "13px", fontWeight: 700, color: scoreColor, fontVariantNumeric: "tabular-nums" }}>{Math.round(a.score)}</span>
      </span>
      <span style={{ display: "flex", alignItems: "center", minWidth: 0 }}>
        {a.fitBand ? <FitBadge band={a.fitBand} size="sm" /> : <span style={{ fontSize: "12.5px", color: "var(--ink-placeholder)" }}>·</span>}
      </span>
      <span style={{ fontSize: "12.5px", color: series ? "var(--ink-muted)" : "var(--ink-placeholder)", display: "flex", alignItems: "center" }}>
        {loadingStage && !series ? <Thinking w={40} /> : (series || "·")}
      </span>
      <SignalCountCell evidence={a.evidence} />
      <span style={{ fontSize: "12.5px", color: "var(--ink-muted)", display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
        <i className={`ph ${sig.icon}`} style={{ fontSize: "13px", color: "var(--ink-subtle)", flexShrink: 0 }} aria-hidden="true" />
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sig.text}</span>
      </span>
      <span style={{ fontSize: "12px", color: ts.isNew ? "var(--good)" : "var(--ink-subtle)", fontWeight: 600 }}>{ts.text}</span>
    </button>
  );
}

// Per-signal-type counts (engagement / hiring / competitor) as compact hued chips.
// Deterministic from the row's real evidence. This is the
// honest per-type version (no "mentions" count, which has no per-account backing).
function SignalCountCell({ evidence }: { evidence: Evidence[] }) {
  const c = signalCounts(evidence ?? []);
  const chips = [
    { icon: "ph-git-fork", hue: "var(--hue-blue)", n: c.engagement },
    { icon: "ph-briefcase", hue: "var(--hue-slate)", n: c.hiring },
    { icon: "ph-crosshair", hue: "var(--hue-red)", n: c.competitor },
  ].filter((x) => x.n > 0);
  if (!chips.length) return <span style={{ fontSize: "12.5px", color: "var(--ink-placeholder)" }}>·</span>;
  return (
    <span style={{ display: "flex", alignItems: "center", gap: "10px" }}>
      {chips.map((x, i) => (
        <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: "3px", fontSize: "12px", fontWeight: 600, color: "var(--ink-muted)", fontVariantNumeric: "tabular-nums" }}>
          <i className={`ph-fill ${x.icon}`} style={{ fontSize: "12px", color: x.hue }} aria-hidden="true" />{x.n}
        </span>
      ))}
    </span>
  );
}

// ─── Filter pieces ────────────────────────────────────────────────────────────

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--ink)", marginBottom: "9px" }}>{title}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>{children}</div>
    </div>
  );
}

function Check({ on, onClick, label, count }: { on: boolean; onClick: () => void; label: string; count?: number }) {
  return (
    <button onClick={onClick} className="ws-row" style={{ display: "flex", alignItems: "center", gap: "8px", width: "100%", background: "none", border: "none", cursor: "pointer", padding: "1px 0", fontFamily: "inherit", fontSize: "12.5px", color: "var(--ink-muted)", textAlign: "left" }}>
      <span style={{ width: "14px", height: "14px", borderRadius: "4px", flexShrink: 0, border: on ? "1.5px solid var(--blue)" : "1.5px solid var(--border-strong)", backgroundColor: on ? "var(--blue)" : "transparent", display: "flex", alignItems: "center", justifyContent: "center" }}>
        {on && <i className="ph-fill ph-check" style={{ fontSize: "9px", color: "#fff" }} aria-hidden="true" />}
      </span>
      {label}
      {typeof count === "number" && <span style={{ marginLeft: "auto", color: "var(--ink-subtle)" }}>{count}</span>}
    </button>
  );
}

function AppliedChip({ label, accent, onClear }: { label: string; accent?: boolean; onClear: () => void }) {
  const style: React.CSSProperties = accent
    ? { color: "var(--blue-hover)", backgroundColor: "var(--blue-muted)", border: "1px solid var(--blue-border)" }
    : { color: "var(--ink-muted)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border-subtle)" };
  return (
    <button onClick={onClear} style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "11.5px", fontWeight: 600, borderRadius: "7px", padding: "3px 9px", cursor: "pointer", fontFamily: "inherit", ...style }}>
      {label} <i className="ph ph-x" style={{ fontSize: "11px" }} aria-hidden="true" />
    </button>
  );
}

// ─── Atoms ───────────────────────────────────────────────────────────────────

function Mark({ name, url }: { name: string; url?: string | null }) {
  return <Logo name={name} url={url} size={26} radius={7} />;
}

function Center({ children }: { children: React.ReactNode }) {
  return <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "60px 28px" }}>{children}</div>;
}

// Content-shaped loading: the real table header + six row skeletons, not a bare dot.
function TableSkeleton() {
  const cellW = ["58%", "70%", "62%", "50%", "60%", "80%", "54%"];
  return (
    <div style={{ flex: 1, borderTop: "1px solid var(--border-subtle)", overflowX: "auto" }} aria-hidden="true">
      <div style={{ minWidth: "840px" }}>
        <div style={{ display: "grid", gridTemplateColumns: GRID, padding: "11px 28px", backgroundColor: "var(--surface-2)", borderBottom: "1px solid var(--border-subtle)", fontSize: "11px", fontWeight: 600, letterSpacing: "0.04em", textTransform: "uppercase", color: "var(--ink-subtle)" }}>
          <span>Company</span><span>Tier · why-now</span><span>Fit</span><span>Stage</span><span>Signals</span><span>Top signal</span><span>Tracked since</span>
        </div>
        {Array.from({ length: 6 }).map((_, r) => (
          <div key={r} style={{ display: "grid", gridTemplateColumns: GRID, alignItems: "center", padding: "15px 28px", borderBottom: "1px solid var(--border-subtle)" }}>
            {cellW.map((w, c) => <Skeleton key={c} w={w} h={12} />)}
          </div>
        ))}
      </div>
    </div>
  );
}
