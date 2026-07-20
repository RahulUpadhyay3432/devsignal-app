"use client";

// Ask tab — "Ask anything about an account, competitor, or our GTM"
// The magical front door to the intelligence layer.
// Grounded in real pipeline data + web search. Answer-first, cited.
// Empty state: 3 suggested questions (click-to-submit). Never fabricates.

import { useState, useRef, type CSSProperties, type KeyboardEvent } from "react";

interface AskSource {
  title: string;
  url: string;
  snippet: string;
}

interface AskResult {
  answer: string;
  sources: AskSource[];
  internalUsed: boolean;
  searchedWeb: boolean;
  generatedAt: string;
}

const SUGGESTIONS = [
  "Who are my warmest accounts right now and why?",
  "What are developers saying about this problem space on Hacker News?",
  "What’s one GTM move comparable DevTool companies used to break out?",
];

// ─── Atoms ─────────────────────────────────────────────────────────────────────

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

function Kicker({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ fontSize: "11px" as const, color: "var(--ink-subtle)" }}>
      {children}
    </span>
  );
}

function SourceTag({ children, tone = "default" }: { children: React.ReactNode; tone?: "default" | "pipeline" | "web" }) {
  const s: Record<string, CSSProperties> = {
    default:  { backgroundColor: "var(--surface-2)", border: "0.5px solid var(--border)", color: "var(--ink-subtle)" },
    pipeline: { backgroundColor: "var(--blue-muted)", border: "0.5px solid var(--blue-border)", color: "var(--blue)" },
    web:      { backgroundColor: "var(--surface-2)", border: "0.5px solid var(--border-strong)", color: "var(--ink-muted)" },
  };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", height: "18px", padding: "0 6px", borderRadius: "5px", fontFamily: "var(--font-geist-mono)", fontSize: "10px", ...s[tone] }}>
      {children}
    </span>
  );
}

// ─── Main component ────────────────────────────────────────────────────────────

