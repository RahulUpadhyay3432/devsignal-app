"use client";

// Report as a workspace, not a document.
// Left rail = score summary + navigation; main panel shows one section at a
// time (Overview / a module / Recommendations). Reference: Attio record view,
// Linear issue view. Strict color discipline: neutral base, exactly one accent
// (amber) used only to flag the weakest module — the "biggest leak".

import {
  useEffect, useState, useCallback, useRef,
  type ReactNode, type CSSProperties,
} from "react";
import Link from "next/link";
import {
  RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis, ResponsiveContainer,
} from "recharts";
import type {
  GTMScore, GTMGrade,
  GitHubHealthData, CommunityBuzzData, ContentLandscapeData,
  PackageAdoptionData, SearchVisibilityData,
  CrossSignalAnalysis, ReadmeQuality, Recommendation,
} from "@/lib/types";
import type { WebsiteAssessment } from "@/lib/providers/jina";
import { ReportSkeleton } from "./ReportSkeleton";

// ─── Report data shape ────────────────────────────────────────────────────────

export interface ReportData {
  id: string;
  createdAt: string;
  repoFullName: string;
  repoUrl: string;
  toolDescription: string;
  score: GTMScore;
  githubData: GitHubHealthData;
  communityData: CommunityBuzzData;
  contentData: ContentLandscapeData;
  packagesData: PackageAdoptionData;
  searchData: SearchVisibilityData;
  analysis: CrossSignalAnalysis;
  readmeQuality: ReadmeQuality | null;
  websiteAssessment: WebsiteAssessment | null;
  autoDetect: Record<string, unknown>;
}

// ─── Constants ────────────────────────────────────────────────────────────────

// The one accent. Amber, dark enough to pass small-text contrast on white.
// Used ONLY on the weakest module (bar, score, "biggest gap" label).
const ACCENT = "#B45309";

const MODULE_KEYS = ["github", "community", "content", "packages", "search"] as const;
type ModuleKey = (typeof MODULE_KEYS)[number];
type Selection = "overview" | ModuleKey | "recommendations";

const MODULE_NAME: Record<ModuleKey, string> = {
  github:    "Project health",
  community: "Community traction",
  content:   "Content reach",
  packages:  "Real-world usage",
  search:    "Search presence",
};

const GRADE_TREND: Record<GTMGrade, string> = {
  "A+": "dominant", "A": "strong", "B": "growing",
  "C": "emerging", "D": "nascent", "F": "invisible",
};

const fmt = (n: number) => n.toLocaleString("en-US");

// ─── Motion helpers ───────────────────────────────────────────────────────────

function usePrefersReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduce(mq.matches);
    const onChange = () => setReduce(mq.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);
  return reduce;
}

// Count up 0 → target with easeOutExpo. Respects reduced motion.
function useCountUp(target: number, duration = 1100, delay = 200): number {
  const [count, setCount] = useState(0);
  const raf = useRef(0);
  const start = useRef(0);
  useEffect(() => {
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setCount(target);
      return;
    }
    setCount(0);
    start.current = 0;
    const timer = setTimeout(() => {
      const tick = (ts: number) => {
        if (!start.current) start.current = ts;
        const p = Math.min((ts - start.current) / duration, 1);
        const eased = p === 1 ? 1 : 1 - Math.pow(2, -10 * p);
        setCount(Math.round(eased * target));
        if (p < 1) raf.current = requestAnimationFrame(tick);
      };
      raf.current = requestAnimationFrame(tick);
    }, delay);
    return () => { clearTimeout(timer); if (raf.current) cancelAnimationFrame(raf.current); };
  }, [target, duration, delay]);
  return count;
}

// ─── Main component ───────────────────────────────────────────────────────────

