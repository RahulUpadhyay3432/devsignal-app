"use client";

// Playbook — the founder's GTM coaching surface. Two tools: (1) DIAGNOSE, a deterministic
// metrics calculator (enter your numbers, get CAC / LTV:CAC / payback / GRR / NRR / Rule of
// 40 / runway with the classic traps flagged and a stage-aware verdict, pure math, no LLM,
// pre-filled from what we already know about you); (2) FRAMEWORKS, a browsable library of
// GTM reasoning tools + tactics. Honest by construction: the calculator never fabricates a
// number, it says what to enter to compute what is missing. No em-dashes.

import { useEffect, useMemo, useState } from "react";
import { CockpitNav } from "./CockpitNav";
import { SectionGuide } from "./SectionGuide";
import { GTM_FRAMEWORKS_DATA, FRAMEWORK_CATEGORY_LABEL, type FrameworkCategory } from "@/lib/knowledge/gtm-frameworks";
import { diagnoseMetrics, type MetricInputs, type MetricVerdict } from "@/lib/knowledge/gtm-metrics";

const MONO = "var(--font-geist-mono)";
type Nav = "companion" | "accounts" | "ask" | "signals" | "competitor-signals" | "integrations" | "import" | "agent" | "playbook" | "customers" | "settings";

const VERDICT_STYLE: Record<MetricVerdict, { fg: string; bg: string; bd: string; label: string }> = {
  good: { fg: "var(--good)", bg: "var(--good-tint)", bd: "var(--good-line)", label: "healthy" },
  watch: { fg: "var(--warning)", bg: "var(--warning-muted)", bd: "var(--warning)", label: "watch" },
  bad: { fg: "var(--danger)", bg: "var(--danger-muted)", bd: "var(--danger-line)", label: "fix" },
  info: { fg: "var(--ink-muted)", bg: "var(--surface-3)", bd: "var(--border)", label: "" },
};

const FIELD_GROUPS: { title: string; fields: { key: keyof MetricInputs; label: string; hint?: string }[] }[] = [
  { title: "Acquisition economics", fields: [
    { key: "sAndM", label: "S&M spend" }, { key: "newCustomers", label: "New customers" },
    { key: "arpa", label: "ARPA (annual)" }, { key: "grossMarginPct", label: "Gross margin", hint: "%" },
    { key: "churnPct", label: "Annual churn", hint: "%" },
  ] },
  { title: "Retention (GRR / NRR)", fields: [
    { key: "startMrr", label: "Start MRR" }, { key: "churnedMrr", label: "Churned MRR" },
    { key: "contractionMrr", label: "Contraction MRR" }, { key: "expansionMrr", label: "Expansion MRR" },
  ] },
  { title: "Efficiency (Rule of 40)", fields: [
    { key: "growthPct", label: "YoY growth", hint: "%" }, { key: "marginPct", label: "FCF / op margin", hint: "%" },
  ] },
  { title: "Runway", fields: [
    { key: "cash", label: "Cash in bank" }, { key: "grossBurn", label: "Monthly gross burn" },
    { key: "monthlyRevenue", label: "Monthly revenue" }, { key: "monthlyGrowthPct", label: "Monthly growth", hint: "%" },
  ] },
];

export function PlaybookView({ accessToken, email, onNavigate }: { accessToken: string; email: string; onNavigate: (tab: Nav) => void; }) {
  const [tab, setTab] = useState<"diagnose" | "frameworks">("diagnose");
  return (
    <div style={{ backgroundColor: "var(--surface-2)", minHeight: "100vh" }}>
      <div style={{ display: "flex", alignItems: "stretch" }}>
        <CockpitNav active="playbook" email={email} onNavigate={onNavigate} />
        <main style={{ flex: 1, minWidth: 0, backgroundColor: "var(--surface-1)", padding: "40px max(24px, 3vw) 80px" }}>
          <div style={{ maxWidth: "960px", margin: "0 auto", animation: "rise .26s cubic-bezier(0.16, 1, 0.3, 1) both" }}>
            <div style={{ marginBottom: "8px", display: "flex", alignItems: "center", gap: "9px" }}>
              <span style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--blue)" }}>Playbook</span>
            </div>
            <h1 style={{ margin: "0 0 8px", fontFamily: "var(--font-display, var(--font-geist-sans))", fontSize: "26px", fontWeight: 800, letterSpacing: "-0.02em", color: "var(--ink)" }}>
              Diagnose your numbers. Reason with the frameworks.
            </h1>
            <p style={{ margin: "0 0 22px", fontSize: "14.5px", color: "var(--ink-muted)", lineHeight: 1.6, maxWidth: "640px" }}>
              Enter your metrics for an honest, computed read with the classic traps flagged, or browse the GTM
              frameworks + tactics your read and chat already reason from.
            </p>

            <SectionGuide
              id="playbook"
              title="How to use the Playbook"
              hue="var(--hue-amber)"
              steps={[
                "Diagnose: type in whatever numbers you have. It computes your ratios exactly and flags the classic traps, nothing is stored.",
                "Frameworks: browse the GTM plays and metric traps the tool reasons from, filterable by topic.",
                "Everything here is the same judgment your chat and read already use, just laid out for you.",
              ]}
            />

            {/* Toggle */}
            <div style={{ display: "inline-flex", gap: "3px", padding: "3px", borderRadius: "11px", border: "1px solid var(--border)", backgroundColor: "var(--surface-2)", marginBottom: "24px" }}>
              <Toggle active={tab === "diagnose"} onClick={() => setTab("diagnose")} icon="ph-calculator" label="Diagnose" />
              <Toggle active={tab === "frameworks"} onClick={() => setTab("frameworks")} icon="ph-books" label="Frameworks" />
            </div>

            {tab === "diagnose" ? <Diagnose accessToken={accessToken} /> : <Frameworks />}
          </div>
        </main>
      </div>
    </div>
  );
}

