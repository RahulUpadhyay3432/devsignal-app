"use client";

import {
  useReducer,
  useRef,
  useState,
  useEffect,
  useCallback,
  type FormEvent,
  type ChangeEvent,
} from "react";
import type { AutoDetectResult, DeveloperPersona, ApiKeys } from "@/lib/types";
import { KeywordTags } from "./KeywordTags";
import { PersonaSelect } from "./PersonaSelect";
import { ApiKeyModal } from "./ApiKeyModal";
import { LiveAnalysisCanvas, type CanvasRow } from "./LiveAnalysisCanvas";
import { ReportView, type ReportData } from "@/components/report/ReportView";
import { loadKeys, resolveForRequest, configuredCount } from "@/lib/api-keys";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// ─── Domain types ─────────────────────────────────────────────────────────────

type GTMChallenge =
  | "not-enough-awareness"
  | "stars-no-conversions"
  | "losing-in-search"
  | "no-community"
  | "board-report"
  | "health-check";

type UserRole = "founder" | "devrel" | "gtm-lead" | "marketing" | "engineering";
type CompanyStage = "pre-launch" | "just-launched" | "growing" | "scaling";

const GTM_CHALLENGES: { value: GTMChallenge; label: string }[] = [
  { value: "not-enough-awareness", label: "Hardly anyone knows we exist" },
  { value: "stars-no-conversions", label: "Plenty of stars, not enough signups" },
  { value: "losing-in-search", label: "We don't show up in search" },
  { value: "no-community", label: "No community to speak of" },
  { value: "board-report", label: "Prepping a board or investor update" },
  { value: "health-check", label: "Just curious where we stand" },
];

const ROLES: { value: UserRole; label: string }[] = [
  { value: "founder", label: "Founder" },
  { value: "devrel", label: "DevRel" },
  { value: "gtm-lead", label: "GTM Lead" },
  { value: "marketing", label: "Marketing" },
  { value: "engineering", label: "Engineering" },
];

const STAGES: { value: CompanyStage; label: string }[] = [
  { value: "pre-launch", label: "Pre-launch" },
  { value: "just-launched", label: "Just launched" },
  { value: "growing", label: "Growing" },
  { value: "scaling", label: "Scaling" },
];

// ─── State machine (scan phase only) ──────────────────────────────────────────

type ScanPhase = "idle" | "detecting" | "detected" | "error";

interface ScanState {
  phase: ScanPhase;
  error?: string;
  detected?: AutoDetectResult;
}

type ScanAction =
  | { type: "START" }
  | { type: "SUCCESS"; result: AutoDetectResult }
  | { type: "ERROR"; error: string }
  | { type: "RESET" };

function scanReducer(state: ScanState, action: ScanAction): ScanState {
  switch (action.type) {
    case "START":   return { phase: "detecting" };
    case "SUCCESS": return { phase: "detected", detected: action.result };
    case "ERROR":   return { phase: "error", error: action.error };
    case "RESET":   return { phase: "idle" };
    default:        return state;
  }
}

// ─── Component ────────────────────────────────────────────────────────────────

// Upsert a streamed row by (kind,id), preserving first-seen order so the
// timeline doesn't reshuffle as workers complete out of order.
function upsertRow(rows: CanvasRow[], next: CanvasRow): CanvasRow[] {
  const i = rows.findIndex((r) => r.kind === next.kind && r.id === next.id);
  if (i === -1) return [...rows, next];
  const copy = rows.slice();
  copy[i] = { ...copy[i], ...next };
  return copy;
}

