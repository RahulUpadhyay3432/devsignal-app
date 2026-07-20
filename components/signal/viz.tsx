"use client";

// Shared cockpit VISUALIZATION primitives. The design principle (Attio-north-star):
// color lives in the DATA (badges, bars, charts), chrome stays calm. Everything here
// is real-data-or-absent: a component renders nothing rather than fabricate a value.
// Built from the existing tokens + keyframes (bar-grow / ds-check-in / ds-row-in /
// spin-slow / shimmer). No Tailwind, no em-dashes, mono for numbers, reduced-motion
// respected via the ds-* utility classes in globals.css.

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { tierFor as computeTier, type TierKey } from "@/lib/signal/scoring";
import type { FitBand } from "@/lib/signal/types";

const MONO = "var(--font-geist-mono)";

function prefersReduced(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Count-up ticker for a number (metric cards, scores). Eases 0 -> value on mount /
// value change; instant under prefers-reduced-motion. Tabular-nums so it never jitters.
export function Ticker({ value, duration = 750, style }: { value: number; duration?: number; style?: CSSProperties }) {
  const [n, setN] = useState(0);
  // Track the currently-displayed number so a value change (e.g. a rescan 7 -> 5) eases
  // from what is on screen, not from 0. First mount eases 0 -> value.
  const nRef = useRef(0);
  useEffect(() => {
    const from = nRef.current;
    if (prefersReduced() || from === value) { nRef.current = value; setN(value); return; }
    let raf = 0;
    const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const cur = Math.round(from + (value - from) * eased);
      nRef.current = cur;
      setN(cur);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <span style={{ fontVariantNumeric: "tabular-nums", ...style }}>{n}</span>;
}

// One tone vocabulary across every primitive. `soft` = tinted chip (colored text on a
// tint), `solid` = the saturated fill for bars + legend dots.
export type Tone = "accent" | "good" | "amber" | "bad" | "neutral";

const SOFT: Record<Tone, { fg: string; bg: string; bd: string }> = {
  accent:  { fg: "var(--blue)",      bg: "var(--blue-muted)",    bd: "var(--blue-border)" },
  good:    { fg: "var(--good)",      bg: "var(--good-tint)",     bd: "var(--good-line)" },
  amber:   { fg: "var(--warning)",   bg: "var(--warning-muted)", bd: "var(--warning-line)" },
  bad:     { fg: "var(--danger)",    bg: "var(--danger-muted)",  bd: "var(--danger-line)" },
  neutral: { fg: "var(--ink-muted)", bg: "var(--surface-3)",     bd: "var(--border)" },
};

const SOLID: Record<Tone, string> = {
  accent:  "var(--blue)",
  good:    "var(--good)",
  amber:   "var(--warning)",
  bad:     "var(--danger)",
  neutral: "var(--ink-subtle)",
};

export function toneSolid(tone: Tone): string {
  return SOLID[tone];
}

/* ─── Badge / Grade ─────────────────────────────────────────────────────────────
   ONE colored-grade pill, replacing the ad-hoc TierPill / FitChip / FacetChip /
   LikelihoodChip re-declared across the cockpit. `solid` renders the saturated
   accent (the "Act now" call). */
export function Badge({
  tone = "neutral", label, icon, solid = false, size = "md", title, style,
}: {
  tone?: Tone;
  label: ReactNode;
  icon?: string;
  solid?: boolean;
  size?: "sm" | "md";
  title?: string;
  style?: CSSProperties;
}) {
  const t = SOFT[tone];
  const fg = solid ? "#fff" : t.fg;
  const bg = solid ? "var(--blue)" : t.bg;
  const bd = solid ? "var(--blue)" : t.bd;
  return (
    <span
      title={title}
      style={{
        display: "inline-flex", alignItems: "center", gap: "5px", whiteSpace: "nowrap",
        fontSize: size === "sm" ? "10.5px" : "11px", fontWeight: 700,
        padding: size === "sm" ? "2px 8px" : "3px 10px", borderRadius: "999px",
        backgroundColor: bg, color: fg, border: `1px solid ${bd}`,
        ...style,
      }}
    >
      {icon && <i className={icon} style={{ fontSize: size === "sm" ? "10px" : "11px" }} aria-hidden />}
      {label}
    </span>
  );
}

// The quadrant -> tier mapping, centralized so thresholds never drift across surfaces.
// Delegates to the pure tierFor (lib/signal/scoring) so signal AND fit decide the label:
// a high-signal/no-fit account reads "Watch", not "Act now". Backward compatible: a bare
// number is treated as signal-only (an unknown-fit row, never penalized).
const TIER_STYLE: Record<TierKey, { tone: Tone; label: string; solid: boolean; icon?: string }> = {
  act: { tone: "accent", label: "Act now", solid: true, icon: "ph-fill ph-lightning" },
  heating: { tone: "amber", label: "Heating up", solid: false },
  watch: { tone: "neutral", label: "Watch", solid: false },
};

export interface TierInput {
  signalScore?: number | null;
  score?: number | null;
  conviction?: number | null;   // signal feeds pass this as the signal magnitude
  fitScore?: number | null;
  fitBand?: FitBand | null;
}

export function tierOf(a: number | TierInput): { tone: Tone; label: string; solid: boolean; icon?: string } {
  const input: TierInput = typeof a === "number" ? { signalScore: a } : a;
  const signalScore = input.signalScore ?? input.conviction ?? input.score ?? 0;
  return TIER_STYLE[computeTier({ signalScore, fitScore: input.fitScore, fitBand: input.fitBand ?? undefined })];
}

export function TierBadge({ size = "md", ...rest }: TierInput & { size?: "sm" | "md" }) {
  const t = tierOf(rest);
  return <Badge tone={t.tone} label={t.label} icon={t.icon} solid={t.solid} size={size} />;
}

export function FitBadge({ band, size = "sm" }: { band: "strong" | "weak" | "none"; size?: "sm" | "md" }) {
  const tone: Tone = band === "strong" ? "accent" : band === "none" ? "amber" : "neutral";
  return <Badge tone={tone} label={`${band} fit`} size={size} style={{ textTransform: "capitalize" }} />;
}

export function LikelihoodBadge({ likelihood, size = "sm" }: { likelihood: "high" | "medium" | "low"; size?: "sm" | "md" }) {
  const tone: Tone = likelihood === "high" ? "good" : likelihood === "medium" ? "amber" : "neutral";
  return <Badge tone={tone} label={likelihood} size={size} style={{ textTransform: "capitalize" }} />;
}

/* ─── SegmentBar ────────────────────────────────────────────────────────────────
   A segmented proportion bar + legend (generalizes the 12-seg ConvictionBar). One
   glanceable "what happened to your list / pipeline": Verified / Filtered / Unknown.
   Segments animate in via the ds-bar-grow utility (reduced-motion safe). */
export interface Segment { value: number; tone: Tone; label: string }

export function SegmentBar({
  segments, height = 10, radius = 6, showLegend = true, animate = true, style,
}: {
  segments: Segment[];
  height?: number;
  radius?: number;
  showLegend?: boolean;
  animate?: boolean;
  style?: CSSProperties;
}) {
  const shown = segments.filter((s) => s.value > 0);
  const total = segments.reduce((s, x) => s + x.value, 0);
  return (
    <div style={style}>
      <div style={{
        display: "flex", width: "100%", height, gap: "2px",
        borderRadius: radius, overflow: "hidden", backgroundColor: "var(--surface-3)",
      }}>
        {shown.map((s, i) => (
          <div
            key={i}
            title={`${s.label}: ${s.value}`}
            className={animate ? "ds-bar-grow" : undefined}
            style={{ flex: s.value, backgroundColor: SOLID[s.tone], animationDelay: `${i * 70}ms` }}
          />
        ))}
      </div>
      {showLegend && total > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "8px 16px", marginTop: "11px" }}>
          {shown.map((s, i) => (
            <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "var(--ink-muted)" }}>
              <span style={{ width: "9px", height: "9px", borderRadius: "3px", backgroundColor: SOLID[s.tone], flexShrink: 0 }} />
              <span style={{ fontWeight: 600, color: "var(--ink)" }}>{s.label}</span>
              <span style={{ fontFamily: MONO, fontWeight: 700, color: "var(--ink)", fontVariantNumeric: "tabular-nums" }}>{s.value}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─── RunPanel ──────────────────────────────────────────────────────────────────
   The live "show the work" panel (Linear / Vanta agent). Presentational only: the
   caller drives step statuses (pending -> running -> done), so scan / import /
   analyst / chat can each stage it their own way. Only ever fed REAL steps, real
   counts, real timing. */
export type StepStatus = "pending" | "running" | "done";
export interface RunStep { label: string; status: StepStatus; detail?: string }

export function RunPanel({
  steps, title = "Working", footer, style,
}: {
  steps: RunStep[];
  title?: string;
  footer?: ReactNode;
  style?: CSSProperties;
}) {
  return (
    <div style={{
      border: "1px solid var(--border)", borderRadius: "12px",
      backgroundColor: "var(--surface-1)", padding: "15px 17px", ...style,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: "7px", marginBottom: "13px" }}>
        <i className="ph-fill ph-shield-check" style={{ fontSize: "14px", color: "var(--blue)" }} aria-hidden />
        <span style={{ fontSize: "10.5px", fontWeight: 700, color: "var(--ink-subtle)" }}>{title}</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        {steps.map((s, i) => <StepRow key={i} step={s} />)}
      </div>
      {footer && (
        <div style={{ marginTop: "13px", paddingTop: "11px", borderTop: "1px solid var(--border-subtle)", fontFamily: MONO, fontSize: "11px", color: "var(--ink-subtle)" }}>
          {footer}
        </div>
      )}
    </div>
  );
}

function StepRow({ step }: { step: RunStep }) {
  const { status, label, detail } = step;
  const pending = status === "pending";
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: "10px", opacity: pending ? 0.45 : 1, transition: "opacity 220ms ease-out" }}>
      <span style={{ width: "16px", height: "16px", flexShrink: 0, marginTop: "1px", display: "flex", alignItems: "center", justifyContent: "center" }}>
        {status === "done" ? (
          <i className="ph-fill ph-check-circle ds-check-in" style={{ fontSize: "15px", color: "var(--good)" }} aria-hidden />
        ) : status === "running" ? (
          <i className="ph ph-spinner-gap ds-spin" style={{ fontSize: "14px", color: "var(--blue)" }} aria-hidden />
        ) : (
          <i className="ph ph-circle" style={{ fontSize: "13px", color: "var(--ink-placeholder)" }} aria-hidden />
        )}
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <span style={{ fontSize: "13.5px", fontWeight: pending ? 500 : 600, color: pending ? "var(--ink-muted)" : "var(--ink)" }}>{label}</span>
        {detail && <span style={{ marginLeft: "8px", fontFamily: MONO, fontSize: "11.5px", color: "var(--ink-subtle)" }}>{detail}</span>}
      </div>
    </div>
  );
}

/* ─── Thinking ──────────────────────────────────────────────────────────────────
   The Attio "AI is thinking" inline cell state: a calm shimmer where a value is
   still being computed, never a fake placeholder number. */
export function Thinking({ w = 64, h = 11 }: { w?: number | string; h?: number }) {
  return <span className="ds-skeleton" style={{ display: "inline-block", width: w, height: h, borderRadius: "6px", verticalAlign: "middle" }} aria-hidden />;
}

/* ─── Delta / MiniBar / Sparkline ───────────────────────────────────────────────
   Small numeric-context primitives for the metric cards + the honest charts. */
export function Delta({ value, suffix = "" }: { value: number; suffix?: string }) {
  if (!value) return null;
  const up = value > 0;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "2px", fontSize: "11.5px", fontWeight: 700, fontFamily: MONO, color: up ? "var(--good)" : "var(--danger)", fontVariantNumeric: "tabular-nums" }}>
      <i className={`ph ${up ? "ph-arrow-up" : "ph-arrow-down"}`} style={{ fontSize: "10px" }} aria-hidden />
      {Math.abs(value)}{suffix}
    </span>
  );
}

