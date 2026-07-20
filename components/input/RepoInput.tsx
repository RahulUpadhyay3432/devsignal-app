"use client";

import {
  useReducer,
  useRef,
  useEffect,
  useCallback,
  type FormEvent,
} from "react";
import type { AutoDetectResult, DeveloperPersona, AdvancedInput } from "@/lib/types";
import { KeywordTags } from "./KeywordTags";
import { PersonaSelect } from "./PersonaSelect";
import { AdvancedExpand } from "./AdvancedExpand";

// ─── State machine ─────────────────────────────────────────────────────────

type Phase = "idle" | "detecting" | "detected" | "generating" | "error";

interface FormValues {
  description: string;
  persona: DeveloperPersona;
  keywords: string[];
  packageName: string;
  advanced: AdvancedInput;
}

interface State {
  phase: Phase;
  url: string;
  error?: string;
  result?: AutoDetectResult;
  form?: FormValues;
}

type Action =
  | { type: "SET_URL"; url: string }
  | { type: "START_DETECT" }
  | { type: "DETECT_SUCCESS"; result: AutoDetectResult }
  | { type: "DETECT_ERROR"; error: string }
  | { type: "UPDATE_DESCRIPTION"; value: string }
  | { type: "UPDATE_PERSONA"; value: DeveloperPersona }
  | { type: "UPDATE_KEYWORDS"; value: string[] }
  | { type: "UPDATE_PACKAGE"; value: string }
  | { type: "UPDATE_ADVANCED"; patch: Partial<AdvancedInput> }
  | { type: "START_GENERATE" }
  | { type: "GENERATE_ERROR"; error: string }
  | { type: "RESET" };

function formFromResult(r: AutoDetectResult): FormValues {
  return {
    description: r.description,
    persona: r.suggestedPersona,
    keywords: r.keywords,
    packageName: r.packageName ?? "",
    advanced: {
      keywords: r.keywords,
      packageName: r.packageName ?? undefined,
      competitorRepoUrls: [],
      websiteUrl: r.homepageUrl ?? undefined,
      twitterHandle: r.twitterHandle ?? undefined,
      discordInvite: r.discordInvite ?? undefined,
    },
  };
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "SET_URL":
      return { ...state, url: action.url };
    case "START_DETECT":
      return { ...state, phase: "detecting", error: undefined };
    case "DETECT_SUCCESS":
      return {
        ...state,
        phase: "detected",
        result: action.result,
        form: formFromResult(action.result),
      };
    case "DETECT_ERROR":
      return { ...state, phase: "error", error: action.error };
    case "UPDATE_DESCRIPTION":
      return state.form
        ? { ...state, form: { ...state.form, description: action.value } }
        : state;
    case "UPDATE_PERSONA":
      return state.form
        ? { ...state, form: { ...state.form, persona: action.value } }
        : state;
    case "UPDATE_KEYWORDS":
      return state.form
        ? { ...state, form: { ...state.form, keywords: action.value } }
        : state;
    case "UPDATE_PACKAGE":
      return state.form
        ? { ...state, form: { ...state.form, packageName: action.value } }
        : state;
    case "UPDATE_ADVANCED":
      return state.form
        ? {
            ...state,
            form: {
              ...state.form,
              advanced: { ...state.form.advanced, ...action.patch },
            },
          }
        : state;
    case "START_GENERATE":
      return { ...state, phase: "generating" };
    case "GENERATE_ERROR":
      return { ...state, phase: "detected", error: action.error };
    case "RESET":
      return { phase: "idle", url: "" };
    default:
      return state;
  }
}

// ─── Component ─────────────────────────────────────────────────────────────

