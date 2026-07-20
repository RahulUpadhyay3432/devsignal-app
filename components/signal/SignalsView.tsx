"use client";

// Signals — account-CENTRIC compound feed. Each row is ONE account with its full
// signal stack (engagement + hiring + competitor-OSS + public trigger), ranked by
// conviction, with a deterministic "why now". Standalone hiring (the noise) is
// demoted to a collapsed "Also hiring" group. Community mentions keep their own
// chronological rows. Filters: All / High conviction / Competitor-OSS / Community.
// All data is real (from the store); the stack + conviction are deterministic (no
// LLM = no fabrication). No em-dashes.

import { useCallback, useEffect, useMemo, useState } from "react";
import { CockpitNav } from "./CockpitNav";
import { Skeleton } from "./craft";
import { Logo } from "./Logo";
import { SectionGuide } from "./SectionGuide";
import type { CompoundRow, CommunityItem, CompoundFeedCounts } from "@/lib/signal/feed";
import { tierFor as computeTier } from "@/lib/signal/scoring";
import type { FitBand } from "@/lib/signal/types";
import type { Facet, FacetKind } from "@/lib/signal/compound";

const MONO = "var(--font-geist-mono)";
const MARK_COLORS = ["#1C2B4A", "#7A3FA8", "#3F6B8A", "#B5742A", "#2E7D6B"];
type Nav = "companion" | "accounts" | "ask" | "signals" | "competitor-signals" | "integrations" | "import" | "agent" | "playbook" | "customers" | "settings";
type Filter = "all" | "high" | "competitor" | "problem" | "community";

const FACET_STYLE: Record<FacetKind, { tint: string; border: string; fg: string; icon: string }> = {
  engagement: { tint: "var(--blue-muted)", border: "var(--blue-border)", fg: "var(--blue)", icon: "ph-git-fork" },
  trigger: { tint: "var(--good-tint)", border: "var(--good-line)", fg: "var(--good)", icon: "ph-lightning" },
  competitor: { tint: "var(--warning-muted)", border: "var(--warning)", fg: "var(--warning)", icon: "ph-crosshair" },
  hiring: { tint: "var(--surface-3)", border: "var(--border)", fg: "var(--ink-muted)", icon: "ph-briefcase" },
  fit: { tint: "var(--surface-3)", border: "var(--border)", fg: "var(--ink-muted)", icon: "ph-target" },
};

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try { return JSON.parse(text) as Record<string, unknown>; }
  catch { throw new Error(res.ok ? "Unexpected response." : `Request failed (${res.status}).`); }
}

