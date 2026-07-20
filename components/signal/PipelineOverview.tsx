"use client";

// Pipeline Intelligence — the honest portfolio view. Every chart is a real
// distribution over the accounts we actually track (fit band, intent tier, signal
// type, pipeline status, recurring themes, hiring, contact reachability). We do NOT
// render industry / revenue / headcount / persona charts (we read verified public
// signal, not scraped firmographics), and we say so. Deterministic, no LLM. Sentence
// case labels, mono only for numbers. No em-dashes.

import { useCallback, useEffect, useState } from "react";
import { SegmentBar, Ticker, type Segment } from "./viz";
import { Skeleton } from "./craft";

const MONO = "var(--font-geist-mono)";
const SANS = "var(--font-geist-sans)";

interface Intel {
  total: number; actNow: number; strongFit: number; newThisWeek: number;
  peopleNamed: number; confirmedContacts: number;
  fitMix: { strong: number; weak: number; none: number; ungraded: number };
  dataIntensity: { high: number; medium: number; low: number };
  dataGraded: number;
  intent: { act: number; heating: number; watch: number };
  signalTypes: { engagement: number; hiring: number; competitor: number; trigger: number };
  funnel: { new: number; pursued: number; contacted: number; won: number; dismissed: number };
  themes: { label: string; count: number }[];
  hiringRoles: string[];
}

export function PipelineOverview({ accessToken }: { accessToken: string }) {
  const [data, setData] = useState<Intel | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");

  const load = useCallback(async () => {
    setPhase("loading");
    try {
      const res = await fetch("/api/signal/pipeline-intel", { headers: { Authorization: `Bearer ${accessToken}` } });
      if (!res.ok) { setPhase("error"); return; }
      setData((await res.json()) as Intel);
      setPhase("ready");
    } catch { setPhase("error"); }
  }, [accessToken]);

  useEffect(() => { void load(); }, [load]);

  if (phase === "loading") return <OverviewSkeleton />;
  if (phase === "error" || !data) {
    return <div style={{ padding: "40px 28px", fontSize: "14px", color: "var(--ink-muted)" }}>Could not load your pipeline overview.</div>;
  }
  if (data.total === 0) {
    return <div style={{ padding: "40px 28px", fontSize: "14px", color: "var(--ink-muted)" }}>No accounts yet. Run a scan to build your pipeline, then the overview fills in.</div>;
  }

  const d = data;
  const sigMax = Math.max(1, d.signalTypes.engagement, d.signalTypes.hiring, d.signalTypes.competitor, d.signalTypes.trigger);
  const themeMax = Math.max(1, ...d.themes.map((t) => t.count));

  const fitSegs: Segment[] = [
    { value: d.fitMix.strong, tone: "accent", label: "Strong fit" },
    { value: d.fitMix.weak, tone: "amber", label: "Weak fit" },
    { value: d.fitMix.none, tone: "neutral", label: "No fit" },
    { value: d.fitMix.ungraded, tone: "neutral", label: "Not graded yet" },
  ];
  const intentSegs: Segment[] = [
    { value: d.intent.act, tone: "accent", label: "Act now" },
    { value: d.intent.heating, tone: "amber", label: "Heating up" },
    { value: d.intent.watch, tone: "neutral", label: "Watch" },
  ];
  const funnelSegs: Segment[] = [
    { value: d.funnel.new, tone: "neutral", label: "New" },
    { value: d.funnel.pursued, tone: "amber", label: "Pursued" },
    { value: d.funnel.contacted, tone: "accent", label: "Contacted" },
    { value: d.funnel.won, tone: "good", label: "Won" },
  ];

  return (
    <div style={{ padding: "6px 28px 60px", animation: "rise .26s cubic-bezier(0.16, 1, 0.3, 1) both" }}>
      {/* Stat strip */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "12px", marginBottom: "22px" }}>
        <Stat label="Tracked" value={d.total} />
        <Stat label="Act now" value={d.actNow} hue="var(--blue)" />
        <Stat label="Strong fit" value={d.strongFit} hue="var(--good)" />
        <Stat label="New this week" value={d.newThisWeek} />
        <Stat label="People we can name" value={d.peopleNamed} />
      </div>

      {/* Chart grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "16px" }}>
        <Card title="Fit mix" hint="How much of your pipeline actually needs what you sell.">
          <SegmentBar segments={fitSegs} />
        </Card>

        {d.dataGraded >= 2 && (
          <Card title="Data intensity" hint="How data-heavy your graded companies are, the closest honest read on company type.">
            <SegmentBar segments={[
              { value: d.dataIntensity.high, tone: "accent", label: "High" },
              { value: d.dataIntensity.medium, tone: "amber", label: "Medium" },
              { value: d.dataIntensity.low, tone: "neutral", label: "Low" },
            ]} />
          </Card>
        )}

        <Card title="Intent" hint="Where each account sits on the why-now score.">
          <SegmentBar segments={intentSegs} />
        </Card>

        <Card title="Signals across the pipeline" hint="How many accounts carry each kind of signal.">
          <div style={{ display: "flex", flexDirection: "column", gap: "9px", marginTop: "2px" }}>
            <BarRow label="Repo engagement" value={d.signalTypes.engagement} max={sigMax} hue="var(--hue-blue)" />
            <BarRow label="Hiring in space" value={d.signalTypes.hiring} max={sigMax} hue="var(--hue-slate)" />
            <BarRow label="On a competitor" value={d.signalTypes.competitor} max={sigMax} hue="var(--hue-red)" />
            <BarRow label="Public trigger" value={d.signalTypes.trigger} max={sigMax} hue="var(--hue-green)" />
          </div>
        </Card>

        <Card title="Pipeline" hint="Where accounts stand, from new to won.">
          <SegmentBar segments={funnelSegs} />
          {d.funnel.dismissed > 0 && (
            <p style={{ margin: "10px 0 0", fontSize: "11.5px", color: "var(--ink-subtle)" }}>{d.funnel.dismissed} dismissed (not counted in the funnel).</p>
          )}
        </Card>

        {d.themes.length > 0 && (
          <Card title="Recurring themes" hint="The keywords your accounts match most.">
            <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "2px" }}>
              {d.themes.map((t) => <BarRow key={t.label} label={t.label} value={t.count} max={themeMax} hue="var(--hue-indigo)" wide />)}
            </div>
          </Card>
        )}

        <Card title="Contacts you can reach" hint="Real, nameable people, never a fabricated stakeholder.">
          <div style={{ display: "flex", gap: "22px", marginTop: "2px" }}>
            <MiniStat value={d.peopleNamed} label="named across accounts" />
            <MiniStat value={d.confirmedContacts} label="confirmed buyer contacts" />
          </div>
          {d.hiringRoles.length > 0 && (
            <div style={{ marginTop: "14px", paddingTop: "12px", borderTop: "1px solid var(--border-subtle)" }}>
              <div style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "7px" }}>Hiring in your space</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                {d.hiringRoles.slice(0, 5).map((r, i) => (
                  <span key={i} style={{ fontSize: "11.5px", color: "var(--ink-muted)", backgroundColor: "var(--surface-3)", border: "1px solid var(--border-subtle)", borderRadius: "7px", padding: "3px 9px" }}>{r}</span>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Honesty as a feature */}
      <div style={{ marginTop: "22px", padding: "14px 16px", borderRadius: "11px", border: "1px dashed var(--border)", backgroundColor: "var(--surface-2)", display: "flex", gap: "11px", alignItems: "flex-start", maxWidth: "720px" }}>
        <i className="ph ph-shield-check" style={{ fontSize: "17px", color: "var(--ink-subtle)", flexShrink: 0, marginTop: "1px" }} aria-hidden="true" />
        <p style={{ margin: 0, fontSize: "12.5px", lineHeight: 1.6, color: "var(--ink-muted)" }}>
          We do not guess industry, revenue, or headcount. DevSignal reads verified public signal, not scraped firmographics, so every number above is real, and the fields we cannot verify are left out rather than filled with a guess.
        </p>
      </div>
    </div>
  );
}

