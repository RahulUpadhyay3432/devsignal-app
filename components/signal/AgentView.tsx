"use client";

// GTM agent — the grounded, honesty-safe agentic surface. Tell it a GTM job in plain
// language (or pick a saved job); it PLANS which grounded pipeline to run, shows you the
// plan to confirm, then runs the VERIFIED engine tools as a visible multi-step job and
// returns a receipted result (every claim cited / dated / verified, or honestly absent).
// No free-roaming LLM: the model only picks the job; the engine does the work. No em-dashes.

import { useEffect, useRef, useState } from "react";
import { CockpitNav } from "./CockpitNav";
import { RunPanel, Thinking, type RunStep } from "./viz";
import { SectionGuide } from "./SectionGuide";
import type { JobResult, JobItemReceipt } from "@/lib/signal/orchestrate";

const MONO = "var(--font-geist-mono)";
type Nav = "companion" | "accounts" | "ask" | "signals" | "competitor-signals" | "integrations" | "import" | "agent" | "playbook" | "customers" | "settings";

// The saved jobs (mirrors TEMPLATE_META in orchestrate.ts; kept tiny + client-safe).
const JOB_CHIPS: { id: string; label: string; icon: string; hint: string }[] = [
  { id: "vet-and-rank", label: "Vet & rank a list", icon: "ph-shield-check", hint: "Paste companies or a CSV export" },
  { id: "deep-research-account", label: "Deep-research an account", icon: "ph-magnifying-glass", hint: "One company, end to end" },
  { id: "find-verify-buyers", label: "Find + verify buyers", icon: "ph-users-three", hint: "Discover new buyers from public signals" },
  { id: "reverify-list", label: "Re-verify my list", icon: "ph-arrows-clockwise", hint: "Refresh your tracked accounts" },
  { id: "position-vs-competitor", label: "Position vs a competitor", icon: "ph-strategy", hint: "Angles against a named rival" },
];

interface Plan { templateId: string | null; params: Record<string, unknown>; confidence: "high" | "low"; rationale: string }
interface Template { id: string; label: string; description: string; steps: { key: string; label: string }[] }
type StageState = Record<string, { status: "running" | "done"; detail?: string }>;