function relTime(at: string | null): string {
  if (!at) return "";
  const t = Date.parse(at);
  if (Number.isNaN(t)) return "";
  const mins = Math.floor((Date.now() - t) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  if (days < 30) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

const TIER_TINT = {
  act: { label: "Act now", tint: "var(--blue-muted)", fg: "var(--blue)", border: "var(--blue-border)" },
  heating: { label: "Heating up", tint: "var(--warning-muted)", fg: "var(--warning)", border: "var(--warning)" },
  watch: { label: "Watch", tint: "var(--surface-3)", fg: "var(--ink-muted)", border: "var(--border)" },
};
// The quadrant tier (signal AND fit), so this feed agrees with Accounts / Your read.
function tierOf(row: { conviction: number; fitScore?: number | null; fitBand?: FitBand | null }): { label: string; tint: string; fg: string; border: string } {
  return TIER_TINT[computeTier({ signalScore: row.conviction, fitScore: row.fitScore, fitBand: row.fitBand ?? undefined })];
}

const EMPTY_COUNTS: CompoundFeedCounts = { all: 0, highValue: 0, competitor: 0, hiringOnly: 0, community: 0 };

export function SignalsView({ accessToken, email, onNavigate, onOpenAccount }: {
  accessToken: string;
  email: string;
  onNavigate: (tab: Nav) => void;
  onOpenAccount: (a: { id: string; name: string }) => void;
}) {
  const [rows, setRows] = useState<CompoundRow[]>([]);
  const [hiringOnly, setHiringOnly] = useState<CompoundRow[]>([]);
  const [community, setCommunity] = useState<CommunityItem[]>([]);
  const [problems, setProblems] = useState<CommunityItem[]>([]);   // brand-agnostic problem-space discussions
  const [counts, setCounts] = useState<CompoundFeedCounts>(EMPTY_COUNTS);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [rescanning, setRescanning] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [showHiring, setShowHiring] = useState(false);

  const auth = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };

  const load = useCallback(async () => {
    setPhase("loading"); setError("");
    try {
      const res = await fetch("/api/signal/feed", { headers: auth });
      const data = await readJson(res);
      if (data.error) { setError(String(data.error)); setPhase("error"); return; }
      setRows((data.rows as CompoundRow[]) ?? []);
      setHiringOnly((data.hiringOnly as CompoundRow[]) ?? []);
      setCommunity((data.community as CommunityItem[]) ?? []);
      setCounts((data.counts as CompoundFeedCounts) ?? EMPTY_COUNTS);
      setPhase("ready");
      // Best-effort: fold in the brand-agnostic problem-space discussions from the
      // (already-cached) community-listening layer, so the Signals feed carries them
      // too. Never blocks or fails the feed.
      void fetch("/api/signal/competitor-feed", { headers: auth })
        .then((r) => (r.ok ? r.json() : null))
        .then((j) => {
          const threads = (j?.problemThreads as { title: string; source: string; url: string; at: string | null }[]) ?? [];
          setProblems(threads.map((t, i) => ({ id: `problem:${i}:${t.url}`, title: t.title, source: t.source, url: t.url, at: t.at })));
        })
        .catch(() => {});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your signals.");
      setPhase("error");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  useEffect(() => { void load(); }, [load]);

  // Rescan = re-run the existing scan with the saved targeting, then reload.
  async function rescan() {
    if (rescanning) return;
    setRescanning(true);
    try {
      const icpRes = await fetch("/api/signal/icp", { headers: auth });
      const icpData = await readJson(icpRes);
      const icp = icpData.icp as { description?: string; keywords?: string[]; repo?: string } | null;
      if (icp && (icp.keywords?.length ?? 0) > 0) {
        await fetch("/api/signal/scan", { method: "POST", headers: auth, body: JSON.stringify({ icp }) });
      }
      await load();
    } catch { /* keep current view on failure */ }
    setRescanning(false);
  }

  const hasAny = rows.length + hiringOnly.length + community.length + problems.length > 0;

  const filters = useMemo(() => {
    const f: { key: Filter; label: string; icon: string; count: number }[] = [
      { key: "all", label: "All", icon: "ph-stack", count: counts.all + problems.length },
    ];
    if (counts.highValue > 0) f.push({ key: "high", label: "High conviction", icon: "ph-lightning", count: counts.highValue });
    if (counts.competitor > 0) f.push({ key: "competitor", label: "Competitor-OSS", icon: "ph-crosshair", count: counts.competitor });
    if (problems.length > 0) f.push({ key: "problem", label: "Problem-space", icon: "ph-lightbulb", count: problems.length });
    if (counts.community > 0) f.push({ key: "community", label: "Community", icon: "ph-chats-circle", count: counts.community });
    return f;
  }, [counts, problems]);

  const shownRows = useMemo(() => {
    if (filter === "community" || filter === "problem") return [];
    if (filter === "high") return rows.filter((r) => r.conviction >= 70);
    if (filter === "competitor") return rows.filter((r) => r.hasCompetitor);
    return rows;
  }, [rows, filter]);

  const showCommunity = (filter === "all" || filter === "community") && community.length > 0;
  const showProblems = (filter === "all" || filter === "problem") && problems.length > 0;
  const showHiringGroup = filter === "all" && hiringOnly.length > 0;

  return (
    <div style={{ minHeight: "100vh", backgroundColor: "var(--canvas)", fontFamily: "var(--font-geist-sans)", color: "var(--ink)" }}>
      <div style={{ width: "100%", display: "flex", alignItems: "stretch", minHeight: "100vh" }}>
        <CockpitNav
          active="signals"
          email={email}
          onNavigate={onNavigate}
          context={phase === "ready" && hasAny ? (
            <>
              <div style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink-subtle)", marginBottom: "12px" }}>Filter</div>
              <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                {filters.map((t) => (
                  <TypeItem key={t.key} icon={t.icon} label={t.label} count={t.count} active={filter === t.key} onClick={() => setFilter(t.key)} />
                ))}
              </div>
              {counts.competitor > 0 && (
                <div style={{ marginTop: "18px", padding: "12px", borderRadius: "10px", backgroundColor: "var(--warning-muted)", border: "1px solid var(--warning)" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "11.5px", fontWeight: 700, color: "var(--warning)", marginBottom: "3px" }}>
                    <i className="ph-fill ph-crosshair" style={{ fontSize: "14px" }} aria-hidden="true" /> Competitor-OSS
                  </div>
                  <div style={{ fontSize: "12px", color: "var(--ink-muted)", lineHeight: 1.45 }}>
                    {counts.competitor} {counts.competitor === 1 ? "account is" : "accounts are"} adopting a competitor&apos;s open source. In-market to win.
                  </div>
                </div>
              )}
            </>
          ) : undefined}
        />

        {/* Main */}
        <main style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ padding: "26px 30px 0" }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "16px", marginBottom: "16px" }}>
              <div>
                <h1 style={{ fontSize: "26px", fontWeight: 700, letterSpacing: "-0.03em", margin: "0 0 6px" }}>Signals</h1>
                <p style={{ fontSize: "14px", color: "var(--ink-muted)", margin: 0 }}>Accounts ranked by why-now. Each one stacks every signal we have on it.</p>
              </div>
              <button onClick={rescan} disabled={rescanning} className="ds-press" style={{
                display: "inline-flex", alignItems: "center", gap: "8px", flexShrink: 0,
                backgroundColor: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: "9px", padding: "9px 14px",
                fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, color: "var(--ink)", cursor: rescanning ? "default" : "pointer", boxShadow: "0 1px 2px rgba(0,0,0,.03)",
              }}>
                <i className="ph ph-arrows-clockwise" style={{ fontSize: "15px" }} aria-hidden="true" /> {rescanning ? "Rescanning…" : "Rescan"}
              </button>
            </div>

            <SectionGuide
              id="signals"
              title="How to read Signals"
              hue="var(--hue-teal)"
              steps={[
                "Every account you track, ranked by why-now: the freshest, strongest reasons to reach out are at the top.",
                "Each row stacks all its signals (a fork, hiring, a launch, a competitor move) into one honest read.",
                "Filter by type, or open a row to get the full read + the one move. Rescan to pull the latest.",
              ]}
            />

            {phase === "ready" && hasAny && (
              <div style={{ display: "flex", gap: "7px", flexWrap: "wrap", marginBottom: "4px" }}>
                {filters.map((t) => (
                  <Chip key={t.key} label={t.label} icon={t.icon} active={filter === t.key} onClick={() => setFilter(t.key)} />
                ))}
              </div>
            )}
          </div>

          {phase === "loading" && <FeedSkeleton />}
          {phase === "error" && <Center><span style={{ fontSize: "14px", color: "var(--danger)" }}>{error}</span></Center>}
          {phase === "ready" && !hasAny && (
            <Center><span style={{ fontSize: "14px", color: "var(--ink-muted)" }}>Nothing new since the last scan.</span></Center>
          )}

          {phase === "ready" && hasAny && (
            <div style={{ padding: "16px 30px 48px", display: "flex", flexDirection: "column", gap: "12px" }}>
              {filter !== "community" && shownRows.length === 0 && (
                <p style={{ fontSize: "13.5px", color: "var(--ink-muted)", margin: "8px 0" }}>No accounts match this filter.</p>
              )}

              {shownRows.map((r, i) => (
                <div key={r.accountId} className="ds-row-in" style={{ animationDelay: `${Math.min(i, 16) * 25}ms` }}>
                  <CompoundCard row={r} rank={i + 1} onOpen={() => onOpenAccount({ id: r.accountId, name: r.accountName })} />
                </div>
              ))}

              {showHiringGroup && (
                <div style={{ marginTop: "6px" }}>
                  <button onClick={() => setShowHiring((v) => !v)} className="ws-row" style={{
                    display: "flex", alignItems: "center", gap: "8px", width: "100%", textAlign: "left", padding: "10px 12px",
                    borderRadius: "10px", border: "1px dashed var(--border)", background: "transparent", cursor: "pointer",
                    fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", fontWeight: 600, color: "var(--ink-muted)",
                  }}>
                    <i className={`ph ${showHiring ? "ph-caret-down" : "ph-caret-right"}`} style={{ fontSize: "13px" }} aria-hidden="true" />
                    Also hiring, no repo signal yet ({hiringOnly.length})
                    <span style={{ marginLeft: "auto", fontSize: "11.5px", color: "var(--ink-subtle)", fontWeight: 500 }}>weaker on its own</span>
                  </button>
                  {showHiring && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "8px" }}>
                      {hiringOnly.map((r) => (
                        <HiringRow key={r.accountId} row={r} onOpen={() => onOpenAccount({ id: r.accountId, name: r.accountName })} />
                      ))}
                    </div>
                  )}
                </div>
              )}

              {showProblems && (
                <div style={{ marginTop: filter === "problem" ? 0 : "10px" }}>
                  <div style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--ink-subtle)", padding: "6px 0 4px" }}>Problem-space discussions</div>
                  <p style={{ margin: "0 0 10px", fontSize: "12px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>People discussing the problem you solve, even when nobody names you or a rival.</p>
                  <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                    {problems.map((c) => <CommunityRow key={c.id} it={c} icon="ph-lightbulb" />)}
                  </div>
                </div>
              )}

              {showCommunity && (
                <div style={{ marginTop: filter === "community" ? 0 : "10px" }}>
                  <div style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--ink-subtle)", padding: "6px 0 10px" }}>Community chatter</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                    {community.map((c) => <CommunityRow key={c.id} it={c} />)}
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

// ─── Compound account card (the primary unit) ─────────────────────────────────

function CompoundCard({ row, rank, onOpen }: { row: CompoundRow; rank: number; onOpen: () => void }) {
  const tier = tierOf(row);
  return (
    <div className="ws-row" onClick={onOpen} role="button" tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter") onOpen(); }}
      style={{
        position: "relative", display: "flex", flexDirection: "column", gap: "11px", cursor: "pointer",
        backgroundColor: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: "13px",
        padding: "16px 18px", boxShadow: "0 1px 2px rgba(0,0,0,.03)",
      }}>
      {/* Header: rank + mark + name + tier + conviction */}
      <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
        <span style={{ fontFamily: MONO, fontSize: "12px", color: "var(--ink-subtle)", width: "20px", flexShrink: 0 }}>{String(rank).padStart(2, "0")}</span>
        <Mark name={row.accountName} big />
        <span className="ds-display" style={{ fontSize: "16px", fontWeight: 600, letterSpacing: "-0.01em", color: "var(--ink)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.accountName}</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11px", fontWeight: 700, padding: "3px 9px", borderRadius: "999px", backgroundColor: tier.tint, color: tier.fg, border: `1px solid ${tier.border}`, flexShrink: 0 }}>
          {tier.label === "Act now" && <i className="ph-fill ph-lightning" style={{ fontSize: "11px" }} aria-hidden="true" />}{tier.label}
        </span>
        <span style={{ marginLeft: "auto", display: "flex", alignItems: "baseline", gap: "5px", flexShrink: 0 }}>
          <span style={{ fontFamily: MONO, fontSize: "10px", color: "var(--ink-subtle)", letterSpacing: "0.04em" }}>WHY-NOW</span>
          <span style={{ fontFamily: MONO, fontSize: "17px", fontWeight: 700, color: tier.fg }}>{row.conviction}</span>
        </span>
      </div>

      {/* Facet chips: the stack */}
      <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", paddingLeft: "32px" }}>
        {row.facets.map((f, i) => <FacetChip key={i} facet={f} />)}
      </div>

      {/* Why now line */}
      <p style={{ margin: 0, paddingLeft: "32px", fontSize: "13.5px", lineHeight: 1.5, color: "var(--ink-muted)" }}>{row.whyNow}</p>

      {/* Footer */}
      <div style={{ display: "flex", alignItems: "center", gap: "10px", paddingLeft: "32px" }}>
        {row.lastAt && <span style={{ fontSize: "12px", color: "var(--ink-subtle)" }}>{relTime(row.lastAt)}</span>}
        <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: "5px", fontFamily: MONO, fontSize: "12px", fontWeight: 500, color: "var(--blue)" }}>
          Open the read <i className="ph ph-arrow-right" style={{ fontSize: "12px" }} aria-hidden="true" />
        </span>
      </div>
    </div>
  );
}

function FacetChip({ facet }: { facet: Facet }) {
  const s = FACET_STYLE[facet.kind];
  return (
    <span title={facet.detail} style={{
      display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11.5px", fontWeight: 600,
      padding: "4px 9px", borderRadius: "7px", backgroundColor: s.tint, color: s.fg, border: `1px solid ${s.border}`,
    }}>
      <i className={`ph ${s.icon}`} style={{ fontSize: "12px" }} aria-hidden="true" />
      {facet.label}
    </span>
  );
}

// ─── Demoted hiring-only row ──────────────────────────────────────────────────

function HiringRow({ row, onOpen }: { row: CompoundRow; onOpen: () => void }) {
  return (
    <div className="ws-row" onClick={onOpen} role="button" tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter") onOpen(); }}
      style={{ display: "flex", alignItems: "center", gap: "12px", padding: "11px 14px", borderRadius: "10px", border: "1px solid var(--border-subtle)", backgroundColor: "var(--surface-1)", cursor: "pointer" }}>
      <Mark name={row.accountName} />
      <span style={{ fontSize: "13.5px", fontWeight: 600, color: "var(--ink)" }}>{row.accountName}</span>
      <span style={{ fontSize: "12.5px", color: "var(--ink-muted)" }}>{row.whyNow}</span>
      <i className="ph ph-arrow-right" style={{ marginLeft: "auto", fontSize: "12px", color: "var(--ink-subtle)" }} aria-hidden="true" />
    </div>
  );
}

// ─── Community mention row ────────────────────────────────────────────────────

function CommunityRow({ it, icon = "ph-chats-circle" }: { it: CommunityItem; icon?: string }) {
  const meta = [it.source, relTime(it.at)].filter(Boolean).join("  ·  ");
  return (
    <div className="ws-row" style={{ display: "flex", alignItems: "flex-start", gap: "14px", padding: "13px 4px", borderBottom: "1px solid var(--border-subtle)" }}>
      <div style={{ width: "32px", height: "32px", borderRadius: "9px", flexShrink: 0, backgroundColor: "var(--surface-3)", border: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <i className={`ph ${icon}`} style={{ fontSize: "15px", color: "var(--ink-muted)" }} aria-hidden="true" />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: "14px", lineHeight: 1.5, color: "var(--ink)" }}>{it.title}</p>
        <span style={{ fontSize: "12px", color: "var(--ink-subtle)", marginTop: "4px", display: "inline-block" }}>{meta}</span>
      </div>
      {it.url && (
        <a href={it.url} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} style={{ ...linkBtn, textDecoration: "none" }}>
          View source <i className="ph ph-arrow-up-right" style={{ fontSize: "12px" }} aria-hidden="true" />
        </a>
      )}
    </div>
  );
}