function Stat({ label, value, hue = "var(--ink)" }: { label: string; value: number; hue?: string }) {
  return (
    <div style={{ border: "1px solid var(--border-subtle)", borderRadius: "12px", backgroundColor: "var(--surface-1)", padding: "15px 16px" }}>
      <Ticker value={value} style={{ fontFamily: MONO, fontSize: "26px", fontWeight: 700, color: hue, fontVariantNumeric: "tabular-nums", letterSpacing: "-0.02em" }} />
      <div style={{ marginTop: "3px", fontSize: "12px", color: "var(--ink-muted)" }}>{label}</div>
    </div>
  );
}

function MiniStat({ value, label }: { value: number; label: string }) {
  return (
    <div>
      <div style={{ fontFamily: MONO, fontSize: "22px", fontWeight: 700, color: "var(--ink)", fontVariantNumeric: "tabular-nums" }}>{value}</div>
      <div style={{ fontSize: "11.5px", color: "var(--ink-muted)", maxWidth: "130px", lineHeight: 1.4 }}>{label}</div>
    </div>
  );
}

function Card({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <div style={{ border: "1px solid var(--border-subtle)", borderRadius: "13px", backgroundColor: "var(--surface-1)", padding: "17px 18px" }}>
      <div style={{ fontSize: "13.5px", fontWeight: 700, color: "var(--ink)" }}>{title}</div>
      <p style={{ margin: "3px 0 14px", fontSize: "12px", color: "var(--ink-subtle)", lineHeight: 1.45 }}>{hint}</p>
      {children}
    </div>
  );
}

function BarRow({ label, value, max, hue, wide }: { label: string; value: number; max: number; hue: string; wide?: boolean }) {
  const pct = max > 0 ? Math.max(4, (value / max) * 100) : 0;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
      <span style={{ width: wide ? "150px" : "118px", fontSize: "12.5px", color: "var(--ink-muted)", flexShrink: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
      <div style={{ flex: 1, height: "8px", borderRadius: "4px", backgroundColor: "var(--surface-3)", overflow: "hidden" }}>
        <div className="ds-bar-grow" style={{ width: `${pct}%`, height: "100%", backgroundColor: hue, borderRadius: "4px" }} />
      </div>
      <span style={{ fontFamily: MONO, fontSize: "12px", fontWeight: 700, color: "var(--ink)", width: "26px", textAlign: "right", flexShrink: 0, fontVariantNumeric: "tabular-nums" }}>{value}</span>
    </div>
  );
}

function OverviewSkeleton() {
  return (
    <div style={{ padding: "6px 28px 60px" }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: "12px", marginBottom: "22px" }}>
        {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} h={70} r={12} />)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "16px" }}>
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} h={120} r={13} />)}
      </div>
    </div>
  );
}