function Toggle({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: string; label: string }) {
  return (
    <button onClick={onClick} style={{
      display: "inline-flex", alignItems: "center", gap: "7px", padding: "8px 15px", borderRadius: "9px", border: "none", cursor: "pointer",
      backgroundColor: active ? "var(--surface-1)" : "transparent", color: active ? "var(--ink)" : "var(--ink-muted)",
      fontFamily: "var(--font-geist-sans)", fontSize: "13.5px", fontWeight: 600, boxShadow: active ? "0 1px 2px rgba(0,0,0,.05)" : "none",
    }}>
      <i className={`ph${active ? "-fill" : ""} ${icon}`} style={{ fontSize: "15px", color: active ? "var(--blue)" : "var(--ink-subtle)" }} aria-hidden="true" /> {label}
    </button>
  );
}

// ─── Diagnose (the deterministic metrics calculator) ─────────────────────────────

function Diagnose({ accessToken }: { accessToken: string }) {
  const [inputs, setInputs] = useState<MetricInputs>({});
  const [stage, setStage] = useState<string | undefined>(undefined);
  const [touched, setTouched] = useState(false);

  // Pre-fill from what we already know (mem.metrics + funding stage). Honest partial fill.
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/signal/context", { headers: { Authorization: `Bearer ${accessToken}` } }).catch(() => null);
        if (!res || !res.ok) return;
        const d = await res.json();
        const m = d.metrics ?? {};
        const pre: MetricInputs = {};
        if (typeof m.churnPct === "number") pre.churnPct = m.churnPct;
        if (typeof m.mrr === "number") pre.monthlyRevenue = m.mrr;
        setInputs((prev) => ({ ...pre, ...prev }));
        if (d.funding?.series) setStage(String(d.funding.series));
      } catch { /* pre-fill is best-effort */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const diag = useMemo(() => diagnoseMetrics(inputs, stage), [inputs, stage]);
  const set = (key: keyof MetricInputs, raw: string) => {
    setTouched(true);
    setInputs((prev) => ({ ...prev, [key]: raw.trim() === "" ? undefined : Number(raw) }));
  };

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(280px, 360px) 1fr", gap: "24px", alignItems: "start" }} className="pb-diagnose">
      {/* Inputs */}
      <div style={{ border: "1px solid var(--border)", borderRadius: "14px", backgroundColor: "var(--surface-1)", padding: "18px", boxShadow: "var(--shadow-card)" }}>
        {stage && <div style={{ fontSize: "11.5px", color: "var(--ink-subtle)", marginBottom: "12px" }}>Grading for your stage: <strong style={{ color: "var(--ink-muted)" }}>{stage}</strong></div>}
        {FIELD_GROUPS.map((g) => (
          <div key={g.title} style={{ marginBottom: "16px" }}>
            <div style={{ fontSize: "10px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "9px" }}>{g.title}</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
              {g.fields.map((f) => (
                <label key={f.key} style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                  <span style={{ fontSize: "11px", color: "var(--ink-muted)" }}>{f.label}{f.hint ? ` (${f.hint})` : ""}</span>
                  <input type="number" inputMode="decimal" value={inputs[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)}
                    style={{ width: "100%", fontFamily: MONO, fontSize: "13px", color: "var(--ink)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "8px", padding: "7px 9px", outline: "none", boxSizing: "border-box" }} />
                </label>
              ))}
            </div>
          </div>
        ))}
        <p style={{ margin: "4px 0 0", fontSize: "11px", color: "var(--ink-placeholder)", lineHeight: 1.5 }}>Nothing is stored or sent. This computes in your browser.</p>
      </div>

      {/* Diagnosis */}
      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        <div style={{ border: "1px solid var(--border)", borderRadius: "14px", backgroundColor: "var(--surface-1)", padding: "16px 18px", boxShadow: "var(--shadow-card)" }}>
          <div style={{ fontSize: "10px", fontWeight: 700, color: "var(--ink-subtle)", marginBottom: "6px" }}>The read</div>
          <div style={{ fontSize: "15px", fontWeight: 600, color: "var(--ink)", lineHeight: 1.5 }}>{diag.headline}</div>
        </div>

        {diag.results.map((r) => {
          const s = VERDICT_STYLE[r.verdict];
          return (
            <div key={r.key} style={{ border: "1px solid var(--border)", borderRadius: "13px", backgroundColor: "var(--surface-1)", padding: "14px 16px", boxShadow: "0 1px 2px rgba(0,0,0,.03)" }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: "10px", flexWrap: "wrap" }}>
                <span style={{ fontSize: "13px", fontWeight: 600, color: "var(--ink-muted)" }}>{r.label}</span>
                <span style={{ fontFamily: MONO, fontSize: "18px", fontWeight: 700, color: "var(--ink)" }}>{r.value}</span>
                {s.label && <span style={{ marginLeft: "auto", fontSize: "10px", fontWeight: 700, letterSpacing: "0.04em", textTransform: "uppercase", padding: "2px 9px", borderRadius: "999px", backgroundColor: s.bg, color: s.fg, border: `1px solid ${s.bd}` }}>{s.label}</span>}
              </div>
              <p style={{ margin: "7px 0 0", fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.55 }}>{r.note}</p>
            </div>
          );
        })}

        {touched && diag.missing.length > 0 && (
          <div style={{ border: "1px dashed var(--border)", borderRadius: "13px", padding: "14px 16px", backgroundColor: "var(--surface-2)" }}>
            <div style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "7px" }}>Enter a bit more to compute:</div>
            <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
              {diag.missing.map((mm) => (
                <div key={mm.key} style={{ fontSize: "12px", color: "var(--ink-muted)" }}><strong style={{ color: "var(--ink-subtle)" }}>{mm.label}</strong> needs {mm.needs.join(", ")}</div>
              ))}
            </div>
          </div>
        )}

        {!touched && (
          <p style={{ fontSize: "12.5px", color: "var(--ink-subtle)", lineHeight: 1.5, padding: "4px 2px" }}>
            Fill in whatever you have. I compute only what the numbers allow and flag the traps (a healthy LTV:CAC can hide a bad payback; a strong NRR can mask a leaky GRR).
          </p>
        )}
      </div>
    </div>
  );
}