export function ReportView({
  reportId,
  embedded = false,
  initialData,
}: {
  reportId: string;
  embedded?: boolean;
  initialData?: ReportData;
}) {
  const [report, setReport] = useState<ReportData | null>(initialData ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!initialData);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/report/${reportId}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: "Report not found." }));
        throw new Error(err.error ?? "Failed to load report.");
      }
      setReport(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load report.");
    } finally {
      setLoading(false);
    }
  }, [reportId]);

  useEffect(() => { if (!initialData) load(); }, [load, initialData]);

  if (loading) return <ReportSkeleton />;

  if (error || !report) {
    return (
      <div className="theme-light" style={{ minHeight: embedded ? undefined : "100vh", backgroundColor: embedded ? "transparent" : "var(--canvas)" }}>
        {!embedded && <TopNav reportId={reportId} repoFullName="" repoUrl="" />}
        <div style={{ maxWidth: "560px", margin: "80px auto", padding: "0 24px", textAlign: "center" }}>
          <p style={{ fontFamily: "var(--font-geist-mono)", fontSize: "13px", color: "var(--danger)", marginBottom: "8px" }}>
            {error ?? "We couldn't find that scorecard."}
          </p>
          <p style={{ fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-subtle)" }}>
            Shared links expire once a report rolls off. A fresh scan takes about 15 seconds.
          </p>
          <Link href="/analyze" style={{ display: "inline-block", marginTop: "20px", color: "var(--ink)", fontSize: "14px", fontFamily: "var(--font-geist-sans)", fontWeight: 500 }}>
            Scan a repo →
          </Link>
        </div>
      </div>
    );
  }

  return <Workspace report={report} reportId={reportId} embedded={embedded} />;
}

// ─── Workspace shell ──────────────────────────────────────────────────────────

function Workspace({ report, reportId, embedded }: { report: ReportData; reportId: string; embedded: boolean }) {
  const reduce = usePrefersReducedMotion();
  const [selected, setSelected] = useState<Selection>("overview");

  const modules = report.score.modules;
  const weakest = MODULE_KEYS.reduce(
    (min, k) => (modules[k].rawScore < modules[min].rawScore ? k : min),
    MODULE_KEYS[0],
  );

  return (
    <div className="theme-light" style={{ minHeight: embedded ? undefined : "100vh", backgroundColor: embedded ? "transparent" : "var(--canvas)" }}>
      {!embedded && <TopNav reportId={reportId} repoFullName={report.repoFullName} repoUrl={report.repoUrl} />}

      <div style={{
        display: "flex",
        height: embedded ? "700px" : "calc(100vh - 49px)",
        borderTop: embedded ? "0.5px solid var(--border)" : "none",
        borderRadius: embedded ? "12px" : 0,
        boxShadow: embedded ? "var(--shadow-card)" : "none",
        border: embedded ? "0.5px solid var(--border)" : "none",
        overflow: "hidden",
        backgroundColor: "var(--surface-1)",
      }}>
        <Rail report={report} selected={selected} onSelect={setSelected} weakest={weakest} reduce={reduce} />

        <main style={{ flex: 1, minWidth: 0, position: "relative", backgroundColor: "var(--canvas)" }}>
          <div key={selected} style={{ height: "100%", animation: reduce ? undefined : "ws-fade 180ms ease-out both" }}>
            {selected === "overview" && <OverviewPanel report={report} reduce={reduce} onSelect={setSelected} />}
            {selected === "recommendations" && <RecommendationsPanel report={report} />}
            {(MODULE_KEYS as readonly string[]).includes(selected) && (
              <ModulePanel mkey={selected as ModuleKey} report={report} isWeakest={selected === weakest} />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

// ─── Left rail ────────────────────────────────────────────────────────────────

function Rail({
  report, selected, onSelect, weakest, reduce,
}: {
  report: ReportData; selected: Selection; onSelect: (s: Selection) => void; weakest: ModuleKey; reduce: boolean;
}) {
  const { score } = report;
  const count = useCountUp(score.composite, 1100, 200);
  const recCount = report.analysis.recommendations?.length ?? 0;

  // Bars fill on mount (left → right, staggered). Set immediately under reduce.
  const [filled, setFilled] = useState(reduce);
  useEffect(() => {
    if (reduce) { setFilled(true); return; }
    const r = requestAnimationFrame(() => setFilled(true));
    return () => cancelAnimationFrame(r);
  }, [reduce]);

  return (
    <aside style={{
      width: "234px", flexShrink: 0,
      borderRight: "0.5px solid var(--border)",
      backgroundColor: "var(--surface-1)",
      display: "flex", flexDirection: "column",
      padding: "18px 0 14px",
    }}>
      {/* Repo identity */}
      <div style={{ display: "flex", alignItems: "center", gap: "7px", padding: "0 18px 16px" }}>
        <GitHubMark />
        <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "12px", fontWeight: 500, color: "var(--ink)", letterSpacing: "-0.01em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {report.repoFullName}
        </span>
      </div>

      {/* Score block — doubles as the Overview selector */}
      <button
        className="ws-row"
        onClick={() => onSelect("overview")}
        style={{
          ...railButtonReset,
          padding: "8px 18px 14px",
          backgroundColor: selected === "overview" ? "var(--surface-2)" : "transparent",
        }}
      >
        <div style={{ display: "flex", alignItems: "baseline", gap: "4px" }}>
          <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "38px", fontWeight: 500, lineHeight: 1, letterSpacing: "-0.04em", color: "var(--ink)", fontVariantNumeric: "tabular-nums" }}>
            {count}
          </span>
          <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "13px", color: "var(--ink-subtle)" }}>/100</span>
        </div>
        <div style={{ marginTop: "6px", fontFamily: "var(--font-geist-sans)", fontSize: "12px", fontWeight: 400, color: "var(--ink-muted)" }}>
          {score.grade} · {GRADE_TREND[score.grade]}
        </div>
      </button>

      <Hairline />

      {/* Module list */}
      <nav style={{ display: "flex", flexDirection: "column", paddingTop: "4px" }}>
        {MODULE_KEYS.map((k, i) => (
          <RailRow
            key={k}
            name={MODULE_NAME[k]}
            score={score.modules[k].rawScore}
            isWeakest={k === weakest}
            selected={selected === k}
            filled={filled}
            delay={i * 60}
            reduce={reduce}
            onClick={() => onSelect(k)}
          />
        ))}
      </nav>

      <div style={{ flex: 1 }} />

      <Hairline />

      {/* Recommendations */}
      <button
        className="ws-row"
        onClick={() => onSelect("recommendations")}
        style={{
          ...railButtonReset,
          flexDirection: "row", alignItems: "center", justifyContent: "space-between",
          padding: "13px 18px",
          backgroundColor: selected === "recommendations" ? "var(--surface-2)" : "transparent",
        }}
      >
        <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 400, color: "var(--ink-muted)" }}>
          Recommendations
        </span>
        <span style={{
          minWidth: "20px", height: "18px", padding: "0 6px",
          display: "inline-flex", alignItems: "center", justifyContent: "center",
          borderRadius: "9px", backgroundColor: "var(--surface-3)",
          fontFamily: "var(--font-geist-mono)", fontSize: "11px", fontWeight: 500, color: "var(--ink-muted)",
        }}>
          {recCount}
        </span>
      </button>
    </aside>
  );
}

