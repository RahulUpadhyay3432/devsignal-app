"use client";

// Focus tab — "What's the one move this week?"
// Answer-first: the single highest-leverage move on top, a short ranked list
// below, each grounded in a real account's evidence with Copy as task. Reads
// from the same memory the Signals scan populates. Light / Attio register.

import { useEffect, useState, type CSSProperties } from "react";
import type { FocusResult, FocusRecommendation } from "@/lib/signal/types";

const SOURCE_TAG: Record<string, string> = {
  "github-stars": "via repo stars",
  "github-forks": "via repo forks",
  "hn-hiring": "via HN hiring",
};

export function FocusView({ accessToken }: { accessToken: string }) {
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [result, setResult] = useState<FocusResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setPhase("loading");
    setError(null);
    try {
      const res = await fetch("/api/signal/focus", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not generate focus.");
      setResult(data as FocusResult);
      setPhase("ready");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not generate focus.");
      setPhase("error");
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  // ── Loading ─────────────────────────────────────────────────────────────────
  if (phase === "loading") {
    return (
      <Shell>
        <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "28px 24px", display: "flex", alignItems: "center", gap: "12px" }}>
          <Pulse />
          <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-muted)" }}>
            Working out your highest-leverage move…
          </span>
        </div>
      </Shell>
    );
  }

  if (phase === "error") {
    return (
      <Shell>
        <div style={{ padding: "12px 16px", borderRadius: "8px", backgroundColor: "var(--danger-muted)", border: "1px solid rgba(220,38,38,0.18)", fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--danger)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px" }}>
          <span>{error}</span>
          <button onClick={load} style={ghostBtn}>Retry</button>
        </div>
      </Shell>
    );
  }

  const r = result!;

  // ── Baseline state — the move is the baseline firstMove (same as Home) ────────
  if (!r.enough && r.baselineMove) {
    const b = r.baselineMove;
    return (
      <Shell>
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "22px 24px", display: "flex", flexDirection: "column", gap: "14px" }}>
            <Kicker>The move this week</Kicker>
            <div>
              <h2 style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "20px", fontWeight: 600, letterSpacing: "-0.02em", lineHeight: 1.25, color: "var(--ink)" }}>
                {b.firstMove}
              </h2>
              <p style={{ margin: "8px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "14px", lineHeight: 1.5, color: "var(--ink-muted)" }}>
                From your read of {b.repo}. Once you run a scan, this becomes account-level moves.
              </p>
            </div>
            <div>
              <CopyTask text={`${b.repo} — ${b.firstMove}`} primary />
            </div>
          </div>

          {b.companies.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div style={{ padding: "0 2px" }}><Kicker>Also worth doing</Kicker></div>
              <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "18px 20px", display: "flex", flexDirection: "column", gap: "12px" }}>
                <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "14px", lineHeight: 1.5, color: "var(--ink)" }}>
                  Work your warm starting set — of {b.sampled} recent stargazers, {b.resolved} list a company.
                </p>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                  {b.companies.map((c) => (
                    <Tag key={c.name} tone="source">{c.name}{c.count > 1 ? ` · ${c.count}` : ""}</Tag>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </Shell>
    );
  }

  // ── Thin-data — never invent ──────────────────────────────────────────────────
  if (!r.enough) {
    return (
      <Shell>
        <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "32px 28px", textAlign: "center", display: "flex", flexDirection: "column", gap: "10px", alignItems: "center" }}>
          <Kicker>The move this week</Kicker>
          <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "16px", lineHeight: 1.5, color: "var(--ink)", maxWidth: "440px" }}>
            {r.thinReason}
          </p>
          {r.nextStep && (
            <p style={{ margin: "2px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-muted)" }}>
              {r.nextStep}
            </p>
          )}
        </div>
      </Shell>
    );
  }

  const [top, ...rest] = r.recommendations;

  return (
    <Shell>
      <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
        {/* The single move */}
        <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "22px 24px", display: "flex", flexDirection: "column", gap: "14px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <Kicker>The move this week</Kicker>
            <LeverageChips rec={top} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "20px", fontWeight: 600, letterSpacing: "-0.02em", lineHeight: 1.25, color: "var(--ink)" }}>
              {top.action}
            </h2>
            <p style={{ margin: "8px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "16px", lineHeight: 1.5, letterSpacing: "-0.01em", color: "var(--ink-muted)" }}>
              {top.rationale}
            </p>
          </div>
          <EvidenceRow rec={top} />
          <div>
            <CopyTask text={top.task} primary />
          </div>
        </div>

        {/* Also worth doing */}
        {rest.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ padding: "0 2px" }}><Kicker>Also worth doing</Kicker></div>
            {rest.map((rec) => (
              <div key={rec.accountId} className="ds-soft-card" style={{ borderRadius: "12px", padding: "16px 18px", display: "flex", alignItems: "flex-start", gap: "16px" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "15px", fontWeight: 600, letterSpacing: "-0.01em", color: "var(--ink)" }}>{rec.action}</span>
                    <LeverageChips rec={rec} />
                  </div>
                  <p style={{ margin: "4px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "13px", lineHeight: 1.5, color: "var(--ink-muted)" }}>{rec.rationale}</p>
                  <EvidenceRow rec={rec} />
                </div>
                <CopyTask text={rec.task} />
              </div>
            ))}
          </div>
        )}

        {r.note && (
          <p style={{ margin: "0 2px", fontFamily: "var(--font-geist-sans)", fontSize: "12px", color: "var(--ink-subtle)" }}>
            {r.note}
          </p>
        )}
      </div>
    </Shell>
  );
}

// ─── Pieces ────────────────────────────────────────────────────────────────────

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

function CopyTask({ text, primary }: { text: string; primary?: boolean }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(text); } catch { /* clipboard blocked */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }
  const base: CSSProperties = {
    height: "34px", padding: "0 14px", borderRadius: "8px", whiteSpace: "nowrap", flexShrink: 0,
    fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500, cursor: "pointer",
    transition: "background-color 150ms ease-out, color 150ms ease-out, border-color 150ms ease-out",
  };
  const style: CSSProperties = primary
    ? { ...base, border: "none", backgroundColor: copied ? "var(--success)" : "var(--blue)", color: "#fff" }
    : { ...base, border: "1px solid var(--border-strong)", backgroundColor: "transparent", color: copied ? "var(--success)" : "var(--ink-muted)" };
  return (
    <button onClick={copy} className="ws-row" style={style} title="Copy this as a task">
      {copied ? "Copied ✓" : "Copy as task"}
    </button>
  );
}

function Tag({ children, tone = "default" }: { children: React.ReactNode; tone?: "default" | "source" | "accent" }) {
  const styles: Record<string, CSSProperties> = {
    default: { backgroundColor: "var(--surface-2)", border: "0.5px solid var(--border)", color: "var(--ink-subtle)" },
    source: { backgroundColor: "transparent", border: "0.5px solid var(--border-strong)", color: "var(--ink-muted)" },
    accent: { backgroundColor: "var(--blue-muted)", border: "0.5px solid var(--blue-border)", color: "var(--blue)" },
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

const ghostBtn: CSSProperties = {
  height: "28px", padding: "0 10px", borderRadius: "8px", border: "1px solid rgba(220,38,38,0.3)",
  backgroundColor: "transparent", color: "var(--danger)", fontFamily: "var(--font-geist-sans)", fontSize: "12px", fontWeight: 500, cursor: "pointer",
};