export function MiniBar({ value, max = 100, tone = "accent", height = 4 }: { value: number; max?: number; tone?: Tone; height?: number }) {
  const pct = Math.max(0, Math.min(100, (value / (max || 1)) * 100));
  return (
    <div style={{ width: "100%", height, borderRadius: "999px", backgroundColor: "var(--surface-3)", overflow: "hidden" }}>
      <div className="ds-bar-grow" style={{ width: `${pct}%`, height: "100%", backgroundColor: SOLID[tone], borderRadius: "999px" }} />
    </div>
  );
}

// Pure-SVG sparkline. Real-data-or-absent: needs >= 2 points or it renders nothing.
export function Sparkline({ points, w = 120, h = 32, tone = "accent" }: { points: number[]; w?: number; h?: number; tone?: Tone }) {
  if (!points || points.length < 2) return null;
  const max = Math.max(...points, 1);
  const min = Math.min(...points, 0);
  const range = max - min || 1;
  const step = w / (points.length - 1);
  const coords = points.map((p, i) => [i * step, h - ((p - min) / range) * (h - 2) - 1] as const);
  const line = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(" ");
  const area = `${line} L${w},${h} L0,${h} Z`;
  const color = SOLID[tone];
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: "block", overflow: "visible" }} aria-hidden>
      <path d={area} fill={color} opacity={0.1} />
      <path d={line} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

// Vertical mini bar chart (e.g. signals over time), real-data-or-absent.
export function MiniBars({ values, w = 140, h = 40, tone = "accent", labels }: { values: number[]; w?: number; h?: number; tone?: Tone; labels?: string[] }) {
  if (!values || values.length === 0) return null;
  const max = Math.max(...values, 1);
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: "3px", width: w, height: h }}>
      {values.map((v, i) => (
        <div key={i} title={labels?.[i] ? `${labels[i]}: ${v}` : String(v)} style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "flex-end", height: "100%" }}>
          <div className="ds-bar-grow-y" style={{ height: `${Math.max(3, (v / max) * 100)}%`, backgroundColor: v > 0 ? SOLID[tone] : "var(--surface-3)", borderRadius: "2px", animationDelay: `${i * 30}ms` }} />
        </div>
      ))}
    </div>
  );
}
