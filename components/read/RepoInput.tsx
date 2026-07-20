"use client";

// Screen 1 — the repo input. One field, not a form (spec §7 Stage 0). Drop a
// repo, see the read. Autofocus, Enter submits; a GitHub-mark prefix and an
// inline arrow are the only chrome. Token-driven, so it reads correctly in the
// light product scope and the dark marketing scope alike.

import type { CSSProperties } from "react";

export function RepoInput({
  value,
  onChange,
  onSubmit,
  error,
  busy,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  error: string | null;
  busy: boolean;        // validating the repo exists, pre-scan
}) {
  return (
    <div style={{ maxWidth: "576px", margin: "0 auto", width: "100%", display: "flex", flexDirection: "column", gap: "22px" }}>
      <div style={{ textAlign: "center", display: "flex", flexDirection: "column", gap: "10px" }}>
        <h1 style={{
          margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "30px", fontWeight: 600,
          letterSpacing: "-0.03em", lineHeight: 1.1, color: "var(--ink)", textWrap: "balance",
        }}>
          Drop your repo. See what you&apos;re missing.
        </h1>
        <p style={{
          margin: "0 auto", maxWidth: "30rem", fontFamily: "var(--font-geist-sans)", fontSize: "16px",
          lineHeight: 1.5, letterSpacing: "-0.01em", color: "var(--ink-muted)", textWrap: "pretty",
        }}>
          We read your GitHub, figure out who&apos;s behind your stars, and surface what&apos;s being said
          about you across dev communities.
        </p>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
        <div
          style={{
            display: "flex", alignItems: "center", gap: "10px", height: "54px",
            padding: "0 8px 0 14px", borderRadius: "10px",
            border: `1px solid ${error ? "var(--danger)" : "var(--border-strong)"}`,
            backgroundColor: "var(--surface-1)", boxShadow: "var(--shadow-card)",
            transition: "border-color 120ms ease-out",
          }}
          onFocusCapture={(e) => { if (!error) (e.currentTarget as HTMLDivElement).style.borderColor = "var(--blue)"; }}
          onBlurCapture={(e) => { if (!error) (e.currentTarget as HTMLDivElement).style.borderColor = "var(--border-strong)"; }}
        >
          <GitHubMark />
          <input
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onSubmit(); } }}
            placeholder="github.com/your-org/your-repo"
            autoFocus
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            aria-label="GitHub repository"
            disabled={busy}
            style={{
              flex: 1, minWidth: 0, background: "transparent", border: "none", outline: "none",
              fontFamily: "var(--font-geist-mono)", fontSize: "15px", color: "var(--ink)",
              opacity: busy ? 0.6 : 1,
            }}
          />
          <button
            onClick={onSubmit}
            disabled={busy || !value.trim()}
            aria-label="Read this repo"
            className="ds-press"
            style={{
              flexShrink: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "6px",
              height: "38px", padding: "0 14px", borderRadius: "8px", border: "none",
              backgroundColor: value.trim() && !busy ? "var(--blue)" : "var(--surface-4)",
              color: value.trim() && !busy ? "#fff" : "var(--ink-subtle)",
              fontFamily: "var(--font-geist-sans)", fontSize: "14px", fontWeight: 500,
              cursor: value.trim() && !busy ? "pointer" : "default",
            }}
          >
            {busy ? <Pulse /> : <>Read<span aria-hidden> →</span></>}
          </button>
        </div>

        {error ? (
          <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--danger)" }}>
            {error}
          </p>
        ) : (
          <p style={{ margin: 0, fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)" }}>
            Public repositories only. Takes about 20 seconds.
          </p>
        )}
      </div>
    </div>
  );
}

// ─── Atoms ─────────────────────────────────────────────────────────────────────

function GitHubMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 16 16" fill="var(--ink-subtle)" aria-hidden style={{ flexShrink: 0 }}>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

function Pulse() {
  return (
    <span style={pulseWrap}>
      <span style={{ ...pulseRing, backgroundColor: "#fff" }} />
      <span style={{ ...pulseDot, backgroundColor: "#fff" }} />
    </span>
  );
}

const pulseWrap: CSSProperties = { position: "relative", width: "16px", height: "16px", display: "flex", alignItems: "center", justifyContent: "center" };
const pulseRing: CSSProperties = { position: "absolute", width: "7px", height: "7px", borderRadius: "50%", animation: "ds-ping 1.5s ease-out infinite" };
const pulseDot: CSSProperties = { position: "relative", width: "6px", height: "6px", borderRadius: "50%" };
