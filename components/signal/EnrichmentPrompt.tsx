"use client";

// Enrichment context drawer — shown after Signals results, always skippable.
// Captures: GTM process / lead sources, positioning + voice, optional pasted text.
// Persists to the account so Focus rationales can be written in the user's voice.
// Rule: never a gate. If skipped, everything works as today.

import { useState, useEffect } from "react";

interface EnrichmentContext {
  gtmProcess: string;
  positioning: string;
  pastedContext: string;
  updatedAt: string;
}

interface Props {
  accessToken: string;
}

export function EnrichmentPrompt({ accessToken }: Props) {
  const [open, setOpen] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const [gtmProcess, setGtmProcess] = useState("");
  const [positioning, setPositioning] = useState("");
  const [pastedContext, setPastedContext] = useState("");

  const [phase, setPhase] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [existing, setExisting] = useState<EnrichmentContext | null>(null);

  const authHeaders = () => ({
    "Content-Type": "application/json",
    Authorization: `Bearer ${accessToken}`,
  });

  // Load any previously saved enrichment so the form pre-fills.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/signal/enrichment", { headers: authHeaders() });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (data.enrichment && !cancelled) {
          const e = data.enrichment as EnrichmentContext;
          setExisting(e);
          setGtmProcess(e.gtmProcess);
          setPositioning(e.positioning);
          setPastedContext(e.pastedContext);
        }
      } catch { /* silently skip — enrichment is optional */ }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const canSave = (gtmProcess.trim() || positioning.trim() || pastedContext.trim()).length > 0;

  async function save() {
    if (!canSave) return;
    setPhase("saving");
    setErrorMsg(null);
    try {
      const res = await fetch("/api/signal/enrichment", {
        method: "PATCH",
        headers: authHeaders(),
        body: JSON.stringify({ gtmProcess, positioning, pastedContext }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Save failed.");
      setExisting(data.enrichment as EnrichmentContext);
      setPhase("saved");
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Save failed.");
      setPhase("error");
    }
  }

  if (dismissed) return null;

  const hasExisting = !!existing;

  // ── Collapsed teaser ─────────────────────────────────────────────────────────
  if (!open) {
    return (
      <div
        style={{
          borderRadius: "12px",
          border: "0.5px solid var(--border)",
          backgroundColor: "var(--surface-1)",
          padding: "14px 18px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <span
            style={{
              width: "6px",
              height: "6px",
              borderRadius: "50%",
              backgroundColor: hasExisting ? "var(--blue)" : "var(--ink-placeholder)",
              flexShrink: 0,
            }}
          />
          <div>
            <span
              style={{
                fontFamily: "var(--font-geist-sans)",
                fontSize: "13px",
                fontWeight: 500,
                color: "var(--ink)",
              }}
            >
              {hasExisting ? "Your context is saved" : "Add your context to sharpen results"}
            </span>
            <span
              style={{
                fontFamily: "var(--font-geist-sans)",
                fontSize: "12px",
                color: "var(--ink-placeholder)",
                marginLeft: "8px",
              }}
            >
              {hasExisting ? "Click to update" : "Optional · helps personalize Focus rationales"}
            </span>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <button
            onClick={() => setOpen(true)}
            style={{
              height: "28px",
              padding: "0 12px",
              borderRadius: "7px",
              border: "0.5px solid var(--border-strong)",
              backgroundColor: "transparent",
              color: "var(--ink-muted)",
              fontFamily: "var(--font-geist-sans)",
              fontSize: "12px",
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            {hasExisting ? "Edit" : "Add context"}
          </button>
          {!hasExisting && (
            <button
              onClick={() => setDismissed(true)}
              aria-label="Dismiss"
              style={{
                width: "24px",
                height: "24px",
                borderRadius: "6px",
                border: "none",
                backgroundColor: "transparent",
                color: "var(--ink-placeholder)",
                fontFamily: "var(--font-geist-mono)",
                fontSize: "14px",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                lineHeight: 1,
              }}
            >
              ×
            </button>
          )}
        </div>
      </div>
    );
  }

  // ── Expanded form ────────────────────────────────────────────────────────────
  return (
    <div
      className="ds-soft-card"
      style={{
        borderRadius: "12px",
        padding: "22px 24px",
        display: "flex",
        flexDirection: "column",
        gap: "18px",
      }}
    >
      {/* Header */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px" }}>
        <div>
          <p
            style={{
              margin: 0,
              fontSize: "10px",
              color: "var(--ink-subtle)",
            }}
          >
            Your context
          </p>
          <p
            style={{
              margin: "5px 0 0",
              fontFamily: "var(--font-geist-sans)",
              fontSize: "15px",
              fontWeight: 600,
              letterSpacing: "-0.01em",
              color: "var(--ink)",
            }}
          >
            Add your context to sharpen results
          </p>
          <p
            style={{
              margin: "4px 0 0",
              fontFamily: "var(--font-geist-sans)",
              fontSize: "12px",
              color: "var(--ink-placeholder)",
            }}
          >
            This stays private to your account. Skip any field you don&apos;t want to fill in.
          </p>
        </div>
        <button
          onClick={() => setOpen(false)}
          aria-label="Collapse"
          style={{
            width: "26px",
            height: "26px",
            borderRadius: "7px",
            border: "none",
            backgroundColor: "transparent",
            color: "var(--ink-subtle)",
            fontFamily: "var(--font-geist-mono)",
            fontSize: "16px",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          ×
        </button>
      </div>

      {/* GTM process */}
      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        <label
          style={{
            fontFamily: "var(--font-geist-sans)",
            fontSize: "12px",
            fontWeight: 500,
            color: "var(--ink-muted)",
          }}
        >
          Current GTM motion / main lead sources
        </label>
        <textarea
          value={gtmProcess}
          onChange={(e) => setGtmProcess(e.target.value)}
          placeholder="e.g. We currently get leads mainly from inbound (HN posts, blog), plus outbound cold email to GitHub contributors. No SDR yet."
          rows={3}
          style={textareaStyle}
        />
      </div>

      {/* Positioning */}
      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        <label
          style={{
            fontFamily: "var(--font-geist-sans)",
            fontSize: "12px",
            fontWeight: 500,
            color: "var(--ink-muted)",
          }}
        >
          How you describe the product (positioning + voice)
        </label>
        <textarea
          value={positioning}
          onChange={(e) => setPositioning(e.target.value)}
          placeholder="e.g. DevSignal is a GTM scorecard for DevTool companies — we surface the accounts worth your time based on real hiring and repo signals, not form fills."
          rows={3}
          style={textareaStyle}
        />
      </div>

      {/* Pasted context */}
      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        <label
          style={{
            fontFamily: "var(--font-geist-sans)",
            fontSize: "12px",
            fontWeight: 500,
            color: "var(--ink-muted)",
          }}
        >
          Paste any extra context{" "}
          <span style={{ fontWeight: 400, color: "var(--ink-placeholder)" }}>
            (optional — a pitch deck slide, a recent post, a strategy doc as plain text)
          </span>
        </label>
        <textarea
          value={pastedContext}
          onChange={(e) => setPastedContext(e.target.value)}
          placeholder="Paste text here…"
          rows={4}
          style={textareaStyle}
        />
      </div>

      {/* Actions */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
        <span
          style={{
            fontFamily: "var(--font-geist-sans)",
            fontSize: "11px",
            color: "var(--ink-placeholder)",
          }}
        >
          This stays private to your account.
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <button onClick={() => setOpen(false)} style={cancelBtn}>
            Cancel
          </button>
          <button
            onClick={() => void save()}
            disabled={!canSave || phase === "saving"}
            style={{
              height: "34px",
              padding: "0 18px",
              borderRadius: "8px",
              border: "none",
              backgroundColor: canSave && phase !== "saving" ? "var(--blue)" : "var(--surface-3)",
              color: canSave && phase !== "saving" ? "#fff" : "var(--ink-placeholder)",
              fontFamily: "var(--font-geist-sans)",
              fontSize: "13px",
              fontWeight: 500,
              cursor: canSave && phase !== "saving" ? "pointer" : "default",
              transition: "background-color 150ms",
            }}
          >
            {phase === "saving" ? "Saving…" : phase === "saved" ? "Saved" : "Save context"}
          </button>
        </div>
      </div>

      {phase === "saved" && (
        <div
          style={{
            padding: "8px 12px",
            borderRadius: "8px",
            backgroundColor: "var(--blue-muted)",
            border: "0.5px solid var(--blue-border)",
            fontFamily: "var(--font-geist-sans)",
            fontSize: "12px",
            color: "var(--blue)",
          }}
        >
          Saved. Focus rationales will now reflect your voice and motion.
        </div>
      )}

      {phase === "error" && errorMsg && (
        <div
          style={{
            padding: "8px 12px",
            borderRadius: "8px",
            backgroundColor: "var(--danger-muted)",
            border: "1px solid rgba(220,38,38,0.18)",
            fontFamily: "var(--font-geist-sans)",
            fontSize: "12px",
            color: "var(--danger)",
          }}
        >
          {errorMsg}
        </div>
      )}
    </div>
  );
}

const textareaStyle: React.CSSProperties = {
  width: "100%",
  padding: "10px 12px",
  borderRadius: "8px",
  border: "1px solid var(--border-strong)",
  backgroundColor: "var(--surface-1)",
  fontFamily: "var(--font-geist-sans)",
  fontSize: "13px",
  color: "var(--ink)",
  lineHeight: 1.55,
  resize: "vertical" as const,
  outline: "none",
  boxSizing: "border-box" as const,
  transition: "border-color 150ms",
};

const cancelBtn: React.CSSProperties = {
  height: "34px",
  padding: "0 14px",
  borderRadius: "8px",
  border: "0.5px solid var(--border-strong)",
  backgroundColor: "transparent",
  color: "var(--ink-muted)",
  fontFamily: "var(--font-geist-sans)",
  fontSize: "13px",
  fontWeight: 500,
  cursor: "pointer",
};