const railButtonReset: CSSProperties = {
  width: "100%", textAlign: "left", border: "none", cursor: "pointer",
  display: "flex", flexDirection: "column", background: "transparent",
  fontFamily: "var(--font-geist-sans)",
};

function RailRow({
  name, score, isWeakest, selected, filled, delay, reduce, onClick,
}: {
  name: string; score: number; isWeakest: boolean; selected: boolean;
  filled: boolean; delay: number; reduce: boolean; onClick: () => void;
}) {
  const barColor = isWeakest ? ACCENT : "var(--ink-muted)";
  const scoreColor = isWeakest ? ACCENT : "var(--ink)";
  return (
    <button
      className="ws-row"
      onClick={onClick}
      style={{
        ...railButtonReset,
        gap: "8px",
        padding: "11px 18px",
        backgroundColor: selected ? "var(--surface-2)" : "transparent",
      }}
    >
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "8px" }}>
        <span style={{ display: "flex", alignItems: "baseline", gap: "7px", minWidth: 0 }}>
          <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 400, color: "var(--ink-muted)", whiteSpace: "nowrap" }}>{name}</span>
          {isWeakest && (
            <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "10px", fontWeight: 500, color: ACCENT, whiteSpace: "nowrap" }}>
              biggest gap
            </span>
          )}
        </span>
        <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "13px", fontWeight: 500, color: scoreColor, fontVariantNumeric: "tabular-nums" }}>
          {Math.round(score)}
        </span>
      </div>
      <div style={{ height: "3px", borderRadius: "2px", backgroundColor: "var(--surface-3)", overflow: "hidden" }}>
        <div style={{
          height: "100%", borderRadius: "2px", backgroundColor: barColor,
          width: filled ? `${Math.max(2, Math.round(score))}%` : "0%",
          transition: reduce ? "none" : `width 600ms cubic-bezier(0.16,1,0.3,1) ${delay}ms`,
        }} />
      </div>
    </button>
  );
}