// ─── Sidebar / filter pieces ──────────────────────────────────────────────────

function TypeItem({ icon, label, count, active, onClick }: { icon: string; label: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className="ws-row" style={{
      display: "flex", alignItems: "center", gap: "10px", width: "100%", textAlign: "left",
      height: "34px", padding: "0 10px", borderRadius: "8px", cursor: "pointer",
      border: active ? "1px solid var(--border)" : "1px solid transparent",
      backgroundColor: active ? "var(--surface-1)" : "transparent",
      color: active ? "var(--ink)" : "var(--ink-muted)",
      fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", fontWeight: active ? 600 : 500,
    }}>
      <i className={`ph ${icon}`} style={{ fontSize: "15px", width: "15px", color: active ? "var(--blue)" : "var(--ink-subtle)" }} aria-hidden="true" />
      {label}
      <span style={{ marginLeft: "auto", fontSize: "11px", fontWeight: 600, color: "var(--ink-subtle)" }}>{count}</span>
    </button>
  );
}

function Chip({ label, icon, active, onClick }: { label: string; icon?: string; active: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} style={{
      display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12.5px", fontWeight: 600,
      padding: "6px 12px", borderRadius: "8px", cursor: "pointer", fontFamily: "var(--font-geist-sans)",
      border: active ? "1px solid var(--ink)" : "1px solid var(--border)",
      backgroundColor: active ? "var(--ink)" : "var(--surface-1)",
      color: active ? "var(--surface-1)" : "var(--ink-muted)",
    }}>
      {icon && <i className={`ph ${icon}`} style={{ fontSize: "13px" }} aria-hidden="true" />}
      {label}
    </button>
  );
}

