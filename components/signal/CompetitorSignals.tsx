"use client";

// Competitor signals — a dedicated home for what your rivals are doing and where
// your space is being talked about. Three real sources:
//   1. Adopting a competitor's OSS — companies on a rival's repo (in-market to win).
//   2. Competitor & comparison threads — live public conversations naming a competitor.
//   3. Space chatter — discussions in your space matched to your keywords.
// Plus a "track a competitor" control. All data is real (from the store + live
// listening); threads are pointers to public discussions, one click to read or reply.
// No fabrication, no em-dashes.

import { useCallback, useEffect, useState } from "react";
import { CockpitNav } from "./CockpitNav";
import { Skeleton } from "./craft";
import { Logo } from "./Logo";
import { SectionGuide } from "./SectionGuide";
import type { CompoundRow } from "@/lib/signal/feed";
import { tierFor as computeTier } from "@/lib/signal/scoring";
import type { FitBand } from "@/lib/signal/types";
import type { CommunityThread } from "@/lib/signal/community-listen";

const MONO = "var(--font-geist-mono)";
const MARK_COLORS = ["#1C2B4A", "#7A3FA8", "#3F6B8A", "#B5742A", "#2E7D6B"];
type Nav = "companion" | "accounts" | "ask" | "signals" | "competitor-signals" | "integrations" | "import" | "agent" | "playbook" | "customers" | "settings";

interface Competitor { repo: string; name: string }
interface PositioningAngle { angle: string; why: string }
interface PosState { loading?: boolean; angles?: PositioningAngle[]; error?: boolean }
interface FeedData {
  repoName: string;
  competitors: Competitor[];
  adopters: CompoundRow[];
  competitorThreads: CommunityThread[];
  categoryThreads: CommunityThread[];
  problemThreads?: CommunityThread[]; // brand-agnostic discussions of the problem you solve
  socialCount?: number; // Twitter/Reddit pointers folded in from the worker bridge
}

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try { return JSON.parse(text) as Record<string, unknown>; }
  catch { throw new Error(res.ok ? "Unexpected response." : `Request failed (${res.status}).`); }
}