// ─── Overview panel ───────────────────────────────────────────────────────────

function OverviewPanel({ report, reduce, onSelect }: { report: ReportData; reduce: boolean; onSelect: (s: Selection) => void }) {
  const insight =
    report.analysis.crossSignalInsights?.[0]?.insight ??
    firstSentence(report.analysis.executiveSummary) ??
    "Your cross-signal read is ready below.";

  const recs = [...(report.analysis.recommendations ?? [])].sort((a, b) => a.priority - b.priority).slice(0, 3);

  return (
    <div style={{ height: "100%", padding: "44px 52px", display: "flex", flexDirection: "column", gap: "30px", overflow: "hidden" }}>
      <header>
        <PanelKicker>Overview</PanelKicker>
        <p style={{ margin: "10px 0 0", maxWidth: "560px", fontFamily: "var(--font-geist-sans)", fontSize: "19px", fontWeight: 400, lineHeight: 1.45, letterSpacing: "-0.01em", color: "var(--ink)", textWrap: "pretty" }}>
          {insight}
        </p>
      </header>

      <div style={{ display: "flex", gap: "48px", flex: 1, minHeight: 0, alignItems: "flex-start", paddingTop: "8px" }}>
        {/* Radar */}
        <div style={{ flex: "0 0 380px", height: "340px" }}>
          <OverviewRadar modules={report.score.modules} reduce={reduce} />
        </div>

        {/* Top priorities */}
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "14px" }}>
          <PanelKicker>Top priorities</PanelKicker>
          <div style={{ display: "flex", flexDirection: "column" }}>
            {recs.length === 0 && (
              <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-subtle)" }}>
                Add a Groq key (free) for a ranked action plan.
              </p>
            )}
            {recs.map((r, i) => (
              <button
                key={r.priority + r.action}
                className="ws-row"
                onClick={() => onSelect("recommendations")}
                style={{
                  ...railButtonReset, flexDirection: "row", alignItems: "baseline", gap: "14px",
                  padding: "13px 10px 13px 0", borderTop: i ? "0.5px solid var(--border)" : "none",
                }}
              >
                <span style={{ flexShrink: 0, fontFamily: "var(--font-geist-mono)", fontSize: "12px", fontWeight: 500, color: "var(--ink-subtle)", fontVariantNumeric: "tabular-nums" }}>
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "14px", fontWeight: 400, lineHeight: 1.45, color: "var(--ink)" }}>
                  {r.action}
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function OverviewRadar({ modules, reduce }: { modules: GTMScore["modules"]; reduce: boolean }) {
  const data = MODULE_KEYS.map((k) => ({
    module: MODULE_NAME[k].split(" ")[0],
    score: Math.round(modules[k].rawScore),
    fullMark: 100,
  }));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <RadarChart data={data} margin={{ top: 16, right: 28, bottom: 16, left: 28 }}>
        <PolarGrid stroke="var(--border)" strokeWidth={0.5} />
        <PolarAngleAxis
          dataKey="module"
          tick={{ fontFamily: '"Geist Mono", monospace', fontSize: 10, fill: "var(--ink-subtle)" }}
          tickLine={false}
        />
        <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
        <Radar
          name="Score"
          dataKey="score"
          stroke="var(--ink)"
          strokeWidth={1.5}
          fill="rgba(22,25,29,0.06)"
          dot={{ r: 2.5, fill: "var(--ink)", strokeWidth: 0 }}
          isAnimationActive={!reduce}
          animationBegin={0}
          animationDuration={600}
          animationEasing="ease-out"
        />
      </RadarChart>
    </ResponsiveContainer>
  );
}

// ─── Module detail panel ──────────────────────────────────────────────────────