// ─── Atoms ───────────────────────────────────────────────────────────────────

function Mark({ name, url, big }: { name: string; url?: string | null; big?: boolean }) {
  return <Logo name={name} url={url} size={big ? 26 : 18} radius={big ? 7 : 5} />;
}

function Center({ children }: { children: React.ReactNode }) {
  return <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "80px 30px" }}>{children}</div>;
}

// Content-shaped loading: five feed-card skeletons matching CompoundCard, not a bare dot.
function FeedSkeleton() {
  return (
    <div style={{ padding: "16px 30px 48px", display: "flex", flexDirection: "column", gap: "12px" }} aria-hidden="true">
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} style={{ backgroundColor: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: "13px", padding: "16px 18px", display: "flex", flexDirection: "column", gap: "11px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <Skeleton w={20} h={12} />
            <Skeleton w={30} h={30} r={9} />
            <Skeleton w={150} h={15} />
            <Skeleton w={74} h={20} r={999} style={{ marginLeft: "auto" }} />
          </div>
          <div style={{ display: "flex", gap: "6px", paddingLeft: "32px" }}>
            <Skeleton w={92} h={22} r={7} />
            <Skeleton w={68} h={22} r={7} />
            <Skeleton w={104} h={22} r={7} />
          </div>
          <Skeleton w="80%" h={11} style={{ marginLeft: "32px" }} />
        </div>
      ))}
    </div>
  );
}

const linkBtn: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: "5px", flexShrink: 0, background: "transparent", border: "none",
  color: "var(--ink-subtle)", fontFamily: MONO, fontSize: "12px", fontWeight: 500, cursor: "pointer", whiteSpace: "nowrap", paddingTop: "2px",
};