function relTime(at: string | null): string {
  if (!at) return "";
  const t = Date.parse(at);
  if (Number.isNaN(t)) return "";
  const days = Math.floor((Date.now() - t) / 86_400_000);
  if (days < 1) return "today";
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

export function CompetitorSignals({ accessToken, email, onNavigate, onOpenAccount }: {
  accessToken: string;
  email: string;
  onNavigate: (tab: Nav) => void;
  onOpenAccount: (a: { id: string; name: string }) => void;
}) {
  const [data, setData] = useState<FeedData | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [newComp, setNewComp] = useState("");
  const [saving, setSaving] = useState(false);

  const auth = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };

  const load = useCallback(async () => {
    setPhase("loading");
    try {
      const res = await fetch("/api/signal/competitor-feed", { headers: { Authorization: `Bearer ${accessToken}` } });
      const d = await readJson(res);
      if (d.error) throw new Error(String(d.error));
      setData(d as unknown as FeedData);
      setPhase("ready");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load competitor signals.");
      setPhase("error");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  useEffect(() => { void load(); }, [load]);

  async function patchCompetitors(body: Record<string, unknown>) {
    setSaving(true);
    try {
      await fetch("/api/signal/competitors", { method: "PATCH", headers: auth, body: JSON.stringify(body) });
      await load();
    } catch { /* keep current state */ }
    setSaving(false);
  }

  async function addCompetitor() {
    const v = newComp.trim();
    if (!v || saving) return;
    setNewComp("");
    await patchCompetitors({ add: v });
  }

  const competitors = data?.competitors ?? [];
  const adopters = data?.adopters ?? [];
  const competitorThreads = data?.competitorThreads ?? [];
  const categoryThreads = data?.categoryThreads ?? [];
  const problemThreads = data?.problemThreads ?? [];
  const socialNote = (data?.socialCount ?? 0) > 0 ? " Includes Twitter and Reddit." : "";

  return (
    <div style={{ minHeight: "100vh", backgroundColor: "var(--canvas)", fontFamily: "var(--font-geist-sans)", color: "var(--ink)" }}>
      <div style={{ width: "100%", display: "flex", alignItems: "stretch", minHeight: "100vh" }}>
        <CockpitNav active="competitor-signals" email={email} onNavigate={onNavigate} />

        <main style={{ flex: 1, minWidth: 0 }}>
          <div style={{ padding: "26px 30px 48px", display: "flex", flexDirection: "column", gap: "22px" }}>
            {/* Header (full width) */}
            <div>
              <h1 className="ds-display" style={{ fontSize: "26px", fontWeight: 700, letterSpacing: "-0.03em", margin: "0 0 6px" }}>Competitor signals</h1>
              <p style={{ fontSize: "14px", color: "var(--ink-muted)", margin: 0, lineHeight: 1.5 }}>
                Who is adopting a rival, and where your space is being talked about. One click to read or reply.
              </p>
            </div>

            <SectionGuide
              id="competitors"
              title="How to use Competitor signals"
              hue="var(--hue-red)"
              steps={[
                "Add the competitors you care about (a repo like owner/name, or just a name).",
                "See who is adopting their open source (in-market to win), and the live threads where they come up.",
                "Problem-space discussions surface people talking about the problem you solve, even when nobody names you or a rival. One click to read or reply.",
              ]}
            />

            {/* Two columns: the competitor-relevant feed (wide) + the track control and
                brand-agnostic chatter (a right rail), so the horizontal space is used. */}
            <div className="competitor-grid" style={{ display: "grid", gridTemplateColumns: "1fr minmax(300px, 360px)", gap: "22px", alignItems: "start" }}>
              {/* LEFT: the wide feed */}
              <div style={{ display: "flex", flexDirection: "column", gap: "22px", minWidth: 0 }}>
                {phase === "loading" && <SectionsSkeleton />}
                {phase === "error" && <Center><span style={{ fontSize: "14px", color: "var(--danger)" }}>{error}</span></Center>}
                {phase === "ready" && (
                  <>
                    {/* Adopting a competitor's OSS (the one section that needs width) */}
                    <Section
                      icon="ph-git-fork"
                      title="Adopting a competitor's OSS"
                      caption="Companies on a rival's open source. In-market to win."
                      count={adopters.length}
                    >
                      {adopters.length === 0 ? (
                        <Empty>
                          {competitors.some((c) => c.repo.includes("/"))
                            ? "No companies adopting a tracked competitor's repo yet. We will surface them as they engage."
                            : "Track a competitor by its owner/name repo to see who is adopting their open source."}
                        </Empty>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                          {adopters.map((r) => <AdopterRow key={r.accountId} row={r} onOpen={() => onOpenAccount({ id: r.accountId, name: r.accountName })} />)}
                        </div>
                      )}
                    </Section>

                    {/* Competitor & comparison threads */}
                    <Section
                      icon="ph-chats-circle"
                      title="Competitor & comparison threads"
                      caption={`Public conversations naming a competitor, or weighing them against you.${socialNote}`}
                      count={competitorThreads.length}
                    >
                      {competitorThreads.length === 0 ? (
                        <Empty>
                          {competitors.length
                            ? "No competitor conversations surfaced in the recent window. We keep checking."
                            : "Add a competitor to start tracking the conversations they show up in."}
                        </Empty>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                          {competitorThreads.map((t, i) => <ThreadRow key={`${t.url}:${i}`} t={t} />)}
                        </div>
                      )}
                    </Section>
                  </>
                )}
              </div>

              {/* RIGHT rail: the track control + brand-agnostic chatter (narrow lists) */}
              <div style={{ display: "flex", flexDirection: "column", gap: "18px", minWidth: 0 }}>
                {/* Track a competitor */}
                <div style={{ border: "1px solid var(--border)", borderRadius: "13px", backgroundColor: "var(--surface-1)", padding: "16px 18px" }}>
                  <div style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "11px" }}>
                    Tracking
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
                    {competitors.map((c) => (
                      <span key={c.repo} style={{ display: "inline-flex", alignItems: "center", gap: "7px", fontSize: "12.5px", fontWeight: 600, color: "var(--ink)", backgroundColor: "var(--warning-muted)", border: "1px solid var(--warning)", borderRadius: "8px", padding: "5px 8px 5px 11px" }}>
                        <i className="ph-fill ph-crosshair" style={{ fontSize: "12px", color: "var(--warning)" }} aria-hidden="true" />
                        {c.name}
                        <button onClick={() => void patchCompetitors({ remove: c.repo })} disabled={saving} aria-label={`Stop tracking ${c.name}`} style={{ background: "none", border: "none", cursor: saving ? "default" : "pointer", color: "var(--ink-subtle)", display: "flex", padding: "2px" }}>
                          <i className="ph ph-x" style={{ fontSize: "12px" }} aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                    {competitors.length === 0 && (
                      <span style={{ fontSize: "12.5px", color: "var(--ink-subtle)" }}>No competitors tracked yet. Add one to start listening.</span>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: "8px", marginTop: "12px" }}>
                    <input
                      value={newComp}
                      onChange={(e) => setNewComp(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") void addCompetitor(); }}
                      placeholder="Competitor repo or name"
                      spellCheck={false}
                      style={{ flex: 1, minWidth: 0, fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "9px", padding: "9px 12px", outline: "none" }}
                    />
                    <button onClick={() => void addCompetitor()} disabled={saving || !newComp.trim()} className="ds-press" style={{
                      display: "inline-flex", alignItems: "center", gap: "6px", flexShrink: 0,
                      backgroundColor: "var(--blue)", color: "#fff", border: "none", borderRadius: "9px", padding: "9px 15px",
                      fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, cursor: saving || !newComp.trim() ? "default" : "pointer",
                      boxShadow: "var(--accent-shadow)", opacity: !newComp.trim() ? 0.6 : 1,
                    }}>
                      <i className="ph ph-plus" style={{ fontSize: "13px" }} aria-hidden="true" /> Track
                    </button>
                  </div>
                  <p style={{ margin: "9px 0 0", fontSize: "11.5px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>
                    An owner/name repo tracks who adopts their open source AND the conversations they show up in. A bare name tracks the conversations only.
                  </p>
                  {competitors.length > 0 && <PositioningRow competitors={competitors} accessToken={accessToken} />}
                </div>

                {phase === "ready" && (
                  <>
                    {/* Problem-space discussions (brand-agnostic) */}
                    <Section
                      icon="ph-lightbulb"
                      title="Problem-space discussions"
                      caption={`People discussing the problem you solve, even when nobody names you or a rival.${socialNote}`}
                      count={problemThreads.length}
                    >
                      {problemThreads.length === 0 ? (
                        <Empty>No problem-space discussions surfaced yet. Add customers or run a scan so we can learn the problem you solve, then we search for it.</Empty>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                          {problemThreads.map((t, i) => <ThreadRow key={`${t.url}:${i}`} t={t} />)}
                        </div>
                      )}
                    </Section>

                    {/* Space chatter (keyword-matched) */}
                    <Section
                      icon="ph-broadcast"
                      title="Space chatter"
                      caption={`Discussions naming your space keywords in the title.${socialNote}`}
                      count={categoryThreads.length}
                    >
                      {categoryThreads.length === 0 ? (
                        <Empty>No discussions named your space keywords in the recent window.</Empty>
                      ) : (
                        <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
                          {categoryThreads.map((t, i) => <ThreadRow key={`${t.url}:${i}`} t={t} />)}
                        </div>
                      )}
                    </Section>
                  </>
                )}
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

// ─── Section wrapper ──────────────────────────────────────────────────────────

function Section({ icon, title, caption, count, children }: { icon: string; title: string; caption: string; count: number; children: React.ReactNode }) {
  return (
    <section>
      <div style={{ display: "flex", alignItems: "center", gap: "9px", marginBottom: "3px" }}>
        <i className={`ph ${icon}`} style={{ fontSize: "16px", color: "var(--ink-muted)" }} aria-hidden="true" />
        <h2 className="ds-display" style={{ fontSize: "16px", fontWeight: 700, letterSpacing: "-0.01em", margin: 0 }}>{title}</h2>
        {count > 0 && <span style={{ fontFamily: MONO, fontSize: "11px", color: "var(--ink-subtle)" }}>{count}</span>}
      </div>
      <p style={{ margin: "0 0 12px", fontSize: "12.5px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>{caption}</p>
      {children}
    </section>
  );
}

// ─── Adopter row (a company on a competitor's OSS) ────────────────────────────

function AdopterRow({ row, onOpen }: { row: CompoundRow; onOpen: () => void }) {
  const tier = tierOf(row);
  return (
    <div className="ws-row" onClick={onOpen} role="button" tabIndex={0}
      onKeyDown={(e) => { if (e.key === "Enter") onOpen(); }}
      style={{ display: "flex", alignItems: "center", gap: "12px", padding: "13px 16px", borderRadius: "12px", border: "1px solid var(--border)", backgroundColor: "var(--surface-1)", cursor: "pointer", boxShadow: "0 1px 2px rgba(0,0,0,.03)" }}>
      <Mark name={row.accountName} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ display: "flex", alignItems: "center", gap: "9px" }}>
          <span className="ds-display" style={{ fontSize: "14.5px", fontWeight: 600, color: "var(--ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.accountName}</span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "10.5px", fontWeight: 700, padding: "2px 8px", borderRadius: "999px", backgroundColor: tier.tint, color: tier.fg, border: `1px solid ${tier.border}`, flexShrink: 0 }}>{tier.label}</span>
        </div>
        <p style={{ margin: "3px 0 0", fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.45, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{row.whyNow}</p>
      </div>
      <span style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", gap: "5px", fontFamily: MONO, fontSize: "12px", fontWeight: 500, color: "var(--blue)" }}>
        Open the read <i className="ph ph-arrow-right" style={{ fontSize: "12px" }} aria-hidden="true" />
      </span>
    </div>
  );
}

// ─── Thread row (a public discussion, one click to reply) ─────────────────────

// Platform icon for the worker-ingested social pointers (Twitter / Reddit / LinkedIn);
// forum/Serper threads keep the kind-based icon.
const SOCIAL_ICON: Record<string, string> = { Twitter: "ph-twitter-logo", Reddit: "ph-reddit-logo", LinkedIn: "ph-linkedin-logo" };

function ThreadRow({ t }: { t: CommunityThread }) {
  const isSocial = !!SOCIAL_ICON[t.source];
  const meta = [t.source, t.competitor, relTime(t.at)].filter(Boolean).join("  ·  ");
  const icon = isSocial ? SOCIAL_ICON[t.source] : t.kind === "comparison" ? "ph-scales" : t.kind === "problem" ? "ph-lightbulb" : t.kind === "category" ? "ph-chats-circle" : "ph-crosshair";
  const accent = (t.kind === "category" || t.kind === "problem") && !isSocial; // neutral tile for brand-agnostic space/problem chatter
  return (
    <a href={t.url} target="_blank" rel="noopener noreferrer" className="ws-row" style={{
      display: "flex", alignItems: "flex-start", gap: "13px", padding: "13px 6px", borderBottom: "1px solid var(--border-subtle)", textDecoration: "none", color: "inherit",
    }}>
      <div style={{ width: "32px", height: "32px", borderRadius: "9px", flexShrink: 0, backgroundColor: accent ? "var(--surface-3)" : "var(--warning-muted)", border: `1px solid ${accent ? "var(--border)" : "var(--warning)"}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <i className={`ph ${icon}`} style={{ fontSize: "15px", color: accent ? "var(--ink-muted)" : "var(--warning)" }} aria-hidden="true" />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <p style={{ margin: 0, fontSize: "13.5px", lineHeight: 1.5, color: "var(--ink)" }}>{t.title}</p>
        <span style={{ fontSize: "11.5px", color: "var(--ink-subtle)", marginTop: "4px", display: "inline-block" }}>{meta}</span>
      </div>
      <span style={{ flexShrink: 0, display: "inline-flex", alignItems: "center", gap: "5px", fontFamily: MONO, fontSize: "11.5px", fontWeight: 500, color: "var(--blue)", paddingTop: "2px" }}>
        Open <i className="ph ph-arrow-up-right" style={{ fontSize: "12px" }} aria-hidden="true" />
      </span>
    </a>
  );
}

// ─── Bits ─────────────────────────────────────────────────────────────────────

function Mark({ name, url }: { name: string; url?: string | null }) {
  return <Logo name={name} url={url} size={34} radius={9} />;
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ padding: "16px 18px", borderRadius: "12px", border: "1px dashed var(--border)", backgroundColor: "var(--surface-2)", fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
      {children}
    </div>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: "60px 0" }}>{children}</div>;
}

// Content-shaped loading: two section blocks each with row skeletons, not a bare spinner.
function SectionsSkeleton() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "22px" }} aria-hidden="true">
      {Array.from({ length: 2 }).map((_, s) => (
        <section key={s}>
          <div style={{ display: "flex", alignItems: "center", gap: "9px", marginBottom: "10px" }}>
            <Skeleton w={18} h={18} r={5} />
            <Skeleton w={s === 0 ? 200 : 160} h={15} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {Array.from({ length: 3 }).map((_, r) => (
              <div key={r} style={{ display: "flex", alignItems: "center", gap: "12px", padding: "13px 16px", borderRadius: "12px", border: "1px solid var(--border)", backgroundColor: "var(--surface-1)" }}>
                <Skeleton w={28} h={28} r={8} />
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "7px" }}>
                  <Skeleton w="42%" h={13} />
                  <Skeleton w="72%" h={11} />
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

// ─── How to position (per tracked competitor) ────────────────────────────────

function PositioningRow({ competitors, accessToken }: { competitors: Competitor[]; accessToken: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const [cache, setCache] = useState<Record<string, PosState>>({});

  async function toggle(name: string) {
    if (open === name) { setOpen(null); return; }
    setOpen(name);
    if (cache[name]?.angles || cache[name]?.loading) return;
    setCache((c) => ({ ...c, [name]: { loading: true } }));
    try {
      const res = await fetch("/api/signal/positioning", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ competitor: name }),
      });
      const j = await readJson(res);
      setCache((c) => ({ ...c, [name]: { angles: Array.isArray(j.angles) ? (j.angles as PositioningAngle[]) : [] } }));
    } catch {
      setCache((c) => ({ ...c, [name]: { error: true } }));
    }
  }

  const state = open ? cache[open] : undefined;
  return (
    <div style={{ marginTop: "14px", borderTop: "1px solid var(--border-subtle)", paddingTop: "14px" }}>
      <div style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "10px" }}>
        How to position
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "7px" }}>
        {competitors.map((c) => {
          const active = open === c.name;
          return (
            <button key={c.repo} onClick={() => void toggle(c.name)} className="ds-press" style={{
              display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", fontWeight: 600,
              padding: "6px 11px", borderRadius: "8px", cursor: "pointer", fontFamily: "var(--font-geist-sans)",
              border: active ? "1px solid var(--blue-border)" : "1px solid var(--border)",
              backgroundColor: active ? "var(--blue-muted)" : "var(--surface-1)",
              color: active ? "var(--blue)" : "var(--ink-muted)",
            }}>
              <i className="ph ph-scales" style={{ fontSize: "13px" }} aria-hidden="true" /> vs {c.name}
            </button>
          );
        })}
      </div>
      {open && (
        <div style={{ marginTop: "12px" }}>
          {state?.loading && <span style={{ fontSize: "12.5px", color: "var(--ink-subtle)" }}>Working out the angles for {open}…</span>}
          {state?.error && <span style={{ fontSize: "12.5px", color: "var(--danger)" }}>Could not load the positioning. Try again.</span>}
          {state?.angles && state.angles.length === 0 && (
            <span style={{ fontSize: "12.5px", color: "var(--ink-subtle)" }}>Add your tool and stage in Settings for sharper positioning.</span>
          )}
          {state?.angles && state.angles.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "9px" }}>
              {state.angles.map((a, i) => (
                <div key={i} style={{ display: "flex", gap: "9px", alignItems: "flex-start" }}>
                  <i className="ph-fill ph-scales" style={{ fontSize: "14px", color: "var(--blue)", marginTop: "2px", flexShrink: 0 }} aria-hidden="true" />
                  <div style={{ minWidth: 0 }}>
                    <p style={{ margin: 0, fontSize: "13px", lineHeight: 1.5, color: "var(--ink)", fontWeight: 500 }}>{a.angle}</p>
                    {a.why && <p style={{ margin: "2px 0 0", fontSize: "12px", lineHeight: 1.45, color: "var(--ink-subtle)" }}>{a.why}</p>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