function ModulePanel({ mkey, report, isWeakest }: { mkey: ModuleKey; report: ReportData; isWeakest: boolean }) {
  const m = report.score.modules[mkey];
  const detail = buildModuleDetail(mkey, report);
  const scoreColor = isWeakest ? ACCENT : "var(--ink)";

  return (
    <div style={{ height: "100%", padding: "44px 52px", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      {/* Header */}
      <header style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "32px" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <PanelKicker>{MODULE_NAME[mkey]}</PanelKicker>
            {isWeakest && (
              <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "11px", fontWeight: 500, color: ACCENT }}>
                biggest gap
              </span>
            )}
          </div>
          <p style={{ margin: "12px 0 0", maxWidth: "460px", fontFamily: "var(--font-geist-sans)", fontSize: "17px", fontWeight: 400, lineHeight: 1.5, color: "var(--ink)", textWrap: "pretty" }}>
            {detail.finding}
          </p>
        </div>
        <div style={{ flexShrink: 0, display: "flex", alignItems: "baseline", gap: "5px" }}>
          <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "40px", fontWeight: 500, lineHeight: 1, letterSpacing: "-0.04em", color: scoreColor, fontVariantNumeric: "tabular-nums" }}>
            {Math.round(m.rawScore)}
          </span>
          <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "13px", color: "var(--ink-subtle)" }}>
            /100 · {m.grade}
          </span>
        </div>
      </header>

      {/* Data table */}
      <div style={{ marginTop: "32px" }}>
        {detail.dataPoints.map((row, i) => (
          <div key={row.label} style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: "16px", padding: "12px 0", borderTop: i === 0 ? "none" : "0.5px solid var(--border)" }}>
            <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 400, color: "var(--ink-muted)" }}>{row.label}</span>
            <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "13px", fontWeight: 500, color: "var(--ink)", fontVariantNumeric: "tabular-nums" }}>{row.value}</span>
          </div>
        ))}
      </div>

      <div style={{ flex: 1 }} />

      {/* Highest-leverage action */}
      <div style={{ borderTop: "0.5px solid var(--border)", paddingTop: "20px", display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "24px" }}>
        <div style={{ minWidth: 0 }}>
          <PanelKicker>Highest-leverage move</PanelKicker>
          <p style={{ margin: "10px 0 0", maxWidth: "520px", fontFamily: "var(--font-geist-sans)", fontSize: "15px", fontWeight: 500, lineHeight: 1.5, color: "var(--ink)" }}>
            {detail.action.title}
          </p>
        </div>
        <CopyTaskButton action={detail.action} />
      </div>
    </div>
  );
}

// ─── Recommendations panel ────────────────────────────────────────────────────

