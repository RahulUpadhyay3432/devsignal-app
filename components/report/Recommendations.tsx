"use client";

// Prioritized GTM actions as premium cards. P1 is the loudest (filled blue
// number, brighter border); emphasis steps down by priority so the eye lands on
// what matters first. Each card opens to concrete execution steps.

import { useState } from "react";
import type { Recommendation, RecommendationEffort } from "@/lib/types";

const EFFORT: Record<RecommendationEffort, { label: string; color: string; bg: string }> = {
  low:    { label: "Low effort",    color: "var(--success)", bg: "var(--success-muted)" },
  medium: { label: "Medium effort", color: "var(--warning)", bg: "var(--warning-muted)" },
  high:   { label: "High effort",   color: "var(--danger)",  bg: "var(--danger-muted)" },
};

// Priority emphasis ramp: P1 filled + accent border, P2 accent number, P3+ quiet.
function priorityStyle(priority: number) {
  if (priority <= 1) return { num: "#fff", numBg: "var(--blue)", border: "var(--blue-border)", ring: true };
  if (priority === 2) return { num: "var(--blue)", numBg: "var(--blue-muted)", border: "var(--border)", ring: false };
  return { num: "var(--ink-muted)", numBg: "var(--surface-3)", border: "var(--border)", ring: false };
}

export function Recommendations({ recommendations }: { recommendations: Recommendation[] }) {
  const sorted = [...recommendations].sort((a, b) => a.priority - b.priority);
  if (sorted.length === 0) return null;

  return (
    <section style={{
      borderRadius: "12px", border: "1px solid var(--border)", backgroundColor: "var(--surface-1)",
      boxShadow: "var(--shadow-card)",
      overflow: "hidden", animation: "card-enter 200ms ease-out forwards", animationDelay: "440ms", opacity: 0,
    }}>
      <div style={{ padding: "20px 24px 4px" }}>
        <h2 style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "18px", fontWeight: 600, letterSpacing: "-0.03em", color: "var(--ink)" }}>
          Your GTM action plan
        </h2>
        <p style={{ margin: "5px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-muted)" }}>
          Ordered by impact-to-effort. Start at the top.
        </p>
      </div>

      <div style={{ padding: "16px 24px 22px", display: "flex", flexDirection: "column", gap: "12px" }}>
        {sorted.map((rec, i) => (
          <RecCard key={rec.priority + rec.action} rec={rec} index={i} />
        ))}
      </div>
    </section>
  );
}

function RecCard({ rec, index }: { rec: Recommendation; index: number }) {
  const [open, setOpen] = useState(false);
  const pr = priorityStyle(rec.priority);
  const effort = EFFORT[rec.effort] ?? EFFORT.medium;
  const hasSteps = (rec.howTo?.length ?? 0) > 0;

  return (
    <div style={{
      borderRadius: "8px",
      border: `1px solid ${pr.border}`,
      backgroundColor: rec.priority <= 1 ? "var(--surface-2)" : "var(--surface-1)",
      overflow: "hidden",
      animation: "card-enter 220ms ease-out both",
      animationDelay: `${480 + index * 55}ms`,
    }}>
      <div style={{ display: "flex", gap: "14px", padding: "16px 18px", alignItems: "flex-start" }}>
        {/* Priority number */}
        <div style={{
          flexShrink: 0, width: "30px", height: "30px", borderRadius: "8px",
          backgroundColor: pr.numBg, color: pr.num,
          display: "flex", alignItems: "center", justifyContent: "center",
          fontFamily: "var(--font-geist-mono)", fontSize: "13px", fontWeight: 600,
          boxShadow: pr.ring ? "0 0 0 3px var(--blue-muted)" : "none",
        }}>
          P{rec.priority}
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          {/* Action title */}
          <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "15px", fontWeight: 600, color: "var(--ink)", letterSpacing: "-0.01em", lineHeight: 1.4 }}>
            {rec.action}
          </p>

          {/* Impact — quote-styled rationale */}
          {rec.expectedImpact && (
            <p style={{
              margin: "8px 0 0", paddingLeft: "12px",
              borderLeft: "2px solid var(--border-strong)",
              fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontStyle: "italic",
              color: "var(--ink-muted)", lineHeight: 1.55,
            }}>
              {rec.expectedImpact}
            </p>
          )}

          {/* Pills */}
          <div style={{ display: "flex", alignItems: "center", gap: "6px", marginTop: "12px", flexWrap: "wrap" }}>
            <Pill color={effort.color} bg={effort.bg}>{effort.label}</Pill>
            <Pill color="var(--ink-muted)" bg="var(--surface-3)">{rec.timeline}</Pill>
            {hasSteps && (
              <button
                onClick={() => setOpen((v) => !v)}
                aria-expanded={open}
                style={{
                  marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: "5px",
                  height: "24px", padding: "0 9px", borderRadius: "5px",
                  border: "1px solid var(--border-strong)", backgroundColor: "transparent",
                  color: "var(--ink-muted)", fontFamily: "var(--font-geist-sans)", fontSize: "12px", fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                How to execute
                <svg width="11" height="11" viewBox="0 0 12 12" fill="none" style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform 200ms ease-out" }}>
                  <path d="M2 4.5 6 8.5l4-4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* How to execute — smooth height reveal */}
      {hasSteps && (
        <div style={{ display: "grid", gridTemplateRows: open ? "1fr" : "0fr", transition: "grid-template-rows 240ms cubic-bezier(0.16,1,0.3,1)" }}>
          <div style={{ overflow: "hidden", minHeight: 0 }}>
            <div style={{ padding: "0 18px 16px 62px" }}>
              <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "8px" }}>
                {rec.howTo!.map((step, i) => (
                  <li key={i} style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
                    <span style={{
                      flexShrink: 0, marginTop: "1px", width: "18px", height: "18px", borderRadius: "5px",
                      backgroundColor: "var(--surface-3)", color: "var(--ink-subtle)",
                      display: "flex", alignItems: "center", justifyContent: "center",
                      fontFamily: "var(--font-geist-mono)", fontSize: "10px", fontWeight: 600,
                    }}>
                      {i + 1}
                    </span>
                    <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.55 }}>
                      {step}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Pill({ children, color, bg }: { children: React.ReactNode; color: string; bg: string }) {
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", height: "22px", padding: "0 8px",
      borderRadius: "5px", backgroundColor: bg, color,
      fontFamily: "var(--font-geist-mono)", fontSize: "11px", fontWeight: 500, letterSpacing: "-0.01em",
    }}>
      {children}
    </span>
  );
}