// ─── Frameworks (the browsable library) ──────────────────────────────────────────

const CATEGORY_ORDER: FrameworkCategory[] = ["metrics", "motion", "positioning", "pricing", "moats", "estimation", "tactics"];

function Frameworks() {
  const [cat, setCat] = useState<FrameworkCategory | "all">("all");
  const cards = cat === "all" ? GTM_FRAMEWORKS_DATA : GTM_FRAMEWORKS_DATA.filter((c) => c.category === cat);
  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "7px", marginBottom: "18px" }}>
        <FilterChip active={cat === "all"} onClick={() => setCat("all")} label="All" />
        {CATEGORY_ORDER.map((c) => <FilterChip key={c} active={cat === c} onClick={() => setCat(c)} label={FRAMEWORK_CATEGORY_LABEL[c]} />)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: "12px" }}>
        {cards.map((c) => (
          <div key={c.id} style={{ border: "1px solid var(--border)", borderRadius: "13px", backgroundColor: "var(--surface-1)", padding: "16px 18px", boxShadow: "0 1px 2px rgba(0,0,0,.03)", display: "flex", flexDirection: "column", gap: "8px" }}>
            <div style={{ fontSize: "9.5px", fontWeight: 600, color: "var(--blue)" }}>{FRAMEWORK_CATEGORY_LABEL[c.category]}</div>
            <div style={{ fontSize: "15px", fontWeight: 700, color: "var(--ink)", letterSpacing: "-0.01em" }}>{c.title}</div>
            <div style={{ fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.5 }}>{c.summary}</div>
            <div style={{ marginTop: "2px", padding: "9px 11px", borderRadius: "9px", backgroundColor: "var(--surface-2)", border: "1px solid var(--border-subtle)" }}>
              <span style={{ fontSize: "10.5px", fontWeight: 700, color: "var(--ink-subtle)", letterSpacing: "0.03em" }}>HOW </span>
              <span style={{ fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.55 }}>{c.how}</span>
            </div>
            <div style={{ display: "flex", gap: "8px" }}>
              <i className="ph-fill ph-warning-circle" style={{ fontSize: "14px", color: "var(--warning)", flexShrink: 0, marginTop: "2px" }} aria-hidden="true" />
              <span style={{ fontSize: "12.5px", color: "var(--ink)", lineHeight: 1.55 }}>{c.insight}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function FilterChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button onClick={onClick} style={{
      padding: "6px 13px", borderRadius: "999px", cursor: "pointer", fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", fontWeight: 600,
      border: `1px solid ${active ? "var(--blue-border)" : "var(--border)"}`, backgroundColor: active ? "var(--blue-muted)" : "var(--surface-1)", color: active ? "var(--blue)" : "var(--ink-muted)",
    }}>{label}</button>
  );
}