function RecommendationsPanel({ report }: { report: ReportData }) {
  const recs = [...(report.analysis.recommendations ?? [])].sort((a, b) => a.priority - b.priority);

  return (
    <div style={{ height: "100%", padding: "44px 52px", overflowY: "auto" }}>
      <PanelKicker>Recommendations</PanelKicker>
      <p style={{ margin: "10px 0 28px", fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-muted)" }}>
        Ordered by impact to effort. Start at the top.
      </p>

      {recs.length === 0 && (
        <p style={{ fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-subtle)" }}>
          Add a Groq key (it&apos;s free) to generate a ranked action plan.
        </p>
      )}

      <div style={{ display: "flex", flexDirection: "column" }}>
        {recs.map((r, i) => (
          <div key={r.priority + r.action} style={{ display: "flex", gap: "16px", padding: "20px 0", borderTop: i === 0 ? "none" : "0.5px solid var(--border)" }}>
            <span style={{ flexShrink: 0, fontFamily: "var(--font-geist-mono)", fontSize: "12px", fontWeight: 500, color: "var(--ink-subtle)", fontVariantNumeric: "tabular-nums", lineHeight: 1.6 }}>
              {String(i + 1).padStart(2, "0")}
            </span>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "15px", fontWeight: 500, lineHeight: 1.45, color: "var(--ink)" }}>
                {r.action}
              </p>
              {r.expectedImpact && (
                <p style={{ margin: "6px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 400, lineHeight: 1.5, color: "var(--ink-muted)" }}>
                  {r.expectedImpact}
                </p>
              )}
              <div style={{ marginTop: "10px", display: "flex", alignItems: "center", gap: "16px" }}>
                <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)" }}>
                  {effortLabel(r.effort)} · {r.timeline}
                </span>
                <CopyTaskButton action={{ title: r.action, steps: r.howTo }} compact />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Copy as task ─────────────────────────────────────────────────────────────

function CopyTaskButton({ action, compact = false }: { action: { title: string; steps?: string[] }; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    const md = [`- [ ] ${action.title}`, ...(action.steps ?? []).map((s) => `    - ${s}`)].join("\n");
    await navigator.clipboard.writeText(md).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }
  return (
    <button
      onClick={copy}
      className="ws-row"
      style={{
        flexShrink: 0, display: "inline-flex", alignItems: "center", gap: "6px",
        height: compact ? "26px" : "32px", padding: compact ? "0 9px" : "0 12px",
        borderRadius: "7px", border: "0.5px solid var(--border-strong)", backgroundColor: "transparent",
        color: "var(--ink-muted)", fontFamily: "var(--font-geist-sans)", fontSize: compact ? "12px" : "13px", fontWeight: 500,
        cursor: "pointer", whiteSpace: "nowrap", transition: "color 150ms ease-out, border-color 150ms ease-out",
      }}
    >
      {copied ? (
        <>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M2.5 6.2 5 8.5 9.5 3.5" stroke="var(--ink)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          Copied
        </>
      ) : (
        <>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><rect x="3" y="3" width="6.5" height="6.5" rx="1.3" stroke="currentColor" strokeWidth="1.1" /><path d="M2.5 7.2V2.5A1 1 0 0 1 3.5 1.5H7.2" stroke="currentColor" strokeWidth="1.1" /></svg>
          Copy as task
        </>
      )}
    </button>
  );
}

// ─── Top nav (standalone only) ────────────────────────────────────────────────

function TopNav({ reportId, repoFullName, repoUrl }: { reportId: string; repoFullName: string; repoUrl: string }) {
  const [copied, setCopied] = useState(false);
  async function copyLink() {
    const url = `${typeof window !== "undefined" ? window.location.origin : ""}/report/${reportId}`;
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }
  return (
    <nav style={{
      height: "48px", display: "flex", alignItems: "center", justifyContent: "space-between",
      padding: "0 20px", borderBottom: "0.5px solid var(--border)",
      backgroundColor: "rgba(255,255,255,0.8)", backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)",
      position: "sticky", top: 0, zIndex: 10,
    }}>
      <Link href="/" style={{ display: "flex", alignItems: "center", gap: "6px", fontFamily: "var(--font-geist-mono)", fontSize: "13px", fontWeight: 500, color: "var(--ink-muted)", textDecoration: "none" }}>
        <span style={{ color: "var(--ink-subtle)", fontSize: "11px" }}>←</span>
        DevSignal
      </Link>
      <button
        onClick={copyLink}
        style={{
          display: "inline-flex", alignItems: "center", gap: "6px", height: "30px", padding: "0 12px",
          borderRadius: "7px", border: "0.5px solid var(--border-strong)", backgroundColor: "transparent",
          color: "var(--ink-muted)", fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500, cursor: "pointer",
          transition: "color 150ms ease-out, border-color 150ms ease-out",
        }}
      >
        {copied ? "Link copied" : "Copy link"}
      </button>
    </nav>
  );
}

// ─── Small UI atoms ───────────────────────────────────────────────────────────

function PanelKicker({ children }: { children: ReactNode }) {
  return (
    <span style={{ fontSize: "11px", fontWeight: 500, color: "var(--ink-subtle)" }}>
      {children}
    </span>
  );
}

function Hairline() {
  return <div style={{ height: "0.5px", backgroundColor: "var(--border)", margin: "0 18px" }} />;
}

function GitHubMark() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="var(--ink-muted)" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path d="M8 0C3.58 0 0 3.58 0 8a8 8 0 0 0 5.47 7.59c.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.4 7.4 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}

// ─── Module detail builders ───────────────────────────────────────────────────

interface ModuleDetail {
  finding: string;
  dataPoints: { label: string; value: string }[];
  action: { title: string; steps?: string[] };
}

const FALLBACK_ACTION: Record<ModuleKey, { title: string; steps: string[] }> = {
  github: {
    title: "Add a CONTRIBUTING guide and tag good-first-issues to turn stars into contributors.",
    steps: ["Write CONTRIBUTING.md with setup + PR steps", "Label 8–10 good-first-issues", "Link both from the README header"],
  },
  community: {
    title: "Answer the top unanswered Stack Overflow questions and seed one launch thread.",
    steps: ["Reply to the 5 highest-traffic unanswered questions", "Cross-link each answer to your docs", "Post a Show HN with a concrete demo"],
  },
  content: {
    title: "Publish three how-to posts targeting your highest-intent keywords.",
    steps: ["Pick 3 'how to <use-case>' queries", "Write a focused tutorial for each", "Syndicate to Dev.to and your blog"],
  },
  packages: {
    title: "Put install + a 60-second quick-start at the very top of the README so trials convert.",
    steps: ["Add a copy-paste install block", "Show one runnable example", "Link to the full quick-start"],
  },
  search: {
    title: "Publish a 'best <category> tools' comparison page to rank for buyer-intent search.",
    steps: ["List yourself and 4 alternatives honestly", "Target the 'best <category>' query", "Add a comparison table + when-to-use"],
  },
};

const MATCH_KEYWORDS: Record<ModuleKey, string[]> = {
  github:    ["contribut", "good-first", "good first", "readme", "issue", "maintainer"],
  community: ["stack overflow", "hacker news", "community", "discord", "forum", "reddit", "question", "show hn"],
  content:   ["blog", "tutorial", "youtube", "article", "content", "how-to", "how to", " post"],
  packages:  ["download", "npm", "package", "install", "quick-start", "quickstart", "adopt"],
  search:    ["search", "rank", "seo", "comparison", " vs ", "best ", "keyword", "alternative", "listicle", "page one"],
};

function pickAction(mkey: ModuleKey, recs: Recommendation[]): { title: string; steps?: string[] } {
  const kws = MATCH_KEYWORDS[mkey];
  const match = [...recs]
    .sort((a, b) => a.priority - b.priority)
    .find((r) => kws.some((kw) => r.action.toLowerCase().includes(kw)));
  if (match) return { title: match.action, steps: match.howTo };
  return FALLBACK_ACTION[mkey];
}

function buildModuleDetail(mkey: ModuleKey, report: ReportData): ModuleDetail {
  const recs = report.analysis.recommendations ?? [];
  const action = pickAction(mkey, recs);

  if (mkey === "github") {
    const g = report.githubData; const repo = g.repo; const d = g.derived;
    return {
      finding: `${fmt(repo.stars)} stars and ${d.contributorCount} contributors, with ${Math.round(d.communityCommitPct)}% of commits coming from outside the core team.`,
      dataPoints: [
        { label: "Stars", value: fmt(repo.stars) },
        { label: "Forks", value: fmt(repo.forks) },
        { label: "Contributors", value: String(d.contributorCount) },
        { label: "Community commits", value: `${Math.round(d.communityCommitPct)}%` },
        { label: "Median PR merge", value: d.medianPrMergeTimeHours != null ? `${Math.round(d.medianPrMergeTimeHours)}h` : "—" },
        { label: "Open issues", value: fmt(repo.openIssues) },
      ],
      action,
    };
  }

  if (mkey === "community") {
    const c = report.communityData;
    const so = c.stackoverflow.derived;
    return {
      finding: `${c.hackernews.recentStoryCount} Hacker News stories in 90 days and ${fmt(so.totalQuestions)} Stack Overflow questions, ${so.answerRate}% of them answered.`,
      dataPoints: [
        { label: "HN stories (90d)", value: String(c.hackernews.recentStoryCount) },
        { label: "Avg HN points", value: String(c.hackernews.avgPoints) },
        { label: "Stack Overflow questions", value: fmt(so.totalQuestions) },
        { label: "Answer rate", value: `${so.answerRate}%` },
        { label: "Dev.to articles", value: String(c.devto.derived.totalArticles) },
        { label: "Cross-repo mentions", value: String(report.githubData.crossRepoMentions.length) },
      ],
      action,
    };
  }

  if (mkey === "content") {
    const ct = report.contentData;
    const blogTotal = Object.values(ct.blogs.derived.totalByPlatform).reduce((s, n) => s + (n as number), 0);
    return {
      finding: `${ct.youtube.derived.totalVideos} tutorials, ${blogTotal} blog and newsletter posts, and ${report.communityData.devto.derived.totalArticles} Dev.to articles cover the tool.`,
      dataPoints: [
        { label: "YouTube tutorials", value: String(ct.youtube.derived.totalVideos) },
        { label: "YouTube views", value: fmt(ct.youtube.derived.totalViews) },
        { label: "Blog & newsletter posts", value: String(blogTotal) },
        { label: "Dev.to articles", value: String(report.communityData.devto.derived.totalArticles) },
        { label: "Docs on site", value: report.websiteAssessment?.accessible ? (report.websiteAssessment.hasDocumentation ? "Yes" : "No") : "—" },
      ],
      action,
    };
  }

  if (mkey === "packages") {
    const p = report.packagesData;
    if (p.npm.enabled) {
      return {
        finding: `${fmt(p.npm.weeklyDownloads)} weekly npm downloads, with ${fmt(p.libraries.dependentsCount)} packages depending on it.`,
        dataPoints: [
          { label: "Weekly downloads", value: fmt(p.npm.weeklyDownloads) },
          { label: "Monthly downloads", value: fmt(p.npm.monthlyDownloads) },
          { label: "Dependent packages", value: fmt(p.libraries.dependentsCount) },
          { label: "Sourcerank", value: `${p.libraries.sourcerank}/30` },
          { label: "Latest version", value: p.npm.latestVersion ?? "—" },
        ],
        action,
      };
    }
    if (p.pypi.enabled) {
      return {
        finding: `${fmt(p.pypi.lastWeek)} downloads last week on PyPI, ${p.pypi.python3Share}% of them on Python 3.`,
        dataPoints: [
          { label: "Last week", value: fmt(p.pypi.lastWeek) },
          { label: "Last month", value: fmt(p.pypi.lastMonth) },
          { label: "Python 3 share", value: `${p.pypi.python3Share}%` },
          { label: "Dependent packages", value: fmt(p.libraries.dependentsCount) },
          { label: "Latest version", value: p.pypi.latestVersion ?? "—" },
        ],
        action,
      };
    }
    return {
      finding: "No package was detected on npm or PyPI, so real-world install adoption can't be measured yet.",
      dataPoints: [
        { label: "npm package", value: "none detected" },
        { label: "PyPI package", value: "none detected" },
      ],
      action,
    };
  }

  // search
  const s = report.searchData;
  if (!s.enabled) {
    return {
      finding: "Search visibility isn't measured yet — add a Serper key to see where you rank when buyers search.",
      dataPoints: [
        { label: "Search measurement", value: "needs Serper key" },
        { label: "Docs on site", value: report.websiteAssessment?.accessible ? (report.websiteAssessment.hasDocumentation ? "Yes" : "No") : "—" },
      ],
      action,
    };
  }
  const d = s.derived;
  return {
    finding: d.primaryKeywordRank != null
      ? `Ranks #${d.primaryKeywordRank} for your primary keyword${d.appearsInBestOfLists ? `, and appears in ${d.bestOfListCount} "best of" lists` : ""}.`
      : `Doesn't rank for buyer-intent queries yet — invisible at the moment developers start comparing tools.`,
    dataPoints: [
      { label: "Primary keyword rank", value: d.primaryKeywordRank != null ? `#${d.primaryKeywordRank}` : "Not found" },
      { label: "\"Best of\" lists", value: d.appearsInBestOfLists ? `Yes (${d.bestOfListCount})` : "No" },
      { label: "\"vs\" comparisons", value: d.appearsInVsComparisons ? "Found" : "Not found" },
      { label: "How-to content", value: d.hasHowToContent ? "Found" : "Not found" },
      { label: "Docs on site", value: report.websiteAssessment?.accessible ? (report.websiteAssessment.hasDocumentation ? "Yes" : "No") : "—" },
    ],
    action,
  };
}

// ─── Misc helpers ─────────────────────────────────────────────────────────────

function firstSentence(text: string | undefined): string | null {
  if (!text) return null;
  const m = text.match(/^.*?[.!?](\s|$)/);
  return (m ? m[0] : text).trim();
}

function effortLabel(effort: string): string {
  if (effort === "low") return "Low effort";
  if (effort === "high") return "High effort";
  return "Medium effort";
}
