"use client";

// Home (the Cockpit) — the primary surface (spec §5). Not a dashboard, a move:
// what changed since last time, the single highest-leverage action, the warm
// accounts to act on, and GTM health at a glance. Reads existing memory (no scan
// is triggered on load); every panel ends in something to do. Honest empty states.

import { useEffect, useState, type CSSProperties } from "react";
import type { FocusResult, FocusRecommendation, PersistedDelta } from "@/lib/signal/types";
import type { HomeSummary, HomeAccount } from "@/lib/signal/home";
import type { PanelAccount } from "./AccountDetail";

const SOURCE_TAG: Record<string, string> = {
  "github-stars": "via repo stars",
  "github-forks": "via repo forks",
  "hn-hiring": "via HN hiring",
};

type TabKey = "signals" | "focus" | "compare" | "ask";

export function HomeView({
  accessToken,
  onOpenAccount,
  onNavigate,
}: {
  accessToken: string;
  onOpenAccount: (a: PanelAccount) => void;
  onNavigate: (tab: TabKey) => void;
}) {
  const [home, setHome] = useState<HomeSummary | null>(null);
  const [focus, setFocus] = useState<FocusResult | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setPhase("loading");
      setError(null);
      try {
        const headers = { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` };
        const [hRes, fRes] = await Promise.all([
          fetch("/api/signal/home", { headers }),
          fetch("/api/signal/focus", { method: "POST", headers }),
        ]);
        const hData = await hRes.json();
        if (!hRes.ok) throw new Error(hData.error ?? "Could not load home.");
        const fData = fRes.ok ? await fRes.json() : null;
        if (cancelled) return;
        setHome(hData as HomeSummary);
        setFocus(fData as FocusResult | null);
        setPhase("ready");
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Could not load home.");
        setPhase("error");
      }
    })();
    return () => { cancelled = true; };
  }, [accessToken]);

  if (phase === "loading") {
    return (
      <Shell>
        <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "28px 24px", display: "flex", alignItems: "center", gap: "12px" }}>
          <Pulse />
          <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-muted)" }}>
            Pulling together what changed in your world…
          </span>
        </div>
      </Shell>
    );
  }

  if (phase === "error" || !home) {
    return (
      <Shell>
        <div style={{ padding: "12px 16px", borderRadius: "8px", backgroundColor: "var(--danger-muted)", border: "1px solid rgba(220,38,38,0.18)", fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--danger)" }}>
          {error ?? "Could not load home."}
        </div>
      </Shell>
    );
  }

  // Baseline state: baseline present, no scan yet.
  // When scanCount > 0 this branch is bypassed and the regular cockpit renders.
  if (home.baseline && home.scanCount === 0) {
    return <BaselineComposition baseline={home.baseline} lastDelta={home.lastDelta} />;
  }

  const topMove: FocusRecommendation | null = focus?.enough ? focus.recommendations[0] ?? null : null;

  return (
    <Shell>
      <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

        {/* ── Since last time ─────────────────────────────────────────────── */}
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <Kicker>Since last time</Kicker>
          <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "19px", fontWeight: 400, lineHeight: 1.4, letterSpacing: "-0.01em", color: "var(--ink)" }}>
            {home.digest}
          </p>
        </div>

        {/* ── Your move this week ─────────────────────────────────────────── */}
        <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "22px 24px", display: "flex", flexDirection: "column", gap: "14px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
            <Kicker>Your move this week</Kicker>
            {topMove && <LeverageChips rec={topMove} />}
          </div>

          {topMove ? (
            <>
              <div>
                <h2 style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "20px", fontWeight: 600, letterSpacing: "-0.02em", lineHeight: 1.25, color: "var(--ink)" }}>
                  {topMove.action}
                </h2>
                <p style={{ margin: "8px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "15px", lineHeight: 1.5, color: "var(--ink-muted)" }}>
                  {topMove.rationale}
                </p>
              </div>
              <EvidenceRow rec={topMove} />
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <CopyTask text={topMove.task} />
                <button onClick={() => onNavigate("focus")} className="ws-row" style={ghostNav}>
                  See all moves →
                </button>
              </div>
            </>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "15px", lineHeight: 1.5, color: "var(--ink)" }}>
                {focus?.thinReason ?? "Not enough signal yet to name a move."}
              </p>
              <button onClick={() => onNavigate("signals")} className="ws-row" style={{ ...ghostNav, alignSelf: "flex-start" }}>
                {home.scanCount === 0 ? "Run your first scan →" : "Go to Signals →"}
              </button>
            </div>
          )}
        </div>

        {/* ── Warm accounts strip ─────────────────────────────────────────── */}
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", padding: "0 2px" }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: "8px" }}>
              <Kicker>{home.warmLabel} accounts</Kicker>
              {home.warm.length > 0 && (
                <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "12px", color: "var(--ink-subtle)" }}>
                  {home.warmLabel === "Warm" ? "engaging with you" : "your top open pipeline"}
                </span>
              )}
            </div>
            {home.counts.open > home.warm.length && (
              <button onClick={() => onNavigate("signals")} style={linkBtn}>View all {home.counts.open} →</button>
            )}
          </div>

          {home.warm.length === 0 ? (
            <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "22px 24px", fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-muted)" }}>
              No accounts in your pipeline yet. {" "}
              <button onClick={() => onNavigate("signals")} style={{ ...linkBtn, fontSize: "14px" }}>Run a scan →</button>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {home.warm.map((a) => (
                <WarmCard key={a.id} account={a} onClick={() => onOpenAccount(a)} />
              ))}
            </div>
          )}
        </div>

        {/* ── GTM Health ──────────────────────────────────────────────────── */}
        <GtmHealthCard scorecard={home.scorecard} />
      </div>
    </Shell>
  );
}

// ─── Warm account card ────────────────────────────────────────────────────────

function WarmCard({ account, onClick }: { account: HomeAccount; onClick: () => void }) {
  const sources = new Map<string, number>();
  for (const e of account.evidence ?? []) sources.set(e.source, (sources.get(e.source) ?? 0) + 1);
  const kws = [...new Set((account.evidence ?? []).flatMap((e) => e.matchedKeywords ?? []).concat(account.matchedKeywords ?? []))].slice(0, 3);

  return (
    <button
      onClick={onClick}
      className="ws-row ds-press"
      style={{
        textAlign: "left", width: "100%", cursor: "pointer",
        borderRadius: "12px", border: "0.5px solid var(--border)", backgroundColor: "var(--surface-1)",
        padding: "14px 16px", display: "flex", alignItems: "center", gap: "14px",
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "15px", fontWeight: 600, letterSpacing: "-0.01em", color: "var(--ink)" }}>
            {account.name}
          </span>
          <Tag tone={account.tier === "warm" ? "accent" : "default"}>{account.tier === "warm" ? "warm" : "new"}</Tag>
          {account.status !== "new" && <Tag tone="muted">{account.status}</Tag>}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "5px", marginTop: "8px" }}>
          {[...sources.entries()].map(([src, n]) => (
            <Tag key={src} tone="source">{SOURCE_TAG[src] ?? "via HN hiring"}{n > 1 ? ` · ${n}` : ""}</Tag>
          ))}
          {kws.map((k) => <Tag key={k}>{k}</Tag>)}
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: "10px", flexShrink: 0 }}>
        <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "18px", fontWeight: 600, letterSpacing: "-0.03em", color: "var(--ink)", fontVariantNumeric: "tabular-nums" }}>
          {Math.round(account.score)}
        </span>
        <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "14px", color: "var(--ink-placeholder)" }}>›</span>
      </div>
    </button>
  );
}

// ─── GTM Health card (the scorecard, folded into Home) ────────────────────────

function GtmHealthCard({ scorecard }: { scorecard: HomeSummary["scorecard"] }) {
  if (!scorecard) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        <Kicker>GTM Health</Kicker>
        <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "22px 24px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "14px", flexWrap: "wrap" }}>
          <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-muted)", maxWidth: "340px", lineHeight: 1.5 }}>
            No scorecard yet. Run the full GTM report to see where your go-to-market is leaking.
          </p>
          <a href="/report/new" style={{ ...linkBtn, fontSize: "14px", textDecoration: "none" }}>Run your scorecard →</a>
        </div>
      </div>
    );
  }

  const href = scorecard.reportId ? `/report/${scorecard.reportId}` : "/report/new";
  const top = [...scorecard.subScores].sort((a, b) => b.score - a.score).slice(0, 5);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <Kicker>GTM Health</Kicker>
      <a href={href} className="ds-press" style={{ textDecoration: "none" }}>
        <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "20px 24px", display: "flex", flexDirection: "column", gap: "16px" }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: "20px", flexWrap: "wrap" }}>
            {/* Score */}
            <div style={{ display: "flex", flexDirection: "column", gap: "4px", flexShrink: 0 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: "6px" }}>
                <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "44px", fontWeight: 600, lineHeight: 1, letterSpacing: "-0.04em", color: scoreColor(scorecard.score), fontVariantNumeric: "tabular-nums" }}>
                  {scorecard.score}
                </span>
                <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "13px", color: "var(--ink-subtle)" }}>/ 100</span>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ display: "inline-flex", alignItems: "center", height: "20px", padding: "0 7px", borderRadius: "5px", backgroundColor: "var(--blue-muted)", border: "0.5px solid var(--blue-border)", fontFamily: "var(--font-geist-mono)", fontSize: "12px", fontWeight: 600, color: scoreColor(scorecard.score) }}>
                  {scorecard.grade}
                </span>
                <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "12px", color: "var(--ink-subtle)" }}>
                  {scorecard.repo}
                </span>
              </div>
            </div>
            {/* Diagnosis + biggest gap */}
            <div style={{ flex: 1, minWidth: "200px" }}>
              {scorecard.headline && (
                <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "14px", lineHeight: 1.5, color: "var(--ink-muted)" }}>
                  {scorecard.headline}
                </p>
              )}
              {scorecard.biggestGap && (
                <p style={{ margin: "8px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-subtle)" }}>
                  Biggest gap: <span style={{ color: "var(--warning)", fontWeight: 500 }}>{scorecard.biggestGap}</span>
                </p>
              )}
            </div>
          </div>

          {/* Sub-score strip */}
          {top.length > 0 && (
            <div style={{ display: "flex", gap: "18px", flexWrap: "wrap", paddingTop: "4px", borderTop: "0.5px solid var(--border)" }}>
              {top.map((s) => (
                <div key={s.label} style={{ display: "flex", flexDirection: "column", gap: "2px", paddingTop: "12px" }}>
                  <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "16px", fontWeight: 600, letterSpacing: "-0.03em", color: scoreColor(s.score), fontVariantNumeric: "tabular-nums" }}>
                    {s.score}
                  </span>
                  <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "11px", color: "var(--ink-subtle)" }}>{s.label}</span>
                </div>
              ))}
              <span style={{ marginLeft: "auto", alignSelf: "flex-end", fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--blue)", paddingTop: "12px" }}>
                View full scorecard →
              </span>
            </div>
          )}
        </div>
      </a>
    </div>
  );
}

function scoreColor(score: number): string {
  if (score >= 80) return "var(--success)";
  if (score >= 65) return "var(--blue)";
  if (score >= 50) return "var(--warning)";
  return "var(--danger)";
}

// ─── Shared focus-card pieces (kept local; mirror FocusView) ──────────────────

function EvidenceRow({ rec }: { rec: FocusRecommendation }) {
  const groups = new Map<string, number>();
  for (const e of rec.evidence ?? []) groups.set(e.source, (groups.get(e.source) ?? 0) + 1);
  const kw = rec.evidence?.flatMap((e) => e.matchedKeywords ?? []) ?? [];
  const kws = [...new Set(kw)].slice(0, 3);
  if (groups.size === 0 && kws.length === 0) return null;
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "5px" }}>
      {[...groups.entries()].map(([src, n]) => (
        <Tag key={src} tone="source">{SOURCE_TAG[src] ?? "via HN hiring"}{n > 1 ? ` · ${n}` : ""}</Tag>
      ))}
      {kws.map((k) => <Tag key={k}>{k}</Tag>)}
    </div>
  );
}

function LeverageChips({ rec }: { rec: FocusRecommendation }) {
  return (
    <div style={{ display: "inline-flex", gap: "5px" }}>
      <Tag tone={rec.kind === "reach-out" ? "accent" : "default"}>{rec.kind === "reach-out" ? "reach out" : "follow up"}</Tag>
      <Tag>impact {rec.impact}</Tag>
      <Tag>effort {rec.effort}</Tag>
    </div>
  );
}

function CopyTask({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(text); } catch { /* clipboard blocked */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }
  return (
    <button onClick={copy} className="ws-row" style={{
      height: "34px", padding: "0 14px", borderRadius: "8px", border: "none", flexShrink: 0,
      backgroundColor: copied ? "var(--success)" : "var(--blue)", color: "#fff",
      fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500, cursor: "pointer",
    }} title="Copy this as a task">
      {copied ? "Copied ✓" : "Copy as task"}
    </button>
  );
}

function Tag({ children, tone = "default" }: { children: React.ReactNode; tone?: "default" | "source" | "accent" | "muted" }) {
  const styles: Record<string, CSSProperties> = {
    default: { backgroundColor: "var(--surface-2)", border: "0.5px solid var(--border)", color: "var(--ink-subtle)" },
    source: { backgroundColor: "transparent", border: "0.5px solid var(--border-strong)", color: "var(--ink-muted)" },
    accent: { backgroundColor: "var(--blue-muted)", border: "0.5px solid var(--blue-border)", color: "var(--blue)" },
    muted: { backgroundColor: "var(--surface-3)", border: "0.5px solid var(--border)", color: "var(--ink-muted)" },
  };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", height: "20px", padding: "0 7px", borderRadius: "6px", fontFamily: "var(--font-geist-mono)", fontSize: "11px", ...styles[tone] }}>
      {children}
    </span>
  );
}

function Kicker({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ fontSize: "11px", color: "var(--ink-subtle)" }}>
      {children}
    </span>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <div style={{ maxWidth: "760px", margin: "0 auto", width: "100%" }}>{children}</div>;
}

function Pulse() {
  return (
    <span style={{ position: "relative", width: "22px", height: "22px", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <span style={{ position: "absolute", width: "9px", height: "9px", borderRadius: "50%", backgroundColor: "var(--blue)", animation: "ds-ping 1.5s ease-out infinite" }} />
      <span style={{ position: "relative", width: "8px", height: "8px", borderRadius: "50%", backgroundColor: "var(--blue)" }} />
    </span>
  );
}

// ─── Baseline composition (day-zero cockpit) ─────────────────────────────────
// Renders when: signed in, baseline present, scanCount === 0.
// Uses the same Shell/Kicker/CopyTask/Tag helpers as the regular cockpit so
// future visits after a scan feel like the same room with new things in it.

type BaselineProps = {
  baseline: NonNullable<import("@/lib/signal/home").HomeSummary["baseline"]>;
  lastDelta?: PersistedDelta;
};

function BaselineComposition({ baseline, lastDelta }: BaselineProps) {
  const { readResult, enrichment, setAt } = baseline;
  const { repo, diagnosis, stargazers, communityLinks } = readResult;
  const firstMove = lastDelta?.firstMove ?? readResult.firstMove;
  const [showAll, setShowAll] = useState(false);
  const shownCompanies = showAll ? stargazers.companies : stargazers.companies.slice(0, 6);

  const watchItems: { label: string; desc: string; href?: string }[] = [
    { label: repo.fullName, desc: "your repo" },
    ...communityLinks.map((l) => ({ label: l.label, desc: "your surface", href: l.url })),
    { label: "Hacker News, Reddit, dev.to, Lobsters", desc: "category communities" },
    ...(enrichment.competitors.length > 0
      ? [{ label: enrichment.competitors.join(", "), desc: "co-mention targets" }]
      : []),
  ];

  return (
    <Shell>
      <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

        {/* 1. DELTA SLOT */}
        {!lastDelta ? (
          // Day zero: no rescan has run yet
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <Kicker>Since</Kicker>
            <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "19px", fontWeight: 400, lineHeight: 1.4, letterSpacing: "-0.01em", color: "var(--ink)" }}>
              Baseline set · {fmtDate(setAt)}
            </p>
            <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "14px", lineHeight: 1.55, color: "var(--ink-muted)" }}>
              Everything from here gets measured against today. What changes shows up right here.
            </p>
          </div>
        ) : lastDelta.isQuiet ? (
          // Quiet rescan: real data, nothing changed
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <Kicker>Since last time · {fmtDate(lastDelta.snapshotAt)}</Kicker>
            <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "19px", fontWeight: 400, lineHeight: 1.4, letterSpacing: "-0.01em", color: "var(--ink-muted)" }}>
              Quiet week. No new signals on {repo.displayName} yet, still watching.
            </p>
          </div>
        ) : (
          // Real delta: show digest + diff chips
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <Kicker>Since last time · {fmtDate(lastDelta.snapshotAt)}</Kicker>
            {lastDelta.digestSentence && (
              <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "19px", fontWeight: 400, lineHeight: 1.4, letterSpacing: "-0.01em", color: "var(--ink)" }}>
                {lastDelta.digestSentence}
              </p>
            )}
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
              {lastDelta.starsDelta > 0 && (
                <Tag tone="accent">+{lastDelta.starsDelta} stars</Tag>
              )}
              {lastDelta.newCompanies.length > 0 && (
                <Tag tone="accent">+{lastDelta.newCompanies.length} compan{lastDelta.newCompanies.length === 1 ? "y" : "ies"}</Tag>
              )}
              {lastDelta.newMentions.length > 0 && (
                <Tag tone="accent">{lastDelta.newMentions.length} new mention{lastDelta.newMentions.length === 1 ? "" : "s"}</Tag>
              )}
              {lastDelta.resolvedAbsences.length > 0 && (
                <Tag tone="default">gap closed</Tag>
              )}
              {lastDelta.forksDelta > 0 && (
                <Tag>+{lastDelta.forksDelta} forks</Tag>
              )}
            </div>
          </div>
        )}

        {/* 2. YOUR MOVE THIS WEEK */}
        <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "22px 24px", display: "flex", flexDirection: "column", gap: "14px" }}>
          <Kicker>Your move this week</Kicker>
          <h2 style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "20px", fontWeight: 600, letterSpacing: "-0.02em", lineHeight: 1.25, color: "var(--ink)" }}>
            {firstMove}
          </h2>
          <CopyTask text={`${repo.displayName} — ${firstMove}`} />
        </div>

        {/* 3. WARM ACCOUNTS — starting set from stargazers */}
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div style={{ display: "flex", alignItems: "baseline", gap: "8px" }}>
            <Kicker>Warm accounts</Kicker>
            <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "12px", color: "var(--ink-subtle)" }}>starting set</span>
          </div>
          <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "20px 24px", display: "flex", flexDirection: "column", gap: "14px" }}>
            {stargazers.companies.length === 0 ? (
              <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-muted)" }}>
                None of the {stargazers.sampled} most recent stargazers list a company yet.
              </p>
            ) : (
              <>
                <p style={{ margin: 0, fontFamily: "var(--font-geist-mono)", fontSize: "12px", color: "var(--ink-subtle)" }}>
                  Your starting set — of {stargazers.sampled} recent stargazers, {stargazers.resolved} list a company.
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", alignItems: "center" }}>
                  {shownCompanies.map((c) => (
                    <span key={c.name} style={{
                      display: "inline-flex", alignItems: "center", gap: "6px", height: "28px",
                      padding: "0 10px", borderRadius: "8px",
                      backgroundColor: "var(--surface-2)", border: "0.5px solid var(--border)",
                    }}>
                      <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500, color: "var(--ink)" }}>
                        {c.name}
                      </span>
                      {c.count > 1 && (
                        <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)" }}>
                          {c.count}
                        </span>
                      )}
                    </span>
                  ))}
                  {!showAll && stargazers.companies.length > 6 && (
                    <button onClick={() => setShowAll(true)} style={linkBtn}>
                      +{stargazers.companies.length - 6} more
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* 4. WHAT WE'RE WATCHING — monitoring contract made visible */}
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <Kicker>What we&apos;re watching</Kicker>
          <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "0 24px", display: "flex", flexDirection: "column" }}>
            {watchItems.map((item, i) => (
              <div
                key={`${item.label}-${i}`}
                style={{
                  display: "flex", alignItems: "center", gap: "12px", padding: "12px 0",
                  borderTop: i === 0 ? "none" : "0.5px solid var(--border)",
                }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  {item.href ? (
                    <a href={item.href} target="_blank" rel="noopener noreferrer"
                       style={{ fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink)", textDecoration: "none" }}>
                      {item.label}
                    </a>
                  ) : (
                    <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink)" }}>
                      {item.label}
                    </span>
                  )}
                </div>
                <Tag tone="muted">{item.desc}</Tag>
              </div>
            ))}
          </div>
        </div>

        {/* 5. WHERE YOU STAND — headline + link to the full saved read */}
        <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "22px 24px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "14px", flexWrap: "wrap" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <Kicker>Where you stand</Kicker>
            <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "19px", fontWeight: 400, lineHeight: 1.4, letterSpacing: "-0.01em", color: "var(--ink)" }}>
              {diagnosis.headline}
            </p>
          </div>
          <a href="/signal/read" style={{ ...linkBtn, fontSize: "14px", textDecoration: "none", whiteSpace: "nowrap", flexShrink: 0 }}>
            View your full read →
          </a>
        </div>

      </div>
    </Shell>
  );
}

function fmtDate(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

const ghostNav: CSSProperties = {
  height: "34px", padding: "0 14px", borderRadius: "8px", border: "0.5px solid var(--border-strong)",
  backgroundColor: "transparent", color: "var(--ink-muted)", fontFamily: "var(--font-geist-sans)",
  fontSize: "13px", fontWeight: 500, cursor: "pointer",
};

const linkBtn: CSSProperties = {
  background: "none", border: "none", padding: 0, cursor: "pointer",
  fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500, color: "var(--blue)",
};
