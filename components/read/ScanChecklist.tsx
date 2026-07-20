"use client";

// Screen 2 — the scan, made the show (spec §7 Stage 0). A live checklist whose
// lines map to REAL pipeline stages and tick on actual completion: pending dot →
// spinner → emerald check, dropping a faint right-aligned result fragment. Empty
// results still check off (muted), so the scan never hangs on thin data.
// Presentational — the orchestrator owns the stage state and the SSE stream.

import type { CSSProperties } from "react";
import type { ReadStage } from "@/lib/read/types";

export type StageStatus = "pending" | "active" | "complete";

export interface ScanLine {
  id: ReadStage;
  label: string;
  status: StageStatus;
  fragment?: string;   // faint result dropped on completion ("9 companies", "no recent mentions")
}

export function ScanChecklist({ repo, lines }: { repo: string; lines: ScanLine[] }) {
  const total = lines.length;
  const done = lines.filter((l) => l.status === "complete").length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const allDone = done === total && total > 0;

  return (
    <div className="ds-soft-card" style={{ borderRadius: "12px", overflow: "hidden", maxWidth: "560px", margin: "0 auto", width: "100%" }}>
      {/* Header */}
      <div style={{ padding: "20px 24px 16px", borderBottom: "0.5px solid var(--border-subtle)" }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "12px" }}>
          <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "18px", fontWeight: 700, letterSpacing: "-0.02em", color: "var(--ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 }}>
            Reading {repo}
          </p>
          <p style={{ margin: 0, flexShrink: 0, fontFamily: "var(--font-geist-mono)", fontSize: "11.5px", color: "var(--ink-subtle)", fontVariantNumeric: "tabular-nums" }}>
            {allDone ? "opening…" : `${done} of ${total} checks complete`}
          </p>
        </div>
        <p style={{ margin: "6px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-muted)" }}>
          {allDone ? "Opening your read..." : "Real work, happening on your behalf. This takes a few seconds."}
        </p>

        <div style={{ marginTop: "16px", height: "3px", borderRadius: "2px", backgroundColor: "var(--surface-3)", overflow: "hidden" }}>
          <div style={{
            height: "100%", borderRadius: "2px", width: `${pct}%`,
            background: "var(--blue)",
            transition: "width 250ms cubic-bezier(0.16,1,0.3,1)",
          }} />
        </div>
      </div>

      {/* Checklist */}
      <div style={{ padding: "10px 24px 20px", display: "flex", flexDirection: "column" }}>
        {lines.map((l, i) => <Line key={l.id} line={l} last={i === lines.length - 1} />)}
      </div>
    </div>
  );
}

function Line({ line, last }: { line: ScanLine; last: boolean }) {
  const { status, label, fragment } = line;
  const labelColor = status === "pending" ? "var(--ink-subtle)" : "var(--ink)";

  return (
    <div style={{
      display: "flex", alignItems: "center", gap: "12px", minHeight: "48px",
      borderBottom: last ? "none" : "0.5px solid var(--border-subtle)",
    }}>
      <StageIcon status={status} />
      <span style={{
        flex: 1, minWidth: 0, fontFamily: "var(--font-geist-sans)", fontSize: "14px",
        letterSpacing: "-0.01em", color: labelColor, transition: "color 200ms ease-out",
        overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
      }}>
        {label}
      </span>
      {status === "complete" && fragment && (
        <span style={{
          flexShrink: 0, fontFamily: "var(--font-geist-mono)", fontSize: "12px",
          color: "var(--ink-subtle)", fontVariantNumeric: "tabular-nums",
          animation: "ds-row-in 260ms cubic-bezier(0.16,1,0.3,1) both", textAlign: "right",
        }}>
          {fragment}
        </span>
      )}
    </div>
  );
}

// ─── Icons (pure CSS) ──────────────────────────────────────────────────────────

function StageIcon({ status }: { status: StageStatus }) {
  // Phosphor icons, single teal accent (Claude Design v0.2 "Reading…" screen).
  if (status === "pending") {
    return (
      <span style={iconBox}>
        <i className="ph ph-circle" style={{ fontSize: "16px", color: "var(--ink-placeholder)" }} aria-hidden="true" />
      </span>
    );
  }
  if (status === "active") {
    return (
      <span style={iconBox}>
        <i className="ph ph-spinner-gap" style={{ fontSize: "16px", color: "var(--blue)", animation: "spin-slow 700ms linear infinite" }} aria-hidden="true" />
      </span>
    );
  }
  // complete — a bare teal check, ease-out (no bounce)
  return (
    <span style={iconBox}>
      <i className="ph ph-check" style={{ fontSize: "16px", color: "var(--blue)", animation: "ds-check-in 200ms cubic-bezier(0.16,1,0.3,1) both" }} aria-hidden="true" />
    </span>
  );
}

const iconBox: CSSProperties = { width: "22px", height: "22px", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 };
