"use client";

// /companion — "look up a company" tool (secondary to the cockpit Companion funnel).
// Manual mode: tool + target company + a one-line signal -> strategy card.
// Auto mode: tool + target company -> the system detects one real signal, then the card.
// Thin by design: form -> POST -> card.

import { useState } from "react";
import Link from "next/link";
import type { CompanionResult } from "@/lib/companion/types";
import { StrategyCard, SectionLabel } from "@/components/companion/StrategyCard";

const MONO = "var(--font-geist-mono)";

type Mode = "manual" | "auto";

interface DetectedSignal {
  signal: string;
  sourceUrl: string;
  signalType: string;
  date: string;
}
type AutoResponse = CompanionResult & { detectedSignal: DetectedSignal | null };

export default function CompanionPage() {
  const [mode, setMode] = useState<Mode>("manual");
  const [userTool, setUserTool] = useState("");
  const [company, setCompany] = useState("");
  const [signal, setSignal] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<CompanionResult | null>(null);
  const [detected, setDetected] = useState<DetectedSignal | null>(null);
  const [error, setError] = useState("");

  const canSubmit =
    mode === "manual"
      ? userTool.trim().length > 0 && company.trim().length > 0 && signal.trim().length > 0 && !loading
      : userTool.trim().length > 0 && company.trim().length > 0 && !loading;

  async function generate() {
    if (!canSubmit) return;
    setLoading(true);
    setError("");
    setResult(null);
    setDetected(null);
    try {
      if (mode === "manual") {
        const res = await fetch("/api/companion", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userTool: userTool.trim(), company: company.trim(), signal: signal.trim() }),
        });
        setResult((await res.json()) as CompanionResult);
      } else {
        const res = await fetch("/api/companion/auto", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userTool: userTool.trim(), company: company.trim() }),
        });
        const data = (await res.json()) as AutoResponse;
        setResult(data);
        setDetected(data.detectedSignal);
      }
    } catch {
      setError("Request failed. Is the dev server running?");
    } finally {
      setLoading(false);
    }
  }

  function switchMode(next: Mode) {
    if (next === mode) return;
    setMode(next);
    setResult(null);
    setDetected(null);
    setError("");
  }

  return (
    <div
      className="theme-light"
      style={{ minHeight: "100vh", display: "flex", flexDirection: "column", backgroundColor: "var(--canvas)" }}
    >
      {/* Nav */}
      <nav
        style={{
          height: "48px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 24px",
          borderBottom: "1px solid var(--border-subtle)",
          backgroundColor: "rgba(255, 255, 255, 0.8)",
          backdropFilter: "blur(12px)",
          WebkitBackdropFilter: "blur(12px)",
          position: "sticky",
          top: 0,
          zIndex: 10,
          flexShrink: 0,
        }}
      >
        <Link
          href="/"
          style={{
            fontFamily: MONO,
            fontSize: "13px",
            fontWeight: 500,
            color: "var(--ink-muted)",
            textDecoration: "none",
            display: "flex",
            alignItems: "center",
            gap: "6px",
          }}
        >
          <span style={{ color: "var(--ink-subtle)", fontSize: "11px" }}>←</span>
          DevSignal
        </Link>
        <span style={{ fontFamily: MONO, fontSize: "11px", color: "var(--ink-subtle)" }}>look up a company</span>
      </nav>

      <main style={{ flex: 1, padding: "48px 24px 96px", display: "flex", justifyContent: "center" }}>
        <div style={{ width: "100%", maxWidth: "640px" }}>
          {/* Heading */}
          <h1 style={{ fontSize: "22px", fontWeight: 600, color: "var(--ink)", margin: "0 0 6px" }}>
            Look up a specific company
          </h1>
          <p style={{ fontSize: "14px", color: "var(--ink-muted)", margin: "0 0 20px", lineHeight: 1.5 }}>
            {mode === "manual"
              ? "Your tool, a target company, a one-line signal. Get one move grounded in a real DevTool precedent."
              : "Your tool and a target company. We find one real signal about them, then give you the move."}
          </p>

          {/* Mode toggle */}
          <div style={{ display: "inline-flex", gap: "2px", padding: "2px", marginBottom: "24px", border: "1px solid var(--border-subtle)", borderRadius: "var(--radius-md)", backgroundColor: "var(--surface-2)" }}>
            {(["manual", "auto"] as Mode[]).map((m) => (
              <button
                key={m}
                onClick={() => switchMode(m)}
                style={{
                  fontFamily: MONO,
                  fontSize: "12px",
                  fontWeight: 500,
                  padding: "5px 14px",
                  border: "none",
                  borderRadius: "var(--radius-sm)",
                  cursor: "pointer",
                  color: mode === m ? "var(--ink)" : "var(--ink-subtle)",
                  backgroundColor: mode === m ? "var(--surface-1)" : "transparent",
                  textTransform: "capitalize",
                }}
              >
                {m}
              </button>
            ))}
          </div>

          {/* Form */}
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <Field label="Your tool">
              <input
                value={userTool}
                onChange={(e) => setUserTool(e.target.value)}
                placeholder="open-source CDC tool that replicates Postgres to Iceberg, no migration"
                style={inputStyle}
              />
            </Field>
            <Field label="Target company">
              <input
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder={mode === "manual" ? "Carma" : "Supabase"}
                style={inputStyle}
                onKeyDown={(e) => {
                  if (mode === "auto" && e.key === "Enter") generate();
                }}
              />
            </Field>
            {mode === "manual" && (
              <Field label="Signal">
                <textarea
                  value={signal}
                  onChange={(e) => setSignal(e.target.value)}
                  placeholder="hiring a Founding Head of Eng, runs AI agents in prod, pushing to Series A"
                  rows={2}
                  style={{ ...inputStyle, resize: "vertical", lineHeight: 1.5 }}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") generate();
                  }}
                />
              </Field>
            )}
            <button
              onClick={generate}
              disabled={!canSubmit}
              style={{
                marginTop: "4px",
                alignSelf: "flex-start",
                fontFamily: MONO,
                fontSize: "13px",
                fontWeight: 500,
                color: canSubmit ? "#fff" : "var(--ink-subtle)",
                backgroundColor: canSubmit ? "var(--primary)" : "var(--surface-3)",
                border: "none",
                borderRadius: "var(--radius-md)",
                padding: "9px 16px",
                cursor: canSubmit ? "pointer" : "default",
                transition: "background-color 120ms ease",
              }}
            >
              {loading
                ? mode === "manual"
                  ? "Reading the corpus…"
                  : "Finding a signal…"
                : mode === "manual"
                  ? "Generate card"
                  : "Detect signal & generate"}
            </button>
          </div>

          {error && (
            <p style={{ marginTop: "20px", fontSize: "13px", color: "#B42318" }}>{error}</p>
          )}

          {/* Result */}
          {result && (
            <div style={{ marginTop: "32px" }}>
              {detected && <DetectedBanner detected={detected} />}
              {result.matched && result.card ? (
                <StrategyCard result={result} />
              ) : (
                <div
                  style={{
                    border: "1px solid var(--border-subtle)",
                    borderRadius: "var(--radius-xl)",
                    backgroundColor: "var(--surface-1)",
                    padding: "20px",
                  }}
                >
                  <SectionLabel>No precedent fits</SectionLabel>
                  <p style={{ fontSize: "14px", color: "var(--ink)", margin: "8px 0 0", lineHeight: 1.55 }}>
                    {result.note || "No precedent in the corpus genuinely fits this signal."}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

function DetectedBanner({ detected }: { detected: DetectedSignal }) {
  const tag = [detected.signalType, detected.date ? detected.date : "date unknown"].filter(Boolean).join(" · ");
  return (
    <div
      style={{
        border: "1px solid var(--border-subtle)",
        borderRadius: "var(--radius-xl)",
        backgroundColor: "var(--surface-2)",
        padding: "14px 16px",
        marginBottom: "16px",
        display: "flex",
        flexDirection: "column",
        gap: "6px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
        <SectionLabel>Detected signal · {tag}</SectionLabel>
        {detected.sourceUrl && (
          <a
            href={detected.sourceUrl}
            target="_blank"
            rel="noreferrer"
            style={{ fontFamily: MONO, fontSize: "11px", color: "var(--primary)", textDecoration: "none", whiteSpace: "nowrap" }}
          >
            source ↗
          </a>
        )}
      </div>
      <p style={{ fontSize: "14px", color: "var(--ink)", margin: 0, lineHeight: 1.5 }}>{detected.signal}</p>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <SectionLabel>{label}</SectionLabel>
      {children}
    </label>
  );
}

const inputStyle: React.CSSProperties = {
  width: "100%",
  fontFamily: "inherit",
  fontSize: "14px",
  color: "var(--ink)",
  backgroundColor: "var(--surface-1)",
  border: "1px solid var(--border-subtle)",
  borderRadius: "var(--radius-md)",
  padding: "10px 12px",
  outline: "none",
};