export function AnalyzeForm() {
  // Scan state machine
  const [scan, dispatchScan] = useReducer(scanReducer, { phase: "idle" });

  // ── Required fields ───────────────────────────────────────────────────────
  const [githubUrl, setGithubUrl] = useState("");
  const [websiteUrl, setWebsiteUrl] = useState("");
  const [websiteError, setWebsiteError] = useState(false);

  // ── Context fields ────────────────────────────────────────────────────────
  const [gtmChallenge, setGtmChallenge] = useState<GTMChallenge | "">("");
  const [role, setRole] = useState<UserRole | "">("");
  const [stage, setStage] = useState<CompanyStage | "">("");

  // ── Auto-enriched targeting ───────────────────────────────────────────────
  const [keywords, setKeywords] = useState<string[]>([]);
  const [description, setDescription] = useState("");
  const [persona, setPersona] = useState<DeveloperPersona>("backend");
  const [packageName, setPackageName] = useState("");

  // ── Advanced (optional) ───────────────────────────────────────────────────
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [competitorUrls, setCompetitorUrls] = useState<[string, string, string]>(["", "", ""]);
  const [packageOverride, setPackageOverride] = useState("");
  const [twitterHandle, setTwitterHandle] = useState("");
  const fileRef = useRef<File | null>(null);
  const [fileName, setFileName] = useState("");

  // ── Live analysis flow ─────────────────────────────────────────────────────
  // view drives the inline transition: form → live canvas → scorecard, all on
  // the same URL (no navigation).
  const [view, setView] = useState<"form" | "analyzing" | "report">("form");
  const [rows, setRows] = useState<CanvasRow[]>([]);
  const [canvasTool, setCanvasTool] = useState("");
  const [canvasError, setCanvasError] = useState<string | null>(null);
  const [canvasCollapsing, setCanvasCollapsing] = useState(false);
  const [reportData, setReportData] = useState<ReportData | null>(null);
  const [finishedId, setFinishedId] = useState("");

  // ── API keys (BYO) ─────────────────────────────────────────────────────────
  const [keysModalOpen, setKeysModalOpen] = useState(false);
  const [keyCount, setKeyCount] = useState(0);
  // Sync the configured-key count once mounted (sessionStorage is client-only)
  useEffect(() => { setKeyCount(configuredCount(loadKeys())); }, []);

  // Prefill the repo a visitor typed on the product's front door (spec §7 Stage 0).
  useEffect(() => {
    try {
      const carried = sessionStorage.getItem("devsignal:repo");
      if (carried) { setGithubUrl(carried); sessionStorage.removeItem("devsignal:repo"); }
    } catch { /* storage blocked — no prefill */ }
  }, []);

  // ─── Auto-detect: fire on scan ──────────────────────────────────────────

  const runScan = useCallback(async (url: string) => {
    const trimmed = url.trim();
    if (!trimmed) {
      dispatchScan({ type: "ERROR", error: "Enter a GitHub repository URL to begin." });
      return;
    }

    // Early client-side validation — instant feedback before any network call.
    const earlyError = validateGitHubInput(trimmed);
    if (earlyError) {
      dispatchScan({ type: "ERROR", error: earlyError });
      return;
    }

    dispatchScan({ type: "START" });

    try {
      const res = await fetch("/api/auto-detect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoUrl: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Scan failed.");

      const result = data as AutoDetectResult;
      dispatchScan({ type: "SUCCESS", result });

      // Pre-populate enrichable fields
      setKeywords(result.keywords);
      setDescription(result.description);
      setPersona(result.suggestedPersona);
      setPackageName(result.packageName ?? "");
      if (result.twitterHandle && !twitterHandle) setTwitterHandle(result.twitterHandle);
      if (result.homepageUrl && !websiteUrl) setWebsiteUrl(result.homepageUrl);
    } catch (err) {
      dispatchScan({
        type: "ERROR",
        error: err instanceof Error ? err.message : "The scan didn't go through. Check the URL and try again.",
      });
    }
  }, [twitterHandle, websiteUrl]);

  function handleScanSubmit(e: FormEvent) {
    e.preventDefault();
    runScan(githubUrl);
  }

  // ─── Generate report via SSE stream ────────────────────────────────────────

  // Reveal the finished scorecard inline: fetch the persisted report so it
  // mounts fully-populated, let the completed timeline settle for a beat, then
  // collapse the canvas and swap in the scorecard. Stays on the same URL.
  async function revealReport(id: string) {
    const data = await fetch(`/api/report/${id}`)
      .then((r) => (r.ok ? (r.json() as Promise<ReportData>) : null))
      .catch(() => null);

    setCanvasCollapsing(true);
    await sleep(380);
    setReportData(data);
    setFinishedId(id);
    setView("report");
    setCanvasCollapsing(false);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "auto" });
  }

  async function handleGenerate() {
    if (!websiteUrl.trim()) {
      setWebsiteError(true);
      document.getElementById("website-url-input")?.focus();
      return;
    }
    setWebsiteError(false);

    const toolName = scan.detected
      ? `${scan.detected.orgName}/${scan.detected.repoName}`
      : githubUrl.replace(/^https?:\/\/github\.com\//, "");

    // Collapse the form, reveal the live canvas (same URL, no navigation).
    setCanvasTool(toolName);
    setRows([]);
    setCanvasError(null);
    setReportData(null);
    setView("analyzing");
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });

    // Merge the user's form edits back into the auto-detect object so the
    // orchestrator honours edited keywords / package / persona / description.
    const mergedAutoDetect = scan.detected
      ? {
          ...scan.detected,
          keywords,
          description,
          suggestedPersona: persona,
          packageName: packageOverride || scan.detected.packageName,
        }
      : null;

    // Resolve BYO keys from sessionStorage (adds llmApiKey / llmProvider).
    const apiKeys: ApiKeys = resolveForRequest(loadKeys());

    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repoUrl:        githubUrl.trim(),
          websiteUrl:     websiteUrl.trim(),
          gtmChallenge:   gtmChallenge || null,
          role:           role || null,
          stage:          stage || null,
          description,
          keywords,
          persona,
          packageName:    packageOverride || packageName || null,
          twitterHandle:  twitterHandle || scan.detected?.twitterHandle || null,
          competitorUrls: competitorUrls.filter(Boolean),
          autoDetect:     mergedAutoDetect,
          userInput:      { description, persona },
          apiKeys,
        }),
      });

      if (!res.ok || !res.body) {
        const err = await res.json().catch(() => ({ message: "Analysis failed to start." }));
        throw new Error(err.message ?? "Analysis failed.");
      }

      // Parse the SSE stream into timeline rows.
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let doneId: string | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split("\n\n"); // SSE events split on blank lines
        buffer = chunks.pop() ?? "";

        for (const chunk of chunks) {
          const line = chunk.trim();
          if (!line.startsWith("data: ")) continue;

          let payload: Record<string, unknown>;
          try { payload = JSON.parse(line.slice(6)); }
          catch { continue; } // ignore malformed lines

          const kind = payload.kind;
          if (kind === "meta") {
            if (payload.toolName) setCanvasTool(String(payload.toolName));
          } else if (kind === "worker" || kind === "pass") {
            setRows((prev) => upsertRow(prev, payload as unknown as CanvasRow));
          } else if (kind === "done") {
            doneId = String(payload.reportId);
          } else if (kind === "error") {
            throw new Error(String(payload.message ?? "The scan stopped partway through. Give it another go."));
          }
        }
      }

      if (doneId) await revealReport(doneId);
    } catch (err) {
      setCanvasError(err instanceof Error ? err.message : "The scan stopped partway through. Give it another go.");
    }
  }

  // ─── Render ─────────────────────────────────────────────────────────────

  // Once the scan finishes, the scorecard takes over the whole surface (inline,
  // same URL). initialData makes it appear fully-populated with no skeleton.
  // Once the scan finishes, the scorecard takes over (inline, same URL) and gets
  // a wider column than the form so the data can breathe.
  if (view === "report") {
    return (
      <div style={{ maxWidth: "1000px", margin: "0 auto", width: "100%", animation: "card-enter 280ms cubic-bezier(0.16,1,0.3,1) both" }}>
        <ReportView reportId={finishedId} embedded initialData={reportData ?? undefined} />
      </div>
    );
  }

  const canGenerate = !!githubUrl.trim();
  const detected = scan.phase === "detected" && scan.detected;

  return (
    <>
    {/* API key modal */}
    <ApiKeyModal
      open={keysModalOpen}
      onClose={() => setKeysModalOpen(false)}
      onSaved={(k) => setKeyCount(configuredCount(k))}
    />

    {view === "analyzing" ? (
      // ── Live analysis canvas — the wait, made visible ──────────────────────
      <div style={{
        maxWidth: "680px", margin: "0 auto", width: "100%",
        animation: "card-enter 300ms cubic-bezier(0.16,1,0.3,1) both",
        opacity: canvasCollapsing ? 0 : 1,
        transform: canvasCollapsing ? "translateY(-8px)" : "none",
        transition: "opacity 380ms ease-out, transform 380ms ease-out",
      }}>
        <LiveAnalysisCanvas
          toolName={canvasTool}
          rows={rows}
          error={canvasError}
          onRetry={() => { setView("form"); setRows([]); setCanvasError(null); setCanvasCollapsing(false); }}
        />
      </div>
    ) : (
    <div style={{ maxWidth: "680px", margin: "0 auto", width: "100%", display: "flex", flexDirection: "column", gap: "20px" }}>

      {/* Page heading — form view only */}
      <div style={{ marginBottom: "4px" }}>
        <h1 style={{ fontFamily: "var(--font-geist-sans)", fontSize: "28px", fontWeight: 600, letterSpacing: "-0.03em", color: "var(--ink)", margin: 0, lineHeight: 1.15 }}>
          Score your DevTool&apos;s GTM
        </h1>
        <p style={{ marginTop: "8px", fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
          Paste a GitHub URL to start. The more context you add, the sharper your scorecard and recommendations get.
        </p>
      </div>

      {/* ── API keys bar ─────────────────────────────────────────────────── */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px" }}>
        <p style={{ margin: 0, fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)" }}>
          {keyCount > 0
            ? `${keyCount} key${keyCount === 1 ? "" : "s"} added · more signals unlocked`
            : "Runs free with no keys · add your own to unlock search, video, and AI insights"}
        </p>
        <button
          type="button"
          onClick={() => setKeysModalOpen(true)}
          style={{
            display: "inline-flex", alignItems: "center", gap: "6px",
            height: "28px", padding: "0 12px", borderRadius: "6px",
            border: "1px solid var(--border-strong)", backgroundColor: "var(--surface-2)",
            color: "var(--ink-muted)", fontFamily: "var(--font-geist-sans)", fontSize: "12px",
            fontWeight: 500, cursor: "pointer", transition: "border-color 100ms ease-out",
          }}
          onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--ink-subtle)")}
          onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--border-strong)")}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <circle cx="6" cy="6" r="2" stroke="currentColor" strokeWidth="1.2" />
            <path d="M6 1v1.5M6 9.5V11M11 6H9.5M2.5 6H1M9.2 2.8l-1 1M3.8 8.2l-1 1M9.2 9.2l-1-1M3.8 3.8l-1-1" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
          </svg>
          API keys
        </button>
      </div>

      {/* ══ SECTION 1: Repository ══════════════════════════════════════════ */}
      <FormSection label="Repository">
        <form onSubmit={handleScanSubmit} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>

          {/* GitHub URL row */}
          <div>
            <FieldLabel>GitHub URL</FieldLabel>
            <div style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              height: "52px",
              padding: "0 12px 0 16px",
              borderRadius: "8px",
              border: `1px solid ${scan.phase === "error" ? "var(--danger)" : "var(--border)"}`,
              backgroundColor: "var(--surface-2)",
              transition: "border-color 100ms ease-out",
            }}
              onFocusCapture={(e) => {
                if (scan.phase !== "error")
                  (e.currentTarget as HTMLDivElement).style.borderColor = "var(--blue)";
              }}
              onBlurCapture={(e) => {
                if (scan.phase !== "error")
                  (e.currentTarget as HTMLDivElement).style.borderColor = "var(--border)";
              }}
            >
              <input
                type="text"
                value={githubUrl}
                onChange={(e) => setGithubUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { e.preventDefault(); runScan(githubUrl); }
                }}
                placeholder="github.com/apache/kafka"
                disabled={scan.phase === "detecting"}
                autoFocus
                aria-label="GitHub repository URL"
                style={{
                  flex: 1,
                  background: "transparent",
                  border: "none",
                  outline: "none",
                  fontFamily: "var(--font-geist-mono)",
                  fontSize: "15px",
                  color: "var(--ink)",
                  opacity: scan.phase === "detecting" ? 0.6 : 1,
                }}
              />

              {scan.phase === "detecting" ? (
                <ScanningBadge />
              ) : scan.phase === "detected" && scan.detected ? (
                // Detected badge — click to re-scan
                <button
                  type="submit"
                  style={{
                    flexShrink: 0,
                    display: "flex",
                    alignItems: "center",
                    gap: "5px",
                    height: "28px",
                    padding: "0 10px",
                    borderRadius: "4px",
                    border: "1px solid rgba(22,163,74,0.45)",
                    backgroundColor: "var(--success-muted)",
                    color: "var(--success)",
                    fontFamily: "var(--font-geist-mono)",
                    fontSize: "11px",
                    cursor: "pointer",
                  }}
                >
                  <CheckMark />
                  Re-scan
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!githubUrl.trim()}
                  style={{
                    flexShrink: 0,
                    height: "32px",
                    padding: "0 16px",
                    borderRadius: "6px",
                    border: "none",
                    backgroundColor: githubUrl.trim() ? "var(--blue)" : "var(--surface-4)",
                    color: githubUrl.trim() ? "#fff" : "var(--ink-subtle)",
                    fontFamily: "var(--font-geist-sans)",
                    fontSize: "13px",
                    fontWeight: 500,
                    cursor: githubUrl.trim() ? "pointer" : "not-allowed",
                    transition: "background-color 100ms ease-out",
                  }}
                >
                  Scan →
                </button>
              )}
            </div>

            {/* Scan error */}
            {scan.phase === "error" && (
              <div style={{
                marginTop: "6px",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
              }}>
                <span style={{ fontSize: "12px", color: "var(--danger)", fontFamily: "var(--font-geist-sans)" }}>
                  {scan.error}
                </span>
                <button
                  type="button"
                  onClick={() => dispatchScan({ type: "RESET" })}
                  style={{ fontSize: "11px", color: "var(--ink-subtle)", background: "none", border: "none", cursor: "pointer", textDecoration: "underline", textUnderlineOffset: "2px" }}
                >
                  Clear
                </button>
              </div>
            )}
          </div>

          {/* Website URL */}
          <div>
            <FieldLabel required>Website / Docs URL</FieldLabel>
            <input
              id="website-url-input"
              type="url"
              value={websiteUrl}
              onChange={(e) => { setWebsiteUrl(e.target.value); if (websiteError) setWebsiteError(false); }}
              placeholder="https://docs.yourtool.com"
              style={{
                width: "100%",
                height: "40px",
                padding: "0 12px",
                borderRadius: "6px",
                border: `1px solid ${websiteError ? "var(--danger)" : "var(--border)"}`,
                backgroundColor: "var(--surface-2)",
                color: "var(--ink)",
                fontFamily: "var(--font-geist-sans)",
                fontSize: "14px",
                outline: "none",
                boxSizing: "border-box",
                transition: "border-color 150ms ease-out",
              }}
              onFocus={(e) => {
                if (!websiteError) e.currentTarget.style.borderColor = "var(--blue)";
              }}
              onBlur={(e) => {
                if (!websiteError) e.currentTarget.style.borderColor = "var(--border)";
              }}
            />
            {websiteError && (
              <p style={{ margin: "4px 0 0", fontSize: "12px", color: "var(--danger)", fontFamily: "var(--font-geist-sans)" }}>
                Add your site or docs URL. It&apos;s how we check whether you show up in search.
              </p>
            )}
          </div>

          {/* Scanning skeleton — structure forms instantly while data loads */}
          {scan.phase === "detecting" && (
            <div style={{
              display: "flex", alignItems: "center", gap: "8px",
              padding: "8px 12px", borderRadius: "6px",
              backgroundColor: "var(--surface-2)", border: "1px solid var(--border)",
              animation: "card-enter 200ms ease-out forwards",
            }}>
              <ScanShimmer w={150} h={14} />
              <ScanShimmer w={48} h={18} radius={4} />
              <ScanShimmer w={40} h={18} radius={4} />
            </div>
          )}

          {/* Detected repo summary */}
          {detected && (
            <div style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              padding: "8px 12px",
              borderRadius: "6px",
              backgroundColor: "var(--success-muted)",
              border: "1px solid rgba(22,163,74,0.28)",
              flexWrap: "wrap",
              animation: "card-enter 200ms ease-out forwards",
            }}>
              <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "13px", color: "var(--ink)", fontWeight: 600 }}>
                {scan.detected!.orgName}/{scan.detected!.repoName}
              </span>
              {scan.detected!.primaryLanguage !== "Unknown" && (
                <MiniChip>{scan.detected!.primaryLanguage}</MiniChip>
              )}
              {scan.detected!.ecosystem !== "unknown" && (
                <MiniChip>{scan.detected!.ecosystem}</MiniChip>
              )}
              {scan.detected!.packageName && (
                <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-muted)" }}>
                  pkg: {scan.detected!.packageName}
                </span>
              )}
            </div>
          )}
        </form>
      </FormSection>

      {/* ══ SECTION 2: Context ════════════════════════════════════════════════ */}
      <FormSection label="About you">
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>

          {/* GTM Challenge */}
          <div>
            <FieldLabel>What&apos;s your biggest GTM challenge?</FieldLabel>
            <div style={{ position: "relative" }}>
              <select
                value={gtmChallenge}
                onChange={(e) => setGtmChallenge(e.target.value as GTMChallenge)}
                style={{
                  width: "100%",
                  height: "40px",
                  paddingLeft: "12px",
                  paddingRight: "36px",
                  borderRadius: "6px",
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--surface-2)",
                  color: gtmChallenge ? "var(--ink)" : "var(--ink-subtle)",
                  fontFamily: "var(--font-geist-sans)",
                  fontSize: "14px",
                  outline: "none",
                  appearance: "none",
                  cursor: "pointer",
                }}
                onFocus={(e) => (e.currentTarget.style.borderColor = "var(--blue)")}
                onBlur={(e) => (e.currentTarget.style.borderColor = "var(--border)")}
              >
                <option value="" disabled style={{ color: "var(--ink-subtle)" }}>
                  Select a challenge…
                </option>
                {GTM_CHALLENGES.map((c) => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </select>
              <ChevronDown />
            </div>
          </div>

          {/* Role pills */}
          <div>
            <FieldLabel>Your role</FieldLabel>
            <PillGroup
              options={ROLES}
              value={role}
              onChange={(v) => setRole(v === role ? "" : v as UserRole)}
            />
          </div>

          {/* Stage pills */}
          <div>
            <FieldLabel>Company stage</FieldLabel>
            <PillGroup
              options={STAGES}
              value={stage}
              onChange={(v) => setStage(v === stage ? "" : v as CompanyStage)}
            />
          </div>
        </div>
      </FormSection>

      {/* ══ SECTION 3: Targeting ══════════════════════════════════════════════ */}
      <FormSection label="Audience">
        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>

          {/* Description */}
          <div>
            <FieldLabel>What does it do?</FieldLabel>
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              placeholder="e.g. Open-source CDC platform for real-time database replication"
              style={{
                width: "100%",
                padding: "9px 12px",
                borderRadius: "6px",
                border: "1px solid var(--border)",
                backgroundColor: "var(--surface-2)",
                color: "var(--ink)",
                fontFamily: "var(--font-geist-sans)",
                fontSize: "14px",
                resize: "none",
                outline: "none",
                lineHeight: 1.55,
                boxSizing: "border-box",
                transition: "border-color 150ms ease-out",
              }}
              onFocus={(e) => (e.currentTarget.style.borderColor = "var(--blue)")}
              onBlur={(e) => (e.currentTarget.style.borderColor = "var(--border)")}
            />
            {scan.phase === "idle" && !description && (
              <p style={{ margin: "4px 0 0", fontSize: "11px", color: "var(--ink-subtle)", fontFamily: "var(--font-geist-mono)" }}>
                We&apos;ll fill this in for you after you scan
              </p>
            )}
          </div>

          {/* Who uses it */}
          <div>
            <FieldLabel>Who uses it?</FieldLabel>
            <PersonaSelect value={persona} onChange={setPersona} />
          </div>

          {/* Keywords */}
          <div>
            <FieldLabel>Keywords to track</FieldLabel>
            <KeywordTags keywords={keywords} onChange={setKeywords} />
            {scan.phase === "idle" && keywords.length === 0 && (
              <p style={{ margin: "4px 0 0", fontSize: "11px", color: "var(--ink-subtle)", fontFamily: "var(--font-geist-mono)" }}>
                Pulled from your README after you scan
              </p>
            )}
          </div>
        </div>
      </FormSection>

      {/* ══ SECTION 4: Advanced (optional, expandable) ════════════════════════ */}
      <div>
        <button
          type="button"
          onClick={() => setAdvancedOpen(!advancedOpen)}
          style={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            padding: "8px 0",
            background: "none",
            border: "none",
            cursor: "pointer",
            fontFamily: "var(--font-geist-sans)",
            fontSize: "13px",
            color: "var(--ink-subtle)",
            letterSpacing: "-0.01em",
          }}
        >
          <svg
            width="10"
            height="10"
            viewBox="0 0 10 10"
            fill="none"
            style={{
              transform: advancedOpen ? "rotate(90deg)" : "rotate(0deg)",
              transition: "transform 150ms ease-out",
            }}
          >
            <path d="M3 1L7 5L3 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          More options
          {!advancedOpen && (packageOverride || twitterHandle || competitorUrls.some(Boolean) || fileName) && (
            <span style={{
              height: "16px",
              padding: "0 6px",
              borderRadius: "4px",
              backgroundColor: "var(--blue-muted)",
              border: "1px solid var(--blue-border)",
              fontFamily: "var(--font-geist-mono)",
              fontSize: "10px",
              color: "var(--blue)",
              display: "inline-flex",
              alignItems: "center",
            }}>
              {[packageOverride, twitterHandle, ...competitorUrls, fileName].filter(Boolean).length} set
            </span>
          )}
        </button>

        {advancedOpen && (
          <div style={{
            padding: "16px 0 0",
            display: "flex",
            flexDirection: "column",
            gap: "16px",
            animation: "card-enter 200ms ease-out forwards",
          }}>

            {/* File upload */}
            <div>
              <FieldLabel>Pitch deck / overview (optional)</FieldLabel>
              <label style={{
                display: "flex",
                alignItems: "center",
                gap: "12px",
                height: "40px",
                padding: "0 14px",
                borderRadius: "6px",
                border: "1px solid var(--border)",
                backgroundColor: "var(--surface-2)",
                cursor: "pointer",
              }}>
                <input
                  type="file"
                  accept=".pdf,.pptx,.ppt"
                  style={{ display: "none" }}
                  onChange={(e: ChangeEvent<HTMLInputElement>) => {
                    const file = e.target.files?.[0] ?? null;
                    fileRef.current = file;
                    setFileName(file?.name ?? "");
                  }}
                />
                <span style={{
                  fontFamily: "var(--font-geist-sans)",
                  fontSize: "13px",
                  color: "var(--ink-subtle)",
                }}>
                  {fileName ? fileName : "Choose PDF or PPTX…"}
                </span>
                {fileName && (
                  <button
                    type="button"
                    onClick={(e) => { e.preventDefault(); fileRef.current = null; setFileName(""); }}
                    style={{
                      marginLeft: "auto",
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      color: "var(--ink-subtle)",
                      fontSize: "14px",
                      lineHeight: 1,
                      padding: "0 2px",
                    }}
                  >
                    ×
                  </button>
                )}
              </label>
              <p style={{ margin: "4px 0 0", fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)" }}>
                Helps the LLM understand your positioning and ICP
              </p>
            </div>

            {/* Competitor repos — up to 3 */}
            <div>
              <FieldLabel>Competitor repos (up to 3)</FieldLabel>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                {([0, 1, 2] as const).map((i) => (
                  <input
                    key={i}
                    type="text"
                    value={competitorUrls[i]}
                    onChange={(e) => {
                      const next: [string, string, string] = [...competitorUrls] as [string, string, string];
                      next[i] = e.target.value;
                      setCompetitorUrls(next);
                    }}
                    placeholder={`github.com/competitor/${i + 1}`}
                    style={{
                      width: "100%",
                      height: "36px",
                      padding: "0 12px",
                      borderRadius: "6px",
                      border: "1px solid var(--border)",
                      backgroundColor: "var(--surface-2)",
                      color: "var(--ink)",
                      fontFamily: "var(--font-geist-mono)",
                      fontSize: "13px",
                      outline: "none",
                      boxSizing: "border-box",
                      transition: "border-color 150ms ease-out",
                    }}
                    onFocus={(e) => (e.currentTarget.style.borderColor = "var(--blue)")}
                    onBlur={(e) => (e.currentTarget.style.borderColor = "var(--border)")}
                  />
                ))}
              </div>
            </div>

            {/* Package name override */}
            <AdvancedRow
              label="Package name override"
              value={packageOverride}
              onChange={setPackageOverride}
              placeholder={packageName || "@scope/package"}
              mono
            />

            {/* Twitter handle */}
            <AdvancedRow
              label="Twitter / X handle"
              value={twitterHandle}
              onChange={setTwitterHandle}
              placeholder="@handle"
            />
          </div>
        )}
      </div>

      {/* ══ SUBMIT ════════════════════════════════════════════════════════════ */}
      <div style={{
        paddingTop: "8px",
        display: "flex",
        flexDirection: "column",
        gap: "10px",
      }}>
        <button
          type="button"
          onClick={handleGenerate}
          disabled={!canGenerate}
          style={{
            width: "100%",
            height: "48px",
            borderRadius: "8px",
            border: "none",
            backgroundColor: canGenerate ? "var(--blue)" : "var(--surface-4)",
            color: canGenerate ? "#fff" : "var(--ink-subtle)",
            fontFamily: "var(--font-geist-sans)",
            fontSize: "15px",
            fontWeight: 500,
            letterSpacing: "-0.01em",
            cursor: canGenerate ? "pointer" : "not-allowed",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "8px",
            transition: "background-color 100ms ease-out",
          }}
          onMouseEnter={(e) => {
            if (canGenerate) (e.currentTarget as HTMLButtonElement).style.backgroundColor = "var(--blue-hover)";
          }}
          onMouseLeave={(e) => {
            if (canGenerate) (e.currentTarget as HTMLButtonElement).style.backgroundColor = "var(--blue)";
          }}
        >
          Build my scorecard →
        </button>

        <p style={{
          margin: 0,
          textAlign: "center",
          fontFamily: "var(--font-geist-mono)",
          fontSize: "11px",
          color: "var(--ink-subtle)",
        }}>
          {scan.phase === "idle"
            ? "Scan first and we'll fill in the keywords and audience for you"
            : scan.phase === "detected"
            ? `${scan.detected!.keywords.length} keywords ready · ${scan.detected!.ecosystem !== "unknown" ? scan.detected!.ecosystem + " package detected · " : ""}takes about 15 seconds`
            : "Takes about 15 seconds · no signup"}
        </p>
      </div>
    </div>
    )}
    </>
  );
}