export function RepoInput() {
  const [state, dispatch] = useReducer(reducer, { phase: "idle", url: "" });
  const inputRef = useRef<HTMLInputElement>(null);

  // Focus input on idle
  useEffect(() => {
    if (state.phase === "idle") {
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [state.phase]);

  // Listen for example-repo-btn clicks from landing page
  useEffect(() => {
    function handleExampleClick(e: MouseEvent) {
      const btn = (e.target as HTMLElement).closest(".example-repo-btn") as HTMLElement | null;
      if (!btn) return;
      const url = btn.dataset.exampleUrl;
      if (url) {
        dispatch({ type: "SET_URL", url });
        dispatch({ type: "RESET" });
        // Slight delay to let reset render, then set URL and scan
        setTimeout(() => {
          dispatch({ type: "SET_URL", url });
          runScan(url);
        }, 10);
      }
    }
    document.addEventListener("click", handleExampleClick);
    return () => document.removeEventListener("click", handleExampleClick);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runScan = useCallback(async (rawUrl: string) => {
    const url = rawUrl.trim();
    if (!url) return;

    dispatch({ type: "START_DETECT" });

    try {
      const res = await fetch("/api/auto-detect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoUrl: url }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error ?? "Failed to scan repository.");
      }

      dispatch({ type: "DETECT_SUCCESS", result: data as AutoDetectResult });
    } catch (err) {
      dispatch({
        type: "DETECT_ERROR",
        error: err instanceof Error ? err.message : "Something went wrong.",
      });
    }
  }, []);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    runScan(state.url);
  }

  async function handleGenerateReport() {
    if (!state.result || !state.form) return;
    dispatch({ type: "START_GENERATE" });

    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          parsed: {
            owner: state.result.orgName,
            repo: state.result.repoName,
            fullName: `${state.result.orgName}/${state.result.repoName}`,
          },
          userInput: {
            repoUrl: state.url,
            description: state.form.description,
            persona: state.form.persona,
            advanced: state.form.advanced,
          },
          autoDetect: state.result,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        // /api/analyze is 501 until Phase 2 is built
        dispatch({
          type: "GENERATE_ERROR",
          error: data.message ?? "Report generation coming soon!",
        });
        return;
      }

      // Redirect to report page
      if (data.id) window.location.href = `/report/${data.id}`;
    } catch (err) {
      dispatch({
        type: "GENERATE_ERROR",
        error: err instanceof Error ? err.message : "Something went wrong.",
      });
    }
  }

  const detecting = state.phase === "detecting";
  const detected = state.phase === "detected" || state.phase === "generating";
  const generating = state.phase === "generating";

  // ── Shared border/focus styles ──────────────────────────────────────────
  const inputBoxBase: React.CSSProperties = {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    height: "52px",
    padding: "0 12px 0 16px",
    borderRadius: "8px",
    border: "1px solid",
    borderColor: state.phase === "error" ? "var(--danger)" : "var(--border)",
    backgroundColor: "var(--surface-2)",
    transition: "border-color 100ms ease-out",
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      {/* ── URL input row ─────────────────────────────────────────────── */}
      <form onSubmit={handleSubmit}>
        <div
          style={inputBoxBase}
          onMouseEnter={(e) => {
            if (state.phase !== "error" && !detecting) {
              (e.currentTarget as HTMLDivElement).style.borderColor = "var(--border-strong)";
            }
          }}
          onMouseLeave={(e) => {
            if (state.phase !== "error" && !detecting) {
              (e.currentTarget as HTMLDivElement).style.borderColor = "var(--border)";
            }
          }}
          onFocusCapture={(e) => {
            if (state.phase !== "error") {
              (e.currentTarget as HTMLDivElement).style.borderColor = "var(--blue)";
            }
          }}
          onBlurCapture={(e) => {
            if (state.phase !== "error") {
              (e.currentTarget as HTMLDivElement).style.borderColor = "var(--border)";
            }
          }}
        >
          {/* URL text input */}
          <input
            ref={inputRef}
            type="text"
            value={state.url}
            onChange={(e) => dispatch({ type: "SET_URL", url: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); runScan(state.url); }
            }}
            placeholder="github.com/apache/kafka"
            disabled={detecting || generating}
            aria-label="GitHub repository URL"
            style={{
              flex: 1,
              background: "transparent",
              border: "none",
              outline: "none",
              fontSize: "15px",
              fontFamily: "var(--font-geist-mono)",
              color: "var(--ink)",
              opacity: detecting ? 0.6 : 1,
            }}
          />

          {/* Right side: spinner while detecting, button otherwise */}
          {detecting ? (
            <ScanningIndicator />
          ) : (
            <button
              type="submit"
              disabled={!state.url.trim() || generating}
              style={{
                flexShrink: 0,
                height: "32px",
                padding: "0 14px",
                borderRadius: "6px",
                border: "none",
                backgroundColor: state.url.trim() ? "var(--blue)" : "var(--surface-4)",
                color: state.url.trim() ? "#fff" : "var(--ink-subtle)",
                fontSize: "13px",
                fontWeight: 500,
                fontFamily: "var(--font-geist-sans)",
                cursor: state.url.trim() ? "pointer" : "not-allowed",
                transition: "background-color 100ms ease-out",
                letterSpacing: "-0.01em",
              }}
              onMouseEnter={(e) => {
                if (state.url.trim()) (e.currentTarget as HTMLButtonElement).style.backgroundColor = "var(--blue-hover)";
              }}
              onMouseLeave={(e) => {
                if (state.url.trim()) (e.currentTarget as HTMLButtonElement).style.backgroundColor = "var(--blue)";
              }}
            >
              Scan →
            </button>
          )}
        </div>
      </form>

      {/* ── Error message ────────────────────────────────────────────── */}
      {state.phase === "error" && state.error && (
        <div
          style={{
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "8px",
            padding: "10px 12px",
            borderRadius: "6px",
            border: "1px solid rgba(239,68,68,0.25)",
            backgroundColor: "rgba(239,68,68,0.06)",
          }}
        >
          <span style={{ fontSize: "13px", color: "var(--danger)", lineHeight: 1.5 }}>
            {state.error}
          </span>
          <button
            onClick={() => dispatch({ type: "RESET" })}
            style={{
              flexShrink: 0,
              fontSize: "12px",
              color: "var(--ink-subtle)",
              background: "none",
              border: "none",
              cursor: "pointer",
              textDecoration: "underline",
              textUnderlineOffset: "2px",
              padding: 0,
            }}
          >
            Try again
          </button>
        </div>
      )}

      {/* ── "No key needed" hint (idle only) ─────────────────────────── */}
      {state.phase === "idle" && (
        <p
          style={{
            textAlign: "center",
            fontSize: "12px",
            fontFamily: "var(--font-geist-mono)",
            color: "var(--ink-subtle)",
          }}
        >
          No API keys required for basic scan
        </p>
      )}

      {/* ── Detected form ─────────────────────────────────────────────── */}
      {detected && state.result && state.form && (
        <DetectedForm
          result={state.result}
          form={state.form}
          generating={generating}
          error={state.error}
          dispatch={dispatch}
          onGenerate={handleGenerateReport}
        />
      )}
    </div>
  );
}

