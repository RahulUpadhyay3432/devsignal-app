"use client";

// Live analysis canvas — the 30 seconds of work, made visible.
// Renders a vertical timeline of every data worker and analysis pass as it
// happens: active rows pulse, completed rows snap to a ✓ and a one-line finding.
// Driven entirely by the SSE stream parsed in AnalyzeForm; this component is
// presentational. Light / Attio register (inherits .theme-light from the page).

export interface CanvasRow {
  kind: "worker" | "pass";
  id: string;
  status: "active" | "complete";
  message: string;
  finding?: string;
}

// Short labels for the worker rows' left column (the source being read).
const WORKER_LABEL: Record<string, string> = {
  github:        "GitHub",
  crossrepo:     "Cross-repo",
  hackernews:    "Hacker News",
  stackoverflow: "Stack Overflow",
  devto:         "Dev.to",
  npm:           "npm",
  pypi:          "PyPI",
  serp:          "Search",
  youtube:       "YouTube",
  blogs:         "Blogs",
  website:       "Website",
};

const INDIGO = "#6366F1"; // distinguishes the analysis passes from data workers

export function LiveAnalysisCanvas({
  toolName,
  rows,
  error,
  onRetry,
}: {
  toolName: string;
  rows: CanvasRow[];
  error?: string | null;
  onRetry?: () => void;
}) {
  const total = rows.length;
  const done = rows.filter((r) => r.status === "complete").length;
  const pct = total ? Math.round((done / total) * 100) : 0;

  const workers = rows.filter((r) => r.kind === "worker");
  const passes = rows.filter((r) => r.kind === "pass");

  return (
    <div className="ds-soft-card" style={{ borderRadius: "12px", overflow: "hidden" }}>
      {/* Header */}
      <div style={{ padding: "20px 24px 16px", borderBottom: "1px solid var(--border-subtle)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "11px" }}>
          <BrandPulse />
          <div style={{ minWidth: 0 }}>
            <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "15px", fontWeight: 600, letterSpacing: "-0.02em", color: "var(--ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              Analyzing {toolName}
            </p>
            <p style={{ margin: "1px 0 0", fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)" }}>
              {error ? "Scan interrupted" : done >= total && total > 0 ? "Opening your scorecard…" : `${done} of ${total} checks complete`}
            </p>
          </div>
        </div>

        {/* Thin overall progress */}
        <div style={{ marginTop: "14px", height: "3px", borderRadius: "2px", backgroundColor: "var(--surface-3)", overflow: "hidden" }}>
          <div style={{
            height: "100%", borderRadius: "2px",
            background: "linear-gradient(90deg, var(--blue), #6366F1)",
            width: `${pct}%`,
            transition: "width 500ms cubic-bezier(0.16,1,0.3,1)",
          }} />
        </div>
      </div>

      {/* Timeline */}
      <div style={{ padding: "16px 24px 22px", display: "flex", flexDirection: "column", gap: "20px" }}>

        {workers.length > 0 && (
          <Group label="Reading your signals">
            {workers.map((r) => <Row key={r.id} row={r} />)}
          </Group>
        )}

        {passes.length > 0 && (
          <Group label="Making sense of it">
            {passes.map((r) => <Row key={r.id} row={r} />)}
          </Group>
        )}

        {error && (
          <div style={{ padding: "12px 14px", borderRadius: "8px", backgroundColor: "var(--danger-muted)", border: "1px solid rgba(220,38,38,0.20)" }}>
            <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--danger)" }}>{error}</p>
            {onRetry && (
              <button
                onClick={onRetry}
                style={{ marginTop: "8px", background: "none", border: "none", cursor: "pointer", fontSize: "12px", color: "var(--ink-subtle)", textDecoration: "underline", textUnderlineOffset: "2px", padding: 0, fontFamily: "var(--font-geist-sans)" }}
              >
                Back to form
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Group ───────────────────────────────────────────────────────────────────

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p style={{ margin: "0 0 4px", fontSize: "10px", fontWeight: 500, color: "var(--ink-subtle)" }}>
        {label}
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
        {children}
      </div>
    </div>
  );
}

// ─── Row ─────────────────────────────────────────────────────────────────────

function Row({ row }: { row: CanvasRow }) {
  const { kind, status } = row;
  const isWorker = kind === "worker";
  const text = isWorker
    ? (status === "complete" ? (row.finding ?? row.message) : row.message)
    : row.message;

  const textColor = status === "complete"
    ? (isWorker ? "var(--ink)" : "var(--ink-muted)")
    : "var(--ink)";

  return (
    <div style={{
      display: "flex",
      alignItems: "center",
      gap: "12px",
      height: "56px",
      animation: "ds-row-in 260ms cubic-bezier(0.16,1,0.3,1) both",
    }}>
      <RowIcon kind={kind} status={status} />

      <div style={{ minWidth: 0, flex: 1, display: "flex", alignItems: "baseline", gap: "10px" }}>
        {isWorker && (
          <span style={{
            flexShrink: 0, width: "104px",
            fontFamily: "var(--font-geist-mono)", fontSize: "12px",
            color: "var(--ink-subtle)", letterSpacing: "-0.01em",
            overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
          }}>
            {WORKER_LABEL[row.id] ?? row.id}
          </span>
        )}
        <span style={{
          minWidth: 0, flex: 1,
          fontFamily: "var(--font-geist-sans)", fontSize: "14px",
          fontWeight: !isWorker ? 500 : 400,
          letterSpacing: "-0.01em",
          color: textColor,
          overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
          transition: "color 200ms ease-out",
        }}>
          {text}
        </span>
      </div>
    </div>
  );
}

// ─── Row icon (pure CSS) ──────────────────────────────────────────────────────

function RowIcon({ kind, status }: { kind: "worker" | "pass"; status: "active" | "complete" }) {
  const isWorker = kind === "worker";
  const activeColor = isWorker ? "var(--blue)" : INDIGO;
  const completeColor = isWorker ? "var(--success)" : INDIGO;
  const completeTint = isWorker ? "rgba(22,163,74,0.12)" : "rgba(99,102,241,0.14)";

  if (status === "active") {
    // Solid dot + an expanding ring that fades out — a calm radar ping.
    return (
      <span style={{ position: "relative", width: "24px", height: "24px", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        <span style={{ position: "absolute", width: "10px", height: "10px", borderRadius: "50%", backgroundColor: activeColor, animation: "ds-ping 1.4s ease-out infinite" }} />
        <span style={{ position: "relative", width: "8px", height: "8px", borderRadius: "50%", backgroundColor: activeColor }} />
      </span>
    );
  }

  // Complete — ✓ inside a soft tinted circle, scaling in.
  return (
    <span style={{
      width: "24px", height: "24px", borderRadius: "50%",
      backgroundColor: completeTint,
      display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
      animation: "ds-check-in 200ms cubic-bezier(0.34,1.56,0.64,1) both",
    }}>
      <svg width="13" height="13" viewBox="0 0 13 13" fill="none" aria-hidden="true">
        <path d="M3 6.8 5.4 9.2 10 3.8" stroke={completeColor} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

// ─── Brand pulse (header) ─────────────────────────────────────────────────────

function BrandPulse() {
  return (
    <span style={{ position: "relative", width: "26px", height: "26px", borderRadius: "8px", backgroundColor: "var(--blue-muted)", border: "1px solid var(--blue-border)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <span style={{ position: "absolute", width: "8px", height: "8px", borderRadius: "50%", backgroundColor: "var(--blue)", animation: "ds-ping 1.6s ease-out infinite" }} />
      <span style={{ position: "relative", width: "7px", height: "7px", borderRadius: "50%", backgroundColor: "var(--blue)" }} />
    </span>
  );
}
