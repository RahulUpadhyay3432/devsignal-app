"use client";

// Settings panel: the founder's GTM context (what's worked / what hasn't + motion)
// and their self-reported metrics. Loaded + saved via /api/signal/context. Both feed
// the chat and the read so the reasoning is grounded in their real situation.
// Warm-light tokens, Phosphor, no em-dashes.

import { useEffect, useState } from "react";
import { Skeleton, SkeletonText } from "./craft";

type Playbook = { worked: string; notWorked: string; motion: string; goal: string };
type Custom = { label: string; value: string };
type Metrics = {
  signups: string; activationPct: string; wauMau: string;
  mrr: string; conversionPct: string; churnPct: string; custom: Custom[];
};

const EMPTY_PB: Playbook = { worked: "", notWorked: "", motion: "", goal: "" };
const EMPTY_MT: Metrics = { signups: "", activationPct: "", wauMau: "", mrr: "", conversionPct: "", churnPct: "", custom: [] };

const METRIC_FIELDS: { key: keyof Omit<Metrics, "custom">; label: string; suffix?: string }[] = [
  { key: "signups", label: "Signups" },
  { key: "activationPct", label: "Activation", suffix: "%" },
  { key: "wauMau", label: "WAU / MAU" },
  { key: "mrr", label: "MRR" },
  { key: "conversionPct", label: "Conversion", suffix: "%" },
  { key: "churnPct", label: "Churn", suffix: "%" },
];