// ─── Detected form ──────────────────────────────────────────────────────────

function DetectedForm({
  result,
  form,
  generating,
  error,
  dispatch,
  onGenerate,
}: {
  result: AutoDetectResult;
  form: FormValues;
  generating: boolean;
  error?: string;
  dispatch: React.Dispatch<Action>;
  onGenerate: () => void;
}) {
  // Stagger delay drives the card-enter animation from DESIGN.md
  const cardStyle: React.CSSProperties = {
    borderRadius: "8px",
    border: "1px solid var(--border)",
    backgroundColor: "var(--surface-1)",
    overflow: "hidden",
    animation: "card-enter 200ms ease-out forwards",
  };

  return (
    <div style={cardStyle}>
      {/* Repo header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "12px 16px",
          borderBottom: "1px solid var(--border-subtle)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <span
            style={{
              fontSize: "14px",
              fontWeight: 600,
              color: "var(--ink)",
              letterSpacing: "-0.02em",
              fontFamily: "var(--font-geist-mono)",
            }}
          >
            {result.orgName}/{result.repoName}
          </span>

          {result.primaryLanguage !== "Unknown" && (
            <Chip>{result.primaryLanguage}</Chip>
          )}
          {result.ecosystem !== "unknown" && result.ecosystem !== result.primaryLanguage.toLowerCase() && (
            <Chip>{result.ecosystem}</Chip>
          )}
          {result.license && (
            <Chip muted>{result.license}</Chip>
          )}
        </div>

        <button
          onClick={() => dispatch({ type: "RESET" })}
          style={{
            fontSize: "12px",
            color: "var(--ink-subtle)",
            background: "none",
            border: "none",
            cursor: "pointer",
            flexShrink: 0,
            marginLeft: "12px",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.color = "var(--ink)")}
          onMouseLeave={(e) => (e.currentTarget.style.color = "var(--ink-subtle)")}
        >
          Change repo
        </button>
      </div>

      {/* Form fields */}
      <div style={{ padding: "20px 16px", display: "flex", flexDirection: "column", gap: "20px" }}>
        {/* Description */}
        <FormField label="What does it do?">
          <textarea
            value={form.description}
            onChange={(e) => dispatch({ type: "UPDATE_DESCRIPTION", value: e.target.value })}
            rows={2}
            placeholder="One-line description for context..."
            style={{
              width: "100%",
              padding: "8px 12px",
              borderRadius: "6px",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface-2)",
              color: "var(--ink)",
              fontSize: "14px",
              fontFamily: "var(--font-geist-sans)",
              resize: "none",
              outline: "none",
              lineHeight: 1.5,
              transition: "border-color 150ms ease-out",
            }}
            onFocus={(e) => (e.currentTarget.style.borderColor = "var(--blue)")}
            onBlur={(e) => (e.currentTarget.style.borderColor = "var(--border)")}
          />
        </FormField>

        {/* Persona */}
        <FormField label="Who uses it?">
          <PersonaSelect
            value={form.persona}
            onChange={(value) => dispatch({ type: "UPDATE_PERSONA", value })}
          />
        </FormField>

        {/* Keywords */}
        <FormField label="Target keywords">
          <KeywordTags
            keywords={form.keywords}
            onChange={(value) => dispatch({ type: "UPDATE_KEYWORDS", value })}
          />
        </FormField>

        {/* Package detected */}
        {result.packageName && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              fontSize: "13px",
              color: "var(--ink-subtle)",
            }}
          >
            <span>Package detected:</span>
            <code
              style={{
                fontFamily: "var(--font-geist-mono)",
                fontSize: "12px",
                color: "var(--ink)",
                backgroundColor: "var(--surface-2)",
                border: "1px solid var(--border)",
                borderRadius: "4px",
                padding: "1px 6px",
              }}
            >
              {result.packageName}
            </code>
            <span style={{ fontSize: "12px" }}>({result.ecosystem})</span>
          </div>
        )}

        {/* Community links found */}
        {(result.discordInvite || result.twitterHandle) && (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "8px",
              fontSize: "12px",
              fontFamily: "var(--font-geist-mono)",
            }}
          >
            {result.discordInvite && (
              <span
                style={{
                  padding: "2px 8px",
                  borderRadius: "4px",
                  backgroundColor: "var(--surface-3)",
                  border: "1px solid var(--border)",
                  color: "var(--ink-subtle)",
                }}
              >
                Discord found
              </span>
            )}
            {result.twitterHandle && (
              <span
                style={{
                  padding: "2px 8px",
                  borderRadius: "4px",
                  backgroundColor: "var(--surface-3)",
                  border: "1px solid var(--border)",
                  color: "var(--ink-subtle)",
                }}
              >
                {result.twitterHandle}
              </span>
            )}
          </div>
        )}

        {/* Advanced expand */}
        <AdvancedExpand
          autoDetect={result}
          value={form.advanced}
          onChange={(patch) => dispatch({ type: "UPDATE_ADVANCED", patch })}
        />
      </div>

      {/* Footer / CTA */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "12px 16px",
          borderTop: "1px solid var(--border-subtle)",
          backgroundColor: "var(--surface-2)",
          gap: "12px",
        }}
      >
        {/* Signals summary */}
        <p
          style={{
            fontSize: "12px",
            fontFamily: "var(--font-geist-mono)",
            color: "var(--ink-subtle)",
          }}
        >
          {[
            `${form.keywords.length} keywords`,
            result.packageName ? `${result.ecosystem} package` : null,
            result.hasDiscussions ? "Discussions" : null,
            result.topics.length ? `${result.topics.length} topics` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>

        {/* Generate button */}
        <button
          onClick={onGenerate}
          disabled={generating}
          style={{
            height: "36px",
            padding: "0 20px",
            borderRadius: "6px",
            border: "none",
            backgroundColor: "var(--blue)",
            color: "#fff",
            fontSize: "14px",
            fontWeight: 500,
            fontFamily: "var(--font-geist-sans)",
            cursor: generating ? "not-allowed" : "pointer",
            opacity: generating ? 0.7 : 1,
            letterSpacing: "-0.01em",
            display: "flex",
            alignItems: "center",
            gap: "8px",
            flexShrink: 0,
            transition: "background-color 100ms ease-out",
          }}
          onMouseEnter={(e) => {
            if (!generating) (e.currentTarget as HTMLButtonElement).style.backgroundColor = "var(--blue-hover)";
          }}
          onMouseLeave={(e) => {
            if (!generating) (e.currentTarget as HTMLButtonElement).style.backgroundColor = "var(--blue)";
          }}
        >
          {generating ? (
            <>
              <MiniSpinner /> Generating…
            </>
          ) : (
            "Generate Report →"
          )}
        </button>
      </div>

      {/* Inline error (generate failed) */}
      {error && (
        <div
          style={{
            padding: "10px 16px",
            borderTop: "1px solid rgba(239,68,68,0.2)",
            backgroundColor: "rgba(239,68,68,0.05)",
            fontSize: "12px",
            color: "var(--danger)",
            fontFamily: "var(--font-geist-mono)",
          }}
        >
          {error}
        </div>
      )}
    </div>
  );
}