export function AgentView({ accessToken, email, onNavigate, onOpenAccount, resetSignal = 0 }: {
  accessToken: string; email: string;
  onNavigate: (tab: Nav) => void;
  onOpenAccount: (a: { id: string; name: string }) => void;
  resetSignal?: number;
}) {
  const [phase, setPhase] = useState<"compose" | "planning" | "plan" | "running" | "done" | "error">("compose");
  const [message, setMessage] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [template, setTemplate] = useState<Template | null>(null);
  const [stages, setStages] = useState<StageState>({});
  const [result, setResult] = useState<JobResult | null>(null);
  const [persisted, setPersisted] = useState<{ added: number; merged: number } | null>(null);
  const [error, setError] = useState("");

  const auth = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };

  // Classify a typed request into a job plan (plan-before-run).
  async function planFromMessage() {
    if (!message.trim() || phase === "planning") return;
    setPhase("planning"); setError("");
    try {
      const res = await fetch("/api/signal/agent/plan", { method: "POST", headers: auth, body: JSON.stringify({ message }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(String(data.error || "Could not plan the job.")); setPhase("compose"); return; }
      const p = data.plan as Plan;
      if (!p.templateId || !data.template) {
        // Unsure: fall back to explicit chips (no guessing).
        setError("I couldn't tell which job you want. Pick one below."); setPhase("compose"); return;
      }
      setPlan(p); setTemplate(data.template as Template); setPhase("plan");
    } catch { setError("Could not plan the job."); setPhase("compose"); }
  }

  // Pick a job directly (skip classification); the plan card collects its params.
  function pickJob(id: string) {
    const t = JOB_CHIPS.find((c) => c.id === id);
    setPlan({ templateId: id, params: {}, confidence: "high", rationale: "You picked this job." });
    // Minimal template shell; the real steps arrive from the run stream. Show a label now.
    setTemplate({ id, label: t?.label || id, description: t?.hint || "", steps: [] });
    setError(""); setPhase("plan");
  }

  // Run the confirmed plan, streaming real stage events (clone of the import SSE reader).
  async function run(templateId: string, params: Record<string, unknown>) {
    setPhase("running"); setError(""); setResult(null); setPersisted(null); setStages({});
    try {
      const res = await fetch("/api/signal/agent", { method: "POST", headers: auth, body: JSON.stringify({ templateId, params }) });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({} as Record<string, unknown>));
        setError(String((data as { error?: unknown }).error || `Request failed (${res.status}).`)); setPhase("error"); return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = ""; let settled = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buf.indexOf("\n\n")) !== -1) {
          const frame = buf.slice(0, nl); buf = buf.slice(nl + 2);
          const line = frame.split("\n").find((l) => l.startsWith("data:"));
          if (!line) continue;
          let ev: Record<string, unknown>;
          try { ev = JSON.parse(line.slice(5).trim()); } catch { continue; }
          if (ev.type === "stage") {
            const key = String(ev.stage);
            setStages((prev) => ({ ...prev, [key]: { status: ev.status as "running" | "done", detail: ev.detail as string | undefined } }));
          } else if (ev.type === "done") {
            setResult(ev.result as unknown as JobResult);
            setPersisted((ev.persisted as { added: number; merged: number }) ?? null);
            setPhase("done"); settled = true;
          } else if (ev.type === "error") {
            setError(String(ev.error || "The job could not finish.")); setPhase("error"); settled = true;
          }
        }
      }
      if (!settled) { setError("The job stream ended early. Please try again."); setPhase("error"); }
    } catch (e) { setError(e instanceof Error ? e.message : "The job could not finish."); setPhase("error"); }
  }

  function reset() { setPhase("compose"); setPlan(null); setTemplate(null); setResult(null); setPersisted(null); setError(""); }

  // Re-clicking the Agent nav (SignalApp bumps resetSignal) returns to the job picker
  // instead of leaving you stuck on a plan or receipt. Skip the initial mount.
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return; }
    reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal]);

  const composePhase = phase === "compose" || phase === "planning";

  return (
    <div style={{ backgroundColor: "var(--surface-2)", minHeight: "100vh" }}>
      <div style={{ display: "flex", alignItems: "stretch" }}>
        <CockpitNav active="agent" email={email} onNavigate={onNavigate} />

        <main style={{ flex: 1, minWidth: 0, backgroundColor: "var(--surface-1)", padding: "40px max(24px, 3vw) 80px" }}>
          {composePhase ? (
            <div style={{ maxWidth: "1180px", margin: "0 auto", animation: "rise .26s cubic-bezier(0.16, 1, 0.3, 1) both" }}>

              <div style={{ marginBottom: "8px", display: "flex", alignItems: "center", gap: "9px" }}>
                <span style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--blue)" }}>GTM agent</span>
              </div>
              <h1 style={{ margin: "0 0 8px", fontFamily: "var(--font-display, var(--font-geist-sans))", fontSize: "26px", fontWeight: 800, letterSpacing: "-0.02em", color: "var(--ink)" }}>
                Give it a GTM job. It does the legwork.
              </h1>
              <p style={{ margin: "0 0 24px", fontSize: "14.5px", color: "var(--ink-muted)", lineHeight: 1.6, maxWidth: "620px" }}>
                Ask in plain words, or pick a saved job: vet a list of companies, research one account end to end,
                find new buyers, or size up a competitor. It checks each company against real public evidence and
                hands you a result you can trust, with the reason for every call.
              </p>

              {/* Two columns: the compose surface (primary) on the left, the saved-jobs rail
                  on the right, so the jobs are always visible without scrolling and the side
                  space is used. Wraps to one column on narrow viewports. */}
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: "28px" }}>
                <div style={{ flex: "1 1 440px", minWidth: 0 }}>
                  <SectionGuide
                    id="agent"
                    title="How the agent works"
                    hue="var(--hue-indigo)"
                    steps={[
                      "Tell it a job in plain words, or pick a saved job.",
                      "It shows you the plan first, the exact checks it will run, so you confirm before anything happens.",
                      "It runs those checks against real public data and gives you a result card: who is real, who fits, the timing signal, and the odds, each with its reason.",
                    ]}
                  />
                  <div style={{ border: "1px solid var(--border)", borderRadius: "14px", backgroundColor: "var(--surface-1)", padding: "16px", boxShadow: "var(--shadow-card)" }}>
                    <textarea
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void planFromMessage(); } }}
                      placeholder={"Tell me a GTM job. For example:\n  vet these 40 companies and rank by buying signal\n  research Ramp for me"}
                      spellCheck={false}
                      rows={5}
                      style={{ width: "100%", resize: "vertical", fontFamily: "var(--font-geist-sans)", fontSize: "14px", lineHeight: 1.6, color: "var(--ink)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "10px", padding: "12px 14px", outline: "none", boxSizing: "border-box" }}
                    />
                    <div style={{ display: "flex", alignItems: "center", gap: "12px", marginTop: "13px" }}>
                      <button onClick={() => void planFromMessage()} disabled={!message.trim() || phase === "planning"} className="ds-press" style={{
                        display: "inline-flex", alignItems: "center", gap: "8px", backgroundColor: "var(--blue)", color: "#fff", border: "none", borderRadius: "10px", padding: "11px 20px",
                        fontFamily: "var(--font-geist-sans)", fontSize: "14px", fontWeight: 600, cursor: !message.trim() ? "default" : "pointer", boxShadow: "var(--accent-shadow)", opacity: !message.trim() ? 0.55 : 1,
                      }}>
                        <i className="ph-fill ph-sparkle" style={{ fontSize: "15px" }} aria-hidden="true" /> Plan the job
                      </button>
                      {phase === "planning" && <span style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "12.5px", color: "var(--ink-subtle)" }}>Planning <Thinking w={40} /></span>}
                    </div>
                  </div>

                  {error && <p style={{ margin: "14px 0 0", fontSize: "13px", fontWeight: 500, color: "var(--danger)" }}>{error}</p>}
                </div>

                {/* Saved jobs rail */}
                <aside style={{ flex: "1 1 280px", maxWidth: "324px", minWidth: 0 }}>
                  <div style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "11px" }}>Saved jobs</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                    {JOB_CHIPS.map((c) => (
                      <button key={c.id} onClick={() => pickJob(c.id)} className="ws-row" style={{
                        display: "flex", alignItems: "center", gap: "11px", textAlign: "left", width: "100%", padding: "12px 13px", borderRadius: "11px",
                        border: "1px solid var(--border)", backgroundColor: "var(--surface-1)", cursor: "pointer",
                      }}>
                        <span style={{ width: "32px", height: "32px", borderRadius: "9px", backgroundColor: "var(--blue-muted)", border: "1px solid var(--blue-border)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                          <i className={`ph-fill ${c.icon}`} style={{ fontSize: "16px", color: "var(--blue)" }} aria-hidden="true" />
                        </span>
                        <span style={{ minWidth: 0 }}>
                          <span style={{ display: "block", fontSize: "13.5px", fontWeight: 600, color: "var(--ink)" }}>{c.label}</span>
                          <span style={{ display: "block", fontSize: "12px", color: "var(--ink-subtle)", marginTop: "2px" }}>{c.hint}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                </aside>
              </div>
            </div>
          ) : (
            <div style={{ maxWidth: "820px", margin: "0 auto", animation: "rise .26s cubic-bezier(0.16, 1, 0.3, 1) both" }}>

              {/* Always-visible way back to the picker (fixes: pick a job, then have no
                  obvious way to return and choose another). */}
              <button onClick={reset} className="ds-press" style={backLink}>
                <i className="ph ph-arrow-left" style={{ fontSize: "14px" }} aria-hidden="true" /> All jobs
              </button>

              {/* PLAN CARD (confirm before run) */}
              {phase === "plan" && plan?.templateId && (
                <PlanCard plan={plan} template={template} onRun={(params) => void run(plan.templateId!, params)} onBack={reset} />
              )}

              {/* RUNNING */}
              {phase === "running" && (
                <RunPanel
                  title={template?.label || "Running the job"}
                  steps={(template?.steps.length ? template.steps : Object.keys(stages).map((k) => ({ key: k, label: k })))
                    .map((s): RunStep => ({ label: s.label, status: stages[s.key]?.status ?? "pending", detail: stages[s.key]?.detail }))}
                  footer="Running the verified tools against real public evidence, not guessing. This takes a moment."
                />
              )}

              {phase === "error" && (
                <div style={{ marginTop: "20px" }}>
                  <p style={{ margin: "0 0 12px", fontSize: "13px", fontWeight: 500, color: "var(--danger)" }}>{error}</p>
                  <button onClick={reset} style={backBtn}>Start over</button>
                </div>
              )}

              {/* RECEIPT */}
              {phase === "done" && result && (
                <JobReceipt result={result} persisted={persisted} onReset={reset} onOpenAccount={onOpenAccount} />
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

// ─── Plan card: confirm the job + fill its params before running ─────────────────

function PlanCard({ plan, template, onRun, onBack }: { plan: Plan; template: Template | null; onRun: (params: Record<string, unknown>) => void; onBack: () => void }) {
  const id = plan.templateId!;
  const [list, setList] = useState<string>(Array.isArray(plan.params.names) ? (plan.params.names as string[]).join("\n") : String(plan.params.list ?? ""));
  const [name, setName] = useState<string>(String(plan.params.name ?? ""));
  const [competitor, setCompetitor] = useState<string>(String(plan.params.competitor ?? ""));

  const noInput = id === "find-verify-buyers" || id === "reverify-list";
  const canRun = noInput ? true
    : id === "vet-and-rank" ? !!list.trim()
    : id === "position-vs-competitor" ? !!competitor.trim()
    : !!name.trim();
  const params: Record<string, unknown> = id === "vet-and-rank" ? { list }
    : id === "position-vs-competitor" ? { competitor }
    : noInput ? {}
    : { name };

  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: "14px", backgroundColor: "var(--surface-1)", padding: "20px 22px", boxShadow: "var(--shadow-card)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "9px", marginBottom: "4px" }}>
        <i className="ph-fill ph-flow-arrow" style={{ fontSize: "16px", color: "var(--blue)" }} aria-hidden="true" />
        <span style={{ fontSize: "10.5px", fontWeight: 700, color: "var(--ink-subtle)" }}>Plan</span>
        {plan.confidence === "low" && <span style={{ fontSize: "10.5px", color: "var(--warning)", fontWeight: 600 }}>best guess, confirm below</span>}
      </div>
      <h2 style={{ margin: "0 0 4px", fontSize: "18px", fontWeight: 700, color: "var(--ink)" }}>{template?.label || id}</h2>
      {template?.description && <p style={{ margin: "0 0 14px", fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.55 }}>{template.description}</p>}

      {/* Tool sequence */}
      {template?.steps && template.steps.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "16px" }}>
          {template.steps.map((s, i) => (
            <span key={s.key} style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontFamily: MONO, fontSize: "11px", color: "var(--ink-muted)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "999px", padding: "4px 10px" }}>
              <span style={{ color: "var(--ink-placeholder)" }}>{i + 1}</span> {s.label}
            </span>
          ))}
        </div>
      )}

      {/* Params */}
      {id === "vet-and-rank" ? (
        <textarea value={list} onChange={(e) => setList(e.target.value)} placeholder={"One company per line, or a CSV"} spellCheck={false} rows={7}
          style={{ width: "100%", resize: "vertical", fontFamily: MONO, fontSize: "13px", lineHeight: 1.7, color: "var(--ink)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "10px", padding: "12px 14px", outline: "none", boxSizing: "border-box" }} />
      ) : id === "position-vs-competitor" ? (
        <input value={competitor} onChange={(e) => setCompetitor(e.target.value)} placeholder="Competitor name" spellCheck={false}
          style={{ width: "100%", fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "10px", padding: "11px 14px", outline: "none", boxSizing: "border-box" }} />
      ) : noInput ? (
        <p style={{ margin: 0, fontSize: "13px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>
          {id === "find-verify-buyers" ? "Uses your product + ICP to discover new buyers from public signals. No input needed." : "Refreshes the accounts you already track. No input needed."}
        </p>
      ) : (
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Company name" spellCheck={false}
          style={{ width: "100%", fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "10px", padding: "11px 14px", outline: "none", boxSizing: "border-box" }} />
      )}

      <div style={{ display: "flex", alignItems: "center", gap: "12px", marginTop: "15px" }}>
        <button onClick={() => onRun(params)} disabled={!canRun} className="ds-press" style={{
          display: "inline-flex", alignItems: "center", gap: "8px", backgroundColor: "var(--blue)", color: "#fff", border: "none", borderRadius: "10px", padding: "11px 20px",
          fontFamily: "var(--font-geist-sans)", fontSize: "14px", fontWeight: 600, cursor: canRun ? "pointer" : "default", boxShadow: "var(--accent-shadow)", opacity: canRun ? 1 : 0.55,
        }}>
          <i className="ph-fill ph-play" style={{ fontSize: "14px" }} aria-hidden="true" /> Run job
        </button>
        <button onClick={onBack} style={backBtn}>Choose a different job</button>
      </div>
    </div>
  );
}

// ─── Receipt ─────────────────────────────────────────────────────────────────────

function JobReceipt({ result, persisted, onReset, onOpenAccount }: {
  result: JobResult; persisted: { added: number; merged: number } | null; onReset: () => void; onOpenAccount: (a: { id: string; name: string }) => void;
}) {
  const { headline, items, killed, unknown, notes, advice } = result;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "22px" }}>
      <div style={{ border: "1px solid var(--border)", borderRadius: "16px", backgroundColor: "var(--surface-1)", padding: "20px 24px", boxShadow: "var(--shadow-card)" }}>
        <div style={{ fontSize: "16px", fontWeight: 600, color: "var(--ink)", lineHeight: 1.5 }}>{headline}</div>
        {persisted && (persisted.added > 0 || persisted.merged > 0) && (
          <p style={{ margin: "10px 0 0", fontSize: "12.5px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>
            <i className="ph ph-bookmark-simple" style={{ fontSize: "12px", marginRight: "5px" }} aria-hidden="true" />
            Remembered in your accounts ({persisted.added} new{persisted.merged ? `, ${persisted.merged} updated` : ""}). Mark one won or lost and DevSignal learns which shapes convert.
          </p>
        )}
        <button onClick={onReset} style={{ marginTop: "13px", ...linkBtn }}>
          <i className="ph ph-arrow-counter-clockwise" style={{ fontSize: "13px" }} aria-hidden="true" /> Run another job
        </button>
      </div>

      {killed.length > 0 && (
        <section>
          <SectionLabel icon="ph-x-circle" tone="bad">Filtered out ({killed.length})</SectionLabel>
          <div style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
            {killed.map((k) => (
              <div key={k.name} style={{ display: "flex", alignItems: "center", gap: "11px", padding: "10px 13px", borderRadius: "10px", backgroundColor: "var(--surface-2)", border: "1px solid var(--border-subtle)" }}>
                <i className="ph-fill ph-x-circle" style={{ fontSize: "16px", color: "var(--danger)", opacity: 0.75, flexShrink: 0 }} aria-hidden="true" />
                <span style={{ fontFamily: MONO, fontSize: "13px", fontWeight: 600, color: "var(--ink-subtle)", textDecoration: "line-through", textDecorationColor: "var(--danger)", flexShrink: 0 }}>{k.name}</span>
                <span style={{ fontSize: "12.5px", color: "var(--ink-muted)", marginLeft: "auto", textAlign: "right", lineHeight: 1.4 }}>{k.reason}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Positioning angles (position-vs-competitor) */}
      {advice?.angles && advice.angles.length > 0 && (
        <section>
          <SectionLabel icon="ph-strategy" tone="good">Angles vs {advice.competitor}</SectionLabel>
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {advice.angles.map((a, i) => (
              <div key={i} style={{ border: "1px solid var(--border)", borderRadius: "12px", backgroundColor: "var(--surface-1)", padding: "14px 16px", boxShadow: "0 1px 2px rgba(0,0,0,.03)" }}>
                <div style={{ fontSize: "14px", fontWeight: 700, color: "var(--ink)", lineHeight: 1.5 }}>{a.angle}</div>
                <div style={{ marginTop: "5px", fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.55 }}>{a.why}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      {items.length > 0 && (
        <section>
          <SectionLabel icon="ph-check-circle" tone="good">{items.length === 1 ? "The read" : `Verified (${items.length})`}</SectionLabel>
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {items.map((it) => <ItemCard key={it.id} it={it} onOpen={() => onOpenAccount({ id: it.id, name: it.name })} />)}
          </div>
        </section>
      )}

      {unknown.length > 0 && (
        <section>
          <SectionLabel icon="ph-question" tone="muted">Could not verify ({unknown.length})</SectionLabel>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "7px" }}>
            {unknown.map((u) => (
              <span key={u.name} style={{ fontFamily: MONO, fontSize: "12px", color: "var(--ink-muted)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "8px", padding: "5px 10px" }}>{u.name}</span>
            ))}
          </div>
        </section>
      )}

      {notes.length > 0 && (
        <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: "14px", display: "flex", flexDirection: "column", gap: "6px" }}>
          {notes.map((n, i) => <p key={i} style={{ margin: 0, fontSize: "11.5px", color: "var(--ink-placeholder)", lineHeight: 1.5, fontFamily: MONO }}>{n}</p>)}
        </div>
      )}
    </div>
  );
}

function ItemCard({ it, onOpen }: { it: JobItemReceipt; onOpen: () => void }) {
  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: "13px", backgroundColor: "var(--surface-1)", padding: "16px 18px", boxShadow: "var(--shadow-card)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
        <i className="ph-fill ph-check-circle" style={{ fontSize: "17px", color: "var(--good)", flexShrink: 0 }} aria-hidden="true" />
        <span style={{ fontSize: "15px", fontWeight: 700, color: "var(--ink)" }}>{it.name}</span>
        {it.fit?.companyType && <span style={{ fontSize: "12px", color: "var(--ink-subtle)" }}>{it.fit.companyType}</span>}
        {it.fit && <FitChip band={it.fit.band} />}
        <button onClick={onOpen} style={{ marginLeft: "auto", ...linkBtn }}>Open <i className="ph ph-arrow-right" style={{ fontSize: "12px" }} aria-hidden="true" /></button>
      </div>

      {it.fit?.reasons && it.fit.reasons.length > 0 && (
        <ul style={{ margin: "10px 0 0", padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "4px" }}>
          {it.fit.reasons.slice(0, 3).map((r, i) => (
            <li key={i} style={{ display: "flex", gap: "8px", fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
              <span style={{ color: "var(--ink-placeholder)", flexShrink: 0 }}>·</span>{r}
            </li>
          ))}
        </ul>
      )}

      {it.signal && (
        <div style={{ marginTop: "11px", display: "flex", alignItems: "flex-start", gap: "9px", padding: "9px 12px", borderRadius: "9px", backgroundColor: "var(--good-tint)", border: "1px solid var(--good-line)" }}>
          <i className="ph-fill ph-lightning" style={{ fontSize: "13px", color: "var(--good)", marginTop: "2px", flexShrink: 0 }} aria-hidden="true" />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: "12.5px", color: "var(--ink)", lineHeight: 1.5 }}>{it.signal.text}</div>
            <div style={{ marginTop: "3px", display: "flex", alignItems: "center", gap: "8px", fontFamily: MONO, fontSize: "11px", color: "var(--ink-subtle)" }}>
              <span>{it.signal.type || "signal"}{it.signal.date ? ` · ${it.signal.date}` : " · date unknown"}</span>
              {it.signal.sourceUrl && <a href={it.signal.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ color: "var(--blue)", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "3px" }}>source <i className="ph ph-arrow-up-right" style={{ fontSize: "10px" }} aria-hidden="true" /></a>}
            </div>
          </div>
        </div>
      )}

      {/* Analyst take (deep-research) */}
      {it.analyst && it.analyst.points.length > 0 && (
        <div style={{ marginTop: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
          {it.analyst.points.map((p, i) => (
            <div key={i} style={{ fontSize: "13px", color: "var(--ink)", lineHeight: 1.55 }}>
              <span style={{ fontWeight: 700 }}>{p.label}. </span>{p.text}
            </div>
          ))}
          {it.analyst.precedent && (
            <a href={it.analyst.precedent.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ marginTop: "2px", display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "var(--blue)", textDecoration: "none" }}>
              <i className="ph ph-book-open" style={{ fontSize: "13px" }} aria-hidden="true" />
              Precedent: {it.analyst.precedent.company}, {it.analyst.precedent.outcome}
            </a>
          )}
        </div>
      )}

      {it.conversion && (
        <div style={{ marginTop: "11px", display: "flex", alignItems: "center", gap: "9px", flexWrap: "wrap" }}>
          <span style={{ fontSize: "9.5px", fontWeight: 700, color: "var(--ink-placeholder)" }}>Conversion</span>
          <LikelihoodChip likelihood={it.conversion.likelihood} rate={it.conversion.conversionRate} />
          <span style={{ fontSize: "11.5px", color: "var(--ink-subtle)", lineHeight: 1.4 }}>{it.conversion.basis}</span>
        </div>
      )}
    </div>
  );
}

// ─── Small chips (shared shapes with ImportView) ────────────────────────────────

function FitChip({ band }: { band: "strong" | "weak" | "none" | null }) {
  const map = {
    strong: { label: "strong fit", bg: "var(--good-tint)", fg: "var(--good)", bd: "var(--good-line)" },
    weak: { label: "weak fit", bg: "var(--warning-muted)", fg: "var(--warning)", bd: "var(--warning-muted)" },
    none: { label: "no fit", bg: "var(--surface-3)", fg: "var(--ink-subtle)", bd: "var(--border)" },
  } as const;
  const s = band ? map[band] : { label: "not graded", bg: "var(--surface-3)", fg: "var(--ink-muted)", bd: "var(--border)" };
  return <span style={{ fontSize: "10px", fontWeight: 700, letterSpacing: "0.03em", textTransform: "uppercase", padding: "2px 8px", borderRadius: "999px", backgroundColor: s.bg, color: s.fg, border: `1px solid ${s.bd}`, flexShrink: 0 }}>{s.label}</span>;
}

function LikelihoodChip({ likelihood, rate }: { likelihood: string; rate: number | null }) {
  const tone = likelihood === "high" ? { fg: "var(--good)", bd: "var(--good-line)", bg: "var(--good-tint)" }
    : likelihood === "low" ? { fg: "var(--ink-subtle)", bd: "var(--border)", bg: "var(--surface-3)" }
    : { fg: "var(--warning)", bd: "var(--warning-muted)", bg: "var(--warning-muted)" };
  return <span style={{ fontFamily: MONO, fontSize: "11px", fontWeight: 700, padding: "2px 9px", borderRadius: "999px", backgroundColor: tone.bg, color: tone.fg, border: `1px solid ${tone.bd}` }}>{likelihood}{rate != null ? ` · ${Math.round(rate * 100)}%` : ""}</span>;
}

function SectionLabel({ children, icon, tone }: { children: React.ReactNode; icon: string; tone: "good" | "bad" | "muted" }) {
  const color = tone === "good" ? "var(--good)" : tone === "bad" ? "var(--danger)" : "var(--ink-subtle)";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "7px", marginBottom: "10px" }}>
      <i className={`ph-fill ${icon}`} style={{ fontSize: "14px", color }} aria-hidden="true" />
      <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink)" }}>{children}</span>
    </div>
  );
}

const linkBtn: React.CSSProperties = { background: "none", border: "none", cursor: "pointer", fontSize: "12.5px", fontWeight: 600, color: "var(--blue)", fontFamily: "var(--font-geist-sans)", display: "inline-flex", alignItems: "center", gap: "6px", padding: 0 };
const backBtn: React.CSSProperties = { background: "none", border: "none", cursor: "pointer", fontSize: "12.5px", fontWeight: 500, color: "var(--ink-subtle)", fontFamily: "var(--font-geist-sans)" };
const backLink: React.CSSProperties = { display: "inline-flex", alignItems: "center", gap: "7px", marginBottom: "18px", background: "none", border: "1px solid var(--border)", borderRadius: "8px", padding: "7px 13px", cursor: "pointer", fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, color: "var(--ink-muted)" };