export function GtmContextPanel({ accessToken }: { accessToken: string }) {
  const [pb, setPb] = useState<Playbook>(EMPTY_PB);
  const [mt, setMt] = useState<Metrics>(EMPTY_MT);
  const [fund, setFund] = useState<{ series: string; when: string }>({ series: "", when: "" });
  const [fundSource, setFundSource] = useState<string>("");
  const [learnings, setLearnings] = useState<{ text: string; source: string }[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "saving" | "saved" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/signal/context", { headers: { Authorization: `Bearer ${accessToken}` } });
        const d = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (d.playbook) setPb({ worked: d.playbook.worked ?? "", notWorked: d.playbook.notWorked ?? "", motion: d.playbook.motion ?? "", goal: d.playbook.goal ?? "" });
        const m = d.metrics;
        if (m) setMt({
          signups: numStr(m.signups), activationPct: numStr(m.activationPct), wauMau: numStr(m.wauMau),
          mrr: numStr(m.mrr), conversionPct: numStr(m.conversionPct), churnPct: numStr(m.churnPct),
          custom: Array.isArray(m.custom) ? m.custom.map((c: Custom) => ({ label: c.label ?? "", value: c.value ?? "" })) : [],
        });
        if (Array.isArray(d.learnings)) setLearnings(d.learnings);
        if (d.funding) { setFund({ series: d.funding.series ?? "", when: d.funding.when ?? "" }); setFundSource(d.funding.source ?? ""); }
        setStatus("idle");
      } catch { if (!cancelled) setStatus("error"); }
    })();
    return () => { cancelled = true; };
  }, [accessToken]);

  async function save() {
    setStatus("saving");
    try {
      const res = await fetch("/api/signal/context", {
        method: "PATCH",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          playbook: pb,
          metrics: {
            signups: mt.signups, activationPct: mt.activationPct, wauMau: mt.wauMau,
            mrr: mt.mrr, conversionPct: mt.conversionPct, churnPct: mt.churnPct,
            custom: mt.custom.filter((c) => c.label || c.value),
          },
          funding: { series: fund.series, when: fund.when },
        }),
      });
      setStatus(res.ok ? "saved" : "error");
      if (res.ok) setTimeout(() => setStatus("idle"), 1800);
    } catch { setStatus("error"); }
  }

  const setCustom = (i: number, patch: Partial<Custom>) =>
    setMt((m) => ({ ...m, custom: m.custom.map((c, idx) => (idx === i ? { ...c, ...patch } : c)) }));

  async function forget(text: string) {
    setLearnings((l) => l.filter((x) => x.text !== text));
    try {
      await fetch(`/api/signal/context?learning=${encodeURIComponent(text)}`, { method: "DELETE", headers: { Authorization: `Bearer ${accessToken}` } });
    } catch { /* best-effort */ }
  }

  if (status === "loading") return <ContextSkeleton />;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "26px" }}>
      {/* GTM context */}
      <section style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        <div>
          <span style={sectionLabel}>Your GTM context</span>
          <p style={sectionHint}>What has actually worked, what flopped, and how you sell. We weigh this in every read and answer.</p>
        </div>
        <Field label="What's worked so far">
          <textarea value={pb.worked} onChange={(e) => setPb({ ...pb, worked: e.target.value })} rows={3} placeholder="e.g. Founder-led DMs to data engineers converted best. Conference talks drove our first 200 signups." style={areaStyle} />
        </Field>
        <Field label="What hasn't worked">
          <textarea value={pb.notWorked} onChange={(e) => setPb({ ...pb, notWorked: e.target.value })} rows={3} placeholder="e.g. Paid LinkedIn ads burned budget with no signups. Generic cold email got ignored." style={areaStyle} />
        </Field>
        <Field label="Your GTM motion">
          <input value={pb.motion} onChange={(e) => setPb({ ...pb, motion: e.target.value })} placeholder="PLG, sales-led, community-led, content-led…" style={inputStyle} />
        </Field>
        <Field label="Your goal this quarter">
          <input value={pb.goal} onChange={(e) => setPb({ ...pb, goal: e.target.value })} placeholder="e.g. 20 activated teams, or our first 5 paying customers" style={inputStyle} />
        </Field>
        <Field label="Your funding stage" hint={fundSource === "auto" ? "We detected this. Correct it if it's off, or clear it if you're bootstrapped." : "Tailors advice to your stage. Leave blank if bootstrapped."}>
          <div style={{ display: "flex", gap: "8px" }}>
            <input value={fund.series} onChange={(e) => setFund({ ...fund, series: e.target.value })} placeholder="Seed, Series A, bootstrapped…" style={{ ...inputStyle, flex: 1 }} />
            <input value={fund.when} onChange={(e) => setFund({ ...fund, when: e.target.value })} placeholder="when (e.g. 2025)" style={{ ...inputStyle, flex: "0 0 140px" }} />
          </div>
        </Field>
      </section>

      {/* Metrics */}
      <section style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        <div>
          <span style={sectionLabel}>Your metrics</span>
          <p style={sectionHint}>Import the numbers that matter. No integration needed, just type them in. They sharpen the diagnosis.</p>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: "10px" }}>
          {METRIC_FIELDS.map((f) => (
            <Field key={f.key} label={f.label + (f.suffix ? ` (${f.suffix.trim()})` : "")}>
              <input
                value={mt[f.key]}
                onChange={(e) => setMt({ ...mt, [f.key]: e.target.value })}
                inputMode="decimal"
                placeholder="—"
                style={inputStyle}
              />
            </Field>
          ))}
        </div>
        {mt.custom.map((c, i) => (
          <div key={i} style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            <input value={c.label} onChange={(e) => setCustom(i, { label: e.target.value })} placeholder="Metric name" style={{ ...inputStyle, flex: 1 }} />
            <input value={c.value} onChange={(e) => setCustom(i, { value: e.target.value })} placeholder="Value" style={{ ...inputStyle, flex: 1 }} />
            <button type="button" onClick={() => setMt((m) => ({ ...m, custom: m.custom.filter((_, idx) => idx !== i) }))} aria-label="Remove" style={{ background: "none", border: "none", cursor: "pointer", color: "var(--ink-subtle)", padding: "4px", display: "flex" }}>
              <i className="ph ph-x" style={{ fontSize: "14px" }} aria-hidden="true" />
            </button>
          </div>
        ))}
        <button type="button" onClick={() => setMt((m) => ({ ...m, custom: [...m.custom, { label: "", value: "" }] }))} style={{ alignSelf: "flex-start", background: "none", border: "none", cursor: "pointer", fontFamily: "inherit", fontSize: "12.5px", fontWeight: 600, color: "var(--blue-hover)", display: "inline-flex", alignItems: "center", gap: "5px", padding: "2px 0" }}>
          <i className="ph ph-plus" style={{ fontSize: "12px" }} aria-hidden="true" /> Add a metric
        </button>
      </section>

      {/* What DevSignal has learned (read-only, distilled from chat + feedback) */}
      {learnings.length > 0 && (
        <section style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div>
            <span style={sectionLabel}>What DevSignal has learned about you</span>
            <p style={sectionHint}>Picked up from your chats and feedback. Remove anything that's off.</p>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            {learnings.map((l) => (
              <div key={l.text} style={{ display: "flex", alignItems: "center", gap: "8px", padding: "8px 11px", borderRadius: "8px", border: "1px solid var(--border)", backgroundColor: "var(--surface-2)" }}>
                <span style={{ flex: 1, fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", color: "var(--ink)" }}>{l.text}</span>
                <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "10px", color: "var(--ink-placeholder)" }}>{l.source}</span>
                <button type="button" onClick={() => forget(l.text)} aria-label="Forget" style={{ background: "none", border: "none", cursor: "pointer", color: "var(--ink-subtle)", padding: "2px", display: "flex" }}>
                  <i className="ph ph-x" style={{ fontSize: "13px" }} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
        <button onClick={save} disabled={status === "saving"} className="ds-press" style={{
          height: "38px", padding: "0 18px", borderRadius: "9px", border: "none", cursor: "pointer",
          backgroundColor: "var(--blue)", color: "#fff", fontFamily: "var(--font-geist-sans)", fontSize: "13.5px", fontWeight: 600,
        }}>
          {status === "saving" ? "Saving…" : "Save context"}
        </button>
        {status === "saved" && <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", color: "var(--blue-hover)" }}>Saved</span>}
        {status === "error" && <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", color: "var(--danger)" }}>Couldn't save. Try again.</span>}
      </div>
    </div>
  );
}

function numStr(v: unknown): string {
  return typeof v === "number" && Number.isFinite(v) ? String(v) : "";
}

// Loading placeholder mirroring the context + metrics form, so it fills in calmly
// instead of replacing a bare "Loading…" line with the whole form at once.
function ContextSkeleton() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "26px" }}>
      <section style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
        <Skeleton w={150} h={12} />
        {[0, 1].map((i) => (
          <div key={i}><Skeleton w={110} h={11} /><div style={{ marginTop: "7px" }}><Skeleton w="100%" h={64} r={9} /></div></div>
        ))}
      </section>
      <section style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        <Skeleton w={120} h={12} />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "12px" }}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i}><Skeleton w={70} h={10} /><div style={{ marginTop: "6px" }}><Skeleton w="100%" h={38} r={9} /></div></div>
          ))}
        </div>
      </section>
      <SkeletonText lines={2} lastWidth="60%" />
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", fontWeight: 600, color: "var(--ink)" }}>{label}</span>
      {hint ? <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "11.5px", color: "var(--ink-subtle)", lineHeight: 1.45 }}>{hint}</span> : null}
      {children}
    </label>
  );
}

const sectionLabel: React.CSSProperties = { fontSize: "10px", color: "var(--ink-placeholder)" };
const sectionHint: React.CSSProperties = { margin: "4px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", color: "var(--ink-subtle)", lineHeight: 1.5 };
const inputStyle: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", fontFamily: "var(--font-geist-sans)", fontSize: "13.5px",
  color: "var(--ink)", backgroundColor: "var(--surface-1)", border: "1px solid var(--border)",
  borderRadius: "8px", padding: "9px 11px", outline: "none",
};
const areaStyle: React.CSSProperties = { ...inputStyle, resize: "vertical", lineHeight: 1.5 };
