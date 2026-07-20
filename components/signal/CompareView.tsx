"use client";

// Compare tab — "How do we stack up, and what did winners do?"
// PASS 1: quantitative diff — your repo vs competitors (same GitHub API as the
// signal scanner). Answer-first: headline gap on top, metric table below, amber
// chips flag where you're behind. Graceful when a repo can't be fetched.
// PASS 2: playbook — 3 curated teardowns of how real DevTool companies broke out.
// Expand each card for the full story.

import { useState, type CSSProperties } from "react";
import type { CompareResult, RepoStats, GapFlag } from "@/lib/signal/compare";
import { PLAYBOOK, type Teardown } from "@/lib/signal/playbook";

// ─── Format helpers ────────────────────────────────────────────────────────────

function fmt(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, "")}k`;
  return n.toLocaleString();
}

function multi(m: number): string {
  if (m >= 99) return "∞";
  if (m >= 10) return `${Math.round(m)}×`;
  return `${m.toFixed(1).replace(/\.0$/, "")}×`;
}

function timeAgo(iso: string | null): string {
  if (!iso) return "—";
  const ms = Date.now() - new Date(iso).getTime();
  const d = Math.floor(ms / 86400000);
  if (d === 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 7) return `${d}d ago`;
  if (d < 30) return `${Math.floor(d / 7)}w ago`;
  if (d < 365) return `${Math.floor(d / 30)}mo ago`;
  return `${Math.floor(d / 365)}y ago`;
}

function metricVal(r: RepoStats, key: "stars" | "forks" | "watchers"): number {
  if (key === "stars") return r.stars;
  if (key === "forks") return r.forks;
  return r.watchers;
}

function buildHeadline(result: CompareResult): string {
  if (!result.your) return "Set your repo in Signals first to see how you compare. Competitor stats below.";
  if (result.your.error) return `Couldn't load your repo: ${result.your.error}`;
  const amber = result.gaps.filter((g) => g.severity === "amber");
  if (result.gaps.length === 0) return "You're competitive across all metrics against these repos.";
  if (amber.length === 0) {
    const labels = [...new Set(result.gaps.map((g) => g.metricLabel.toLowerCase()))].join(", ");
    return `You're tracking within range — minor gaps on ${labels}.`;
  }
  const worst = amber[0];
  const name = worst.competitor.split("/")[1] ?? worst.competitor;
  if (worst.multiplier >= 99) return `${name} has ${fmt(worst.theirs)} ${worst.metricLabel.toLowerCase()} — you have zero. Biggest gap.`;
  return `${name} is ${multi(worst.multiplier)} ahead on ${worst.metricLabel.toLowerCase()} (${fmt(worst.theirs)} vs. ${fmt(worst.yours)}). Your biggest gap.`;
}

type MetricKey = "stars" | "forks" | "watchers";
const METRICS: Array<{ key: MetricKey; label: string }> = [
  { key: "stars",    label: "Stars"    },
  { key: "forks",    label: "Forks"    },
  { key: "watchers", label: "Watchers" },
];

// ─── Atoms ─────────────────────────────────────────────────────────────────────

function Kicker({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ fontSize: "11px" as const, color: "var(--ink-subtle)" }}>
      {children}
    </span>
  );
}

type TagTone = "default" | "amber" | "info" | "you";

function Tag({ children, tone = "default" }: { children: React.ReactNode; tone?: TagTone }) {
  const map: Record<TagTone, CSSProperties> = {
    default: { backgroundColor: "var(--surface-2)", border: "0.5px solid var(--border)", color: "var(--ink-subtle)" },
    amber:   { backgroundColor: "var(--warning-muted)", border: "0.5px solid rgba(217,119,6,0.3)", color: "var(--warning)" },
    info:    { backgroundColor: "var(--surface-2)", border: "0.5px solid var(--border-strong)", color: "var(--ink-muted)" },
    you:     { backgroundColor: "var(--blue-muted)", border: "0.5px solid var(--blue-border)", color: "var(--blue)" },
  };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", height: "18px", padding: "0 6px", borderRadius: "5px", fontFamily: "var(--font-geist-mono)", fontSize: "10px", ...map[tone] }}>
      {children}
    </span>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div style={{ maxWidth: "820px", margin: "0 auto", width: "100%" }}>{children}</div>;
}