// ─── Sub-components ─────────────────────────────────────────────────────────

function FormField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <label
        style={{
          fontSize: "11px",
          fontWeight: 500,
          color: "var(--ink-subtle)",
          fontFamily: "var(--font-geist-sans)",
        }}
      >
        {label}
      </label>
      {children}
    </div>
  );
}

function Chip({
  children,
  muted = false,
}: {
  children: React.ReactNode;
  muted?: boolean;
}) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        height: "20px",
        padding: "0 7px",
        borderRadius: "4px",
        backgroundColor: "var(--surface-4)",
        border: "1px solid var(--border)",
        fontSize: "11px",
        fontFamily: "var(--font-geist-mono)",
        color: muted ? "var(--ink-subtle)" : "var(--ink-muted)",
      }}
    >
      {children}
    </span>
  );
}

function ScanningIndicator() {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "8px",
        fontSize: "12px",
        fontFamily: "var(--font-geist-mono)",
        color: "var(--ink-subtle)",
        flexShrink: 0,
      }}
    >
      <MiniSpinner />
      Scanning…
    </div>
  );
}

function MiniSpinner() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      style={{ animation: "spin-slow 700ms linear infinite", flexShrink: 0 }}
    >
      <circle cx="7" cy="7" r="5.5" stroke="var(--border-strong)" strokeWidth="1.5" />
      <path
        d="M7 1.5 A5.5 5.5 0 0 1 12.5 7"
        stroke="var(--blue)"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