export function AskView({ accessToken }: { accessToken: string }) {
  const [question, setQuestion] = useState("");
  const [phase, setPhase] = useState<"idle" | "loading" | "error" | "results">("idle");
  const [result, setResult] = useState<AskResult | null>(null);
  const [lastQuestion, setLastQuestion] = useState("");
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  async function submit(q?: string) {
    const text = (q !== undefined ? q : question).trim();
    if (!text) return;
    setLastQuestion(text);
    if (q !== undefined) setQuestion(q);
    setPhase("loading");
    setError(null);
    try {
      const res = await fetch("/api/signal/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ question: text }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Ask failed.");
      setResult(data as AskResult);
      setPhase("results");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ask failed.");
      setPhase("error");
    }
  }

  function handleKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  }

  function reset() {
    setPhase("idle");
    setResult(null);
    setQuestion("");
    setTimeout(() => textareaRef.current?.focus(), 50);
  }

  // ── Loading ─────────────────────────────────────────────────────────────────
  if (phase === "loading") {
    return (
      <Shell>
        <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "28px 24px", display: "flex", alignItems: "center", gap: "14px" }}>
          <Pulse />
          <div>
            <div style={{ fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-muted)", fontWeight: 500 }}>Thinking…</div>
            <div style={{ fontFamily: "var(--font-geist-sans)", fontSize: "12px", color: "var(--ink-placeholder)", marginTop: "2px" }}>Searching your pipeline and the web</div>
          </div>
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
    return (
      <Shell>
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>

          {/* The question — dark bubble, right-aligned (design chat) */}
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <div style={{ maxWidth: "72%", backgroundColor: "var(--ink)", color: "var(--surface-1)", borderRadius: "14px 14px 4px 14px", padding: "11px 15px", fontFamily: "var(--font-geist-sans)", fontSize: "14px", lineHeight: 1.5 }}>
              {lastQuestion}
            </div>
          </div>

          {/* Answer — sparkle avatar + answer card */}
          <div style={{ display: "flex", gap: "13px" }}>
            <div style={{ width: "30px", height: "30px", borderRadius: "9px", backgroundColor: "var(--blue-muted)", border: "1px solid var(--blue-border)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <i className="ph-fill ph-sparkle" style={{ fontSize: "14px", color: "var(--blue)" }} aria-hidden="true" />
            </div>
            <div className="ds-soft-card" style={{ flex: 1, minWidth: 0, borderRadius: "14px", padding: "20px 22px", display: "flex", flexDirection: "column", gap: "14px" }}>
              <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "15px", lineHeight: 1.7, color: "var(--ink)", whiteSpace: "pre-wrap" }}>
                {result.answer}
              </p>

              {/* Data source chips */}
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                {result.internalUsed && <SourceTag tone="pipeline">your pipeline</SourceTag>}
                {result.searchedWeb && <SourceTag tone="web">web search</SourceTag>}
                {!result.internalUsed && !result.searchedWeb && <SourceTag>no external sources</SourceTag>}
              </div>
            </div>
          </div>

          {/* Sources */}
          {result.sources.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <Kicker>Sources</Kicker>
              <div style={{ display: "flex", flexDirection: "column", gap: "4px", marginTop: "4px" }}>
                {result.sources.slice(0, 6).map((s, i) => {
                  let domain = "";
                  try { domain = new URL(s.url).hostname.replace(/^www\./, ""); } catch { /* malformed url */ }
                  return (
                    <a
                      key={i}
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ds-press"
                      style={{
                        display: "flex", alignItems: "flex-start", gap: "10px",
                        padding: "9px 12px", borderRadius: "8px",
                        border: "0.5px solid var(--border)", backgroundColor: "var(--surface-1)",
                        textDecoration: "none", cursor: "pointer",
                      }}
                    >
                      <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "10px", color: "var(--ink-placeholder)", flexShrink: 0, paddingTop: "2px", minWidth: "14px" }}>
                        {i + 1}
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500, color: "var(--blue)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {s.title}
                        </div>
                        <div style={{ fontFamily: "var(--font-geist-mono)", fontSize: "10px", color: "var(--ink-placeholder)", marginTop: "2px" }}>
                          {domain}
                        </div>
                      </div>
                    </a>
                  );
                })}
              </div>
            </div>
          )}

          {/* Ask another */}
          <div style={{ display: "flex", justifyContent: "flex-start" }}>
            <button onClick={reset} style={askAgainBtn}>Ask another question</button>
          </div>
        </div>
      </Shell>
    );
  }

  // ── Idle — question input + suggested questions ──────────────────────────────
  const canSubmit = question.trim().length > 0;
  return (
    <Shell>
      <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>

        {/* Input card */}
        <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "20px 22px", display: "flex", flexDirection: "column", gap: "12px" }}>
          <Kicker>Ask</Kicker>
          <textarea
            ref={textareaRef}
            autoFocus
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={handleKey}
            placeholder="Ask anything: who to talk to, what a competitor is doing, what move to make next…"
            rows={3}
            style={{
              width: "100%", padding: "12px 14px", borderRadius: "8px",
              border: "1px solid var(--border-strong)", backgroundColor: "var(--surface-1)",
              fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink)",
              lineHeight: 1.55, resize: "none", outline: "none", boxSizing: "border-box",
              transition: "border-color 150ms",
            }}
          />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
            <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "12px", color: "var(--ink-placeholder)" }}>
              Enter to ask · Shift+Enter for a new line
            </span>
            <button
              onClick={() => void submit()}
              disabled={!canSubmit}
              style={{
                height: "36px", padding: "0 20px", borderRadius: "8px", border: "none", flexShrink: 0,
                backgroundColor: canSubmit ? "var(--blue)" : "var(--surface-3)",
                color: canSubmit ? "#fff" : "var(--ink-placeholder)",
                fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500,
                cursor: canSubmit ? "pointer" : "default",
                transition: "background-color 150ms",
              }}
            >
              Ask
            </button>
          </div>
        </div>

        {/* Suggested questions */}
        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          <Kicker>Try asking</Kicker>
          <div style={{ display: "flex", flexDirection: "column", gap: "4px", marginTop: "4px" }}>
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                onClick={() => void submit(s)}
                className="ws-row"
                style={{
                  display: "flex", alignItems: "center", gap: "10px",
                  padding: "10px 14px", borderRadius: "8px",
                  border: "0.5px solid var(--border)", backgroundColor: "var(--surface-1)",
                  cursor: "pointer", textAlign: "left",
                }}
              >
                <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "13px", color: "var(--ink-placeholder)", flexShrink: 0, lineHeight: 1 }}>›</span>
                <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.4 }}>{s}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </Shell>
  );
}

const ghostErrBtn: CSSProperties = {
  height: "28px", padding: "0 10px", borderRadius: "8px", border: "1px solid rgba(220,38,38,0.3)",
  backgroundColor: "transparent", color: "var(--danger)", fontFamily: "var(--font-geist-sans)", fontSize: "12px", fontWeight: 500, cursor: "pointer",
};

const askAgainBtn: CSSProperties = {
  height: "32px", padding: "0 14px", borderRadius: "8px", border: "1px solid var(--border-strong)",
  backgroundColor: "transparent", color: "var(--ink-muted)", fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500, cursor: "pointer",
};