function Pulse() {
  return (
    <span style={{ position: "relative", width: "22px", height: "22px", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <span style={{ position: "absolute", width: "9px", height: "9px", borderRadius: "50%", backgroundColor: "var(--blue)", animation: "ds-ping 1.5s ease-out infinite" }} />
      <span style={{ position: "relative", width: "8px", height: "8px", borderRadius: "50%", backgroundColor: "var(--blue)" }} />
    </span>
  );
}

// ─── Main component ────────────────────────────────────────────────────────────

export function CompareView({ accessToken }: { accessToken: string }) {
  const [inputs, setInputs] = useState(["", "", ""]);
  const [phase, setPhase] = useState<"idle" | "loading" | "error" | "results">("idle");
  const [result, setResult] = useState<CompareResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filled = inputs.map((s) => s.trim()).filter(Boolean);

  async function run() {
    if (filled.length === 0) return;
    setPhase("loading");
    setError(null);
    try {
      const res = await fetch("/api/signal/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ competitors: filled }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Compare failed.");
      setResult(data as CompareResult);
      setPhase("results");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Compare failed.");
      setPhase("error");
    }
  }

  // ── Loading ─────────────────────────────────────────────────────────────────
  if (phase === "loading") {
    return (
      <Shell>
        <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "28px 24px", display: "flex", alignItems: "center", gap: "12px" }}>
          <Pulse />
          <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-muted)" }}>Fetching competitor stats…</span>
        </div>
      </Shell>
    );
  }

  // ── Error ───────────────────────────────────────────────────────────────────
  if (phase === "error") {
    return (
      <Shell>
        <div style={{ padding: "12px 16px", borderRadius: "8px", backgroundColor: "var(--danger-muted)", border: "1px solid rgba(220,38,38,0.18)", fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--danger)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
          <span>{error}</span>
          <button onClick={() => setPhase("idle")} style={ghostErrBtn}>Try again</button>
        </div>
      </Shell>
    );
  }

  // ── Results ─────────────────────────────────────────────────────────────────
  if (phase === "results" && result) {
    const hasYour = !!result.your && !result.your.error;
    const allRepos: RepoStats[] = [...(result.your ? [result.your] : []), ...result.competitors];
    const gapMap = new Map<string, GapFlag>();
    for (const g of result.gaps) gapMap.set(`${g.metric}:${g.competitor}`, g);
    const headline = buildHeadline(result);
    const gridCols = `120px repeat(${allRepos.length}, 1fr)`;
    const amberGaps = result.gaps.filter((g) => g.severity === "amber");

    return (
      <Shell>
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>

          {/* Answer card — headline diff */}
          <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "16px 20px", display: "flex", flexDirection: "column", gap: "10px" }}>
            <Kicker>How you compare</Kicker>
            <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "15px", fontWeight: 500, lineHeight: 1.5, letterSpacing: "-0.01em", color: "var(--ink)" }}>
              {headline}
            </p>
            {amberGaps.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
                {amberGaps.slice(0, 5).map((g) => {
                  const name = g.competitor.split("/")[1] ?? g.competitor;
                  return (
                    <Tag key={`${g.metric}:${g.competitor}`} tone="amber">
                      {name} · {g.metricLabel.toLowerCase()} · {multi(g.multiplier)} ahead
                    </Tag>
                  );
                })}
              </div>
            )}
          </div>

          {/* Metric comparison table */}
          <div className="ds-soft-card" style={{ borderRadius: "12px", overflow: "hidden" }}>

            {/* Header row */}
            <div style={{ display: "grid", gridTemplateColumns: gridCols, padding: "12px 20px", borderBottom: "0.5px solid var(--border)", gap: "12px", alignItems: "center" }}>
              <div />
              {allRepos.map((r, i) => {
                const isYours = i === 0 && hasYour;
                return (
                  <div key={i} style={{ display: "flex", alignItems: "center", gap: "5px", overflow: "hidden", minWidth: 0 }}>
                    <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: isYours ? "var(--blue)" : "var(--ink-subtle)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {r.fullName}
                    </span>
                    {isYours && <Tag tone="you">YOU</Tag>}
                    {r.error && (
                      <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "9px", color: "var(--danger)", border: "0.5px solid rgba(220,38,38,0.3)", borderRadius: "4px", padding: "1px 4px", flexShrink: 0 }}>error</span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Metric rows */}
            {METRICS.map(({ key, label }, ri) => (
              <div
                key={key}
                style={{
                  display: "grid", gridTemplateColumns: gridCols, padding: "13px 20px",
                  gap: "12px", alignItems: "center",
                  borderBottom: ri < METRICS.length - 1 ? "0.5px solid var(--border-subtle)" : undefined,
                }}
              >
                <div style={{ fontSize: "10px" as const, color: "var(--ink-subtle)" }}>
                  {label}
                </div>
                {allRepos.map((r, i) => {
                  const isYours = i === 0 && hasYour;
                  const val = metricVal(r, key);
                  const gap = !isYours && !r.error ? gapMap.get(`${key}:${r.fullName}`) : undefined;
                  return (
                    <div key={i} style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                      {r.error ? (
                        <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "12px", color: "var(--ink-placeholder)" }}>—</span>
                      ) : (
                        <>
                          <span style={{
                            fontFamily: "var(--font-geist-mono)", fontSize: "14px",
                            fontWeight: isYours ? 600 : 400,
                            color: isYours ? "var(--ink)" : "var(--ink-muted)",
                          }}>
                            {fmt(val)}
                          </span>
                          {gap && (
                            <Tag tone={gap.severity}>{multi(gap.multiplier)} ahead</Tag>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}

            {/* Last-push row */}
            <div style={{ display: "grid", gridTemplateColumns: gridCols, padding: "13px 20px", gap: "12px", alignItems: "center" }}>
              <div style={{ fontSize: "10px" as const, color: "var(--ink-subtle)" }}>
                Last push
              </div>
              {allRepos.map((r, i) => {
                const isYours = i === 0 && hasYour;
                return (
                  <div key={i} style={{ fontFamily: "var(--font-geist-mono)", fontSize: "12px", color: isYours ? "var(--ink-muted)" : "var(--ink-subtle)" }}>
                    {r.error ? "—" : timeAgo(r.pushedAt)}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Repo descriptions */}
          {allRepos.some((r) => !r.error && r.description) && (
            <div style={{ display: "flex", flexDirection: "column", gap: "5px", padding: "0 2px" }}>
              {allRepos.map((r, i) =>
                !r.error && r.description ? (
                  <p key={i} style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "12px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>
                    <span style={{ fontFamily: "var(--font-geist-mono)", color: "var(--ink-placeholder)" }}>{r.fullName}</span>
                    {" — "}
                    {r.description}
                  </p>
                ) : null
              )}
            </div>
          )}

          {/* Error notes */}
          {allRepos.some((r) => r.error) && (
            <div style={{ display: "flex", flexDirection: "column", gap: "3px", padding: "0 2px" }}>
              {allRepos.filter((r) => r.error).map((r, i) => (
                <p key={i} style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "12px", color: "var(--danger)" }}>
                  {r.fullName}: {r.error}
                </p>
              ))}
            </div>
          )}

          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button onClick={() => setPhase("idle")} style={ghostSecBtn}>Change competitors</button>
          </div>

          <PlaybookSection />
        </div>
      </Shell>
    );
  }

  // ── Idle — input form ────────────────────────────────────────────────────────
  return (
    <Shell>
      <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "24px 22px", display: "flex", flexDirection: "column", gap: "18px" }}>
        <div>
          <Kicker>Compare</Kicker>
          <h2 style={{ margin: "6px 0 4px", fontFamily: "var(--font-geist-sans)", fontSize: "18px", fontWeight: 600, letterSpacing: "-0.02em", color: "var(--ink)", lineHeight: 1.2 }}>
            How do you stack up?
          </h2>
          <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
            Enter up to 3 competitor repos. We pull their public GitHub stats and show where you stand.
          </p>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {([0, 1, 2] as const).map((i) => (
            <input
              key={i}
              type="text"
              value={inputs[i]}
              onChange={(e) => setInputs((p) => { const n = [...p]; n[i] = e.target.value; return n; })}
              onKeyDown={(e) => { if (e.key === "Enter" && filled.length > 0) void run(); }}
              placeholder={`owner/repo${i === 0 ? "" : ` (optional)`}`}
              style={{
                height: "38px", padding: "0 12px", borderRadius: "8px",
                border: "1px solid var(--border-strong)", backgroundColor: "var(--surface-1)",
                fontFamily: "var(--font-geist-mono)", fontSize: "13px", color: "var(--ink)",
                outline: "none", width: "100%", boxSizing: "border-box",
                transition: "border-color 150ms",
              }}
            />
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button
            onClick={() => void run()}
            disabled={filled.length === 0}
            style={{
              height: "36px", padding: "0 18px", borderRadius: "8px", border: "none",
              backgroundColor: filled.length > 0 ? "var(--blue)" : "var(--surface-3)",
              color: filled.length > 0 ? "#fff" : "var(--ink-placeholder)",
              fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500,
              cursor: filled.length > 0 ? "pointer" : "default",
              transition: "background-color 150ms",
            }}
          >
            Compare
          </button>
        </div>
      </div>

      <PlaybookSection />
    </Shell>
  );
}

// ─── Playbook (PASS 2) ─────────────────────────────────────────────────────────

function TeardownCard({ t }: { t: Teardown }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="ds-soft-card" style={{ borderRadius: "12px", overflow: "hidden" }}>
      <button
        onClick={() => setOpen((v) => !v)}
        style={{
          width: "100%", display: "flex", alignItems: "flex-start", gap: "14px",
          padding: "16px 18px", background: "none", border: "none", cursor: "pointer",
          textAlign: "left",
        }}
      >
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "6px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "15px", fontWeight: 600, letterSpacing: "-0.01em", color: "var(--ink)" }}>
              {t.company}
            </span>
            <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "10px", color: "var(--ink-subtle)", border: "0.5px solid var(--border)", borderRadius: "5px", padding: "1px 6px" }}>
              {t.category}
            </span>
          </div>
          <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
            <span style={{ color: "var(--ink-subtle)", fontStyle: "italic" }}>The move: </span>
            {t.move}
          </p>
        </div>
        <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "14px", color: "var(--ink-placeholder)", flexShrink: 0, paddingTop: "2px", transition: "transform 150ms", transform: open ? "rotate(90deg)" : "rotate(0deg)" }}>
          ›
        </span>
      </button>

      {open && (
        <div style={{ borderTop: "0.5px solid var(--border-subtle)", padding: "16px 18px 18px", display: "flex", flexDirection: "column", gap: "12px" }}>
          <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "14px", lineHeight: 1.6, color: "var(--ink-muted)", fontWeight: 500 }}>
            {t.summary}
          </p>
          {t.detail.map((para, i) => (
            <p key={i} style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "13px", lineHeight: 1.65, color: "var(--ink-muted)" }}>
              {para}
            </p>
          ))}
          <div style={{ borderTop: "0.5px solid var(--border-subtle)", paddingTop: "10px", display: "flex", flexDirection: "column", gap: "4px" }}>
            <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "13px", lineHeight: 1.5, color: "var(--ink)" }}>
              <span style={{ fontSize: "10px" as const, color: "var(--success)", marginRight: "8px" }}>Outcome</span>
              {t.outcome}
            </p>
            <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "11px", color: "var(--ink-placeholder)", lineHeight: 1.4 }}>
              {t.sourceNote}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function PlaybookSection() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginTop: "8px" }}>
      <div style={{ padding: "0 2px" }}>
        <span style={{ fontSize: "11px" as const, color: "var(--ink-subtle)" }}>Playbook</span>
        <p style={{ margin: "4px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-muted)" }}>
          How comparable DevTool companies broke out — expand each to read the story.
        </p>
      </div>
      {PLAYBOOK.map((t) => <TeardownCard key={t.id} t={t} />)}
    </div>
  );
}

const ghostErrBtn: CSSProperties = {
  height: "28px", padding: "0 10px", borderRadius: "8px", border: "1px solid rgba(220,38,38,0.3)",
  backgroundColor: "transparent", color: "var(--danger)", fontFamily: "var(--font-geist-sans)", fontSize: "12px", fontWeight: 500, cursor: "pointer",
};

const ghostSecBtn: CSSProperties = {
  height: "30px", padding: "0 12px", borderRadius: "8px", border: "1px solid var(--border-strong)",
  backgroundColor: "transparent", color: "var(--ink-muted)", fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500, cursor: "pointer",
};