// ─── Early URL validation ─────────────────────────────────────────────────────
// Mirrors the server's parseRepoUrl rules loosely to give instant feedback for
// the common "pasted a homepage / GitLab / random URL" mistake. The server
// remains the source of truth; this only short-circuits obvious errors.

function validateGitHubInput(input: string): string | null {
  const raw = input.trim();

  // Full URL with a protocol → host must be github.com
  const hostMatch = raw.match(/^[a-z]+:\/\/([^/]+)/i);
  if (hostMatch) {
    const host = hostMatch[1].replace(/^www\./i, "").toLowerCase();
    if (host !== "github.com") {
      return `Only GitHub repos are supported — "${host}" isn't GitHub. Paste a github.com/owner/repo URL.`;
    }
  } else if (/^(gitlab\.com|bitbucket\.org|codeberg\.org|gitea|sr\.ht)/i.test(raw)) {
    return "Only GitHub repos are supported. Paste a github.com/owner/repo URL.";
  }

  const cleaned = raw
    .replace(/^[a-z]+:\/\//i, "")
    .replace(/^(?:www\.)?github\.com\//i, "")
    .replace(/[?#].*$/, "")
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "");
  const parts = cleaned.split("/").filter(Boolean);

  if (parts.length < 2) {
    return "That doesn't look like a repo. Use the format github.com/owner/repo.";
  }
  if (/\.(com|org|io|dev|net|co|ai|sh)$/i.test(parts[0])) {
    return "Only GitHub repos are supported. Paste a github.com/owner/repo URL.";
  }
  return null; // looks valid — let the server confirm
}

// ─── Section wrapper ─────────────────────────────────────────────────────────

function FormSection({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{
      borderRadius: "8px",
      border: "1px solid var(--border)",
      backgroundColor: "var(--surface-1)",
      overflow: "hidden",
    }}>
      {/* Section header */}
      <div style={{
        padding: "10px 16px",
        borderBottom: "1px solid var(--border-subtle)",
        backgroundColor: "var(--surface-2)",
      }}>
        <span style={{
          fontFamily: "var(--font-geist-mono)",
          fontSize: "10px",
          fontWeight: 500,
          color: "var(--ink-subtle)",
        }}>
          {label}
        </span>
      </div>
      {/* Section body */}
      <div style={{ padding: "20px 16px" }}>
        {children}
      </div>
    </div>
  );
}

// ─── Field label ─────────────────────────────────────────────────────────────

function FieldLabel({ children, required = false }: { children: React.ReactNode; required?: boolean }) {
  return (
    <label style={{
      display: "block",
      marginBottom: "6px",
      fontFamily: "var(--font-geist-sans)",
      fontSize: "12px",
      fontWeight: 500,
      color: "var(--ink-subtle)",
    }}>
      {children}
      {required && (
        <span style={{ marginLeft: "4px", color: "var(--danger)", fontSize: "11px" }}>*</span>
      )}
    </label>
  );
}

// ─── Pill group (role / stage selectors) ─────────────────────────────────────

function PillGroup<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T | "";
  onChange: (v: T) => void;
}) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
      {options.map((opt) => {
        const selected = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            style={{
              height: "30px",
              padding: "0 12px",
              borderRadius: "6px",
              border: `1px solid ${selected ? "var(--blue)" : "var(--border)"}`,
              backgroundColor: selected ? "var(--blue-muted)" : "var(--surface-2)",
              color: selected ? "var(--blue)" : "var(--ink-muted)",
              fontFamily: "var(--font-geist-sans)",
              fontSize: "13px",
              fontWeight: selected ? 500 : 400,
              cursor: "pointer",
              transition: "all 100ms ease-out",
              letterSpacing: "-0.01em",
              whiteSpace: "nowrap",
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

// ─── Advanced field row ───────────────────────────────────────────────────────

function AdvancedRow({
  label,
  value,
  onChange,
  placeholder,
  mono = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  mono?: boolean;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
      <span style={{
        width: "148px",
        flexShrink: 0,
        fontFamily: "var(--font-geist-sans)",
        fontSize: "12px",
        color: "var(--ink-subtle)",
      }}>
        {label}
      </span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        style={{
          flex: 1,
          height: "34px",
          padding: "0 10px",
          borderRadius: "6px",
          border: "1px solid var(--border)",
          backgroundColor: "var(--surface-2)",
          color: "var(--ink)",
          fontFamily: mono ? "var(--font-geist-mono)" : "var(--font-geist-sans)",
          fontSize: "13px",
          outline: "none",
          transition: "border-color 150ms ease-out",
        }}
        onFocus={(e) => (e.currentTarget.style.borderColor = "var(--blue)")}
        onBlur={(e) => (e.currentTarget.style.borderColor = "var(--border)")}
      />
    </div>
  );
}

// ─── Mini chip ────────────────────────────────────────────────────────────────

function ScanShimmer({ w, h, radius = 4 }: { w: number; h: number; radius?: number }) {
  return (
    <span style={{
      display: "inline-block", width: w, height: h, borderRadius: radius, flexShrink: 0,
      background: "linear-gradient(90deg, var(--surface-3) 0%, var(--surface-4) 50%, var(--surface-3) 100%)",
      backgroundSize: "200% 100%",
      animation: "shimmer 1500ms linear infinite",
    }} />
  );
}

function MiniChip({ children }: { children: React.ReactNode }) {
  return (
    <span style={{
      display: "inline-flex",
      alignItems: "center",
      height: "18px",
      padding: "0 6px",
      borderRadius: "4px",
      backgroundColor: "var(--surface-4)",
      border: "1px solid var(--border)",
      fontFamily: "var(--font-geist-mono)",
      fontSize: "10px",
      color: "var(--ink-subtle)",
    }}>
      {children}
    </span>
  );
}

// ─── Micro icons ─────────────────────────────────────────────────────────────

function CheckMark() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
      <path d="M1.5 5L4 7.5L8.5 2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ChevronDown() {
  return (
    <div style={{
      pointerEvents: "none",
      position: "absolute",
      top: "50%",
      right: "12px",
      transform: "translateY(-50%)",
    }}>
      <svg width="11" height="7" viewBox="0 0 11 7" fill="none">
        <path d="M1 1L5.5 5.5L10 1" stroke="var(--ink-subtle)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

function ScanningBadge() {
  return (
    <div style={{
      display: "flex",
      alignItems: "center",
      gap: "7px",
      flexShrink: 0,
      fontFamily: "var(--font-geist-mono)",
      fontSize: "12px",
      color: "var(--ink-subtle)",
    }}>
      <MiniSpinner />
      Scanning…
    </div>
  );
}

function MiniSpinner({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 14 14"
      fill="none"
      style={{ animation: "spin-slow 700ms linear infinite", flexShrink: 0 }}
    >
      <circle cx="7" cy="7" r="5.5" stroke="var(--border-strong)" strokeWidth="1.5" />
      <path d="M7 1.5 A5.5 5.5 0 0 1 12.5 7" stroke="var(--blue)" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}
