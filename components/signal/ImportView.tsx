"use client";

// Import & verify — THE FLAGSHIP. Paste any prospect list (names, domains, or an
// Apollo / ZoomInfo / CRM export). We verify each is a real, fitting company against
// YOUR fit definition, grade real need, find the dated timing signal, predict conversion
// from the cross-customer memory, and remember it. The receipt LEADS with what we killed
// (the thing Claude + Apollo cannot show you). Real data only, honest states, no em-dashes.

import { useState } from "react";
import { CockpitNav } from "./CockpitNav";
import { RunPanel, SegmentBar, type RunStep } from "./viz";
import { SectionGuide } from "./SectionGuide";
import type { ImportResult, KilledEntry, VerifiedEntry, KillCategory, ImportProgress } from "@/lib/companion/import";
import type { ContactVerifyResult, ContactRowResult, ContactFlagKind, ContactVerifyProgress } from "@/lib/companion/verify-contacts";

const MONO = "var(--font-geist-mono)";
type Nav = "companion" | "accounts" | "ask" | "signals" | "competitor-signals" | "integrations" | "import" | "agent" | "playbook" | "customers" | "settings";

const SAMPLE = `Coinbase
Georgia Tech
Stripe
lodash
the community
Ramp
kubernetes`;

// The real pipeline stages, driven LIVE by SSE events from the engine (real status +
// real counts as each step completes, never a timer). Keys match lib/companion/import.ts.
const STAGES: { key: ImportProgress["stage"]; label: string }[] = [
  { key: "read", label: "Reading your list" },
  { key: "verify", label: "Verifying each is a real company" },
  { key: "fit", label: "Grading real need against your fit" },
  { key: "signal", label: "Finding the dated timing signal" },
  { key: "predict", label: "Predicting conversion from memory" },
];

type StageState = Record<string, { status: "running" | "done"; detail?: string }>;

const CAT_LABEL: Record<KillCategory, string> = {
  academic: "academic", oss: "open source", person: "a person",
  generic: "generic", "no-fit": "no real need", "not-a-company": "not a company", unverified: "unverified",
};

// ── Contacts mode ──
const CONTACT_STAGES: { key: ContactVerifyProgress["stage"]; label: string }[] = [
  { key: "read", label: "Reading your export" },
  { key: "email", label: "Checking each email can be delivered" },
  { key: "company", label: "Verifying each company is real" },
  { key: "fit", label: "Grading fit against your ICP" },
  { key: "title", label: "Confirming each is a buyer, not a board seat" },
];

const CONTACT_SAMPLE = `name,title,email,company
Priya Menon,VP Data Platform,priya@snowflake.com,Snowflake
Jordan Lee,Board Member,jordan@databricks.com,Databricks
Sam Rivera,Growth Lead,sam.rivera@gmail.com,Wanderlog
,,info@stripe.com,Stripe
Dana Cruz,Data Engineer,dana@nosuchdomain-zzq.io,Nowhere Inc
Alex Park,PhD Student,alex@gatech.edu,Georgia Tech`;

const FLAG_LABEL: Record<ContactFlagKind, string> = {
  "junk-company": "not a company", academic: "academic", "not-a-company": "not a company",
  "no-fit": "no fit", "non-buyer-title": "not a buyer",
  "no-mx": "bad email", "bad-email": "bad email", "role-address": "role address",
  "personal-email": "personal inbox", "no-email": "no email",
};

export function ImportView({ accessToken, email, onNavigate, onOpenAccount }: {
  accessToken: string; email: string;
  onNavigate: (tab: Nav) => void;
  onOpenAccount: (a: { id: string; name: string }) => void;
}) {
  const [mode, setMode] = useState<"companies" | "contacts">("companies");
  const [raw, setRaw] = useState("");
  const [phase, setPhase] = useState<"idle" | "running" | "done" | "error">("idle");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [contactResult, setContactResult] = useState<ContactVerifyResult | null>(null);
  const [persisted, setPersisted] = useState<{ added: number; merged: number } | null>(null);
  const [error, setError] = useState("");
  const [stages, setStages] = useState<StageState>({});

  function switchMode(m: "companies" | "contacts") {
    if (m === mode || phase === "running") return;
    setMode(m); setRaw(""); setPhase("idle"); setResult(null); setContactResult(null); setError(""); setStages({});
  }

  async function verify() {
    if (phase === "running" || !raw.trim()) return;
    setPhase("running"); setError(""); setResult(null); setContactResult(null); setPersisted(null); setStages({});
    try {
      const res = await fetch(mode === "contacts" ? "/api/companion/contact-verify" : "/api/companion/import", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ list: raw }),
      });
      // A non-stream response (401 / 429 / 400 / 500) carries a JSON { error }.
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({} as Record<string, unknown>));
        setError(String((data as { error?: unknown }).error || `Request failed (${res.status}).`));
        setPhase("error");
        return;
      }
      // Read the SSE stream: real stage events drive the run-panel; `done` carries the receipt.
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let settled = false;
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
            if (mode === "contacts") {
              setContactResult(ev.result as unknown as ContactVerifyResult);
            } else {
              setResult(ev.result as unknown as ImportResult);
              setPersisted((ev.persisted as { added: number; merged: number }) ?? null);
            }
            setPhase("done");
            settled = true;
          } else if (ev.type === "error") {
            setError(String(ev.error || "Could not verify the list."));
            setPhase("error");
            settled = true;
          }
        }
      }
      if (!settled) { setError("The verification stream ended early. Please try again."); setPhase("error"); }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not verify the list.");
      setPhase("error");
    }
  }

  function reset() { setPhase("idle"); setResult(null); setContactResult(null); setError(""); setPersisted(null); }

  const isContacts = mode === "contacts";

  return (
    <div style={{ backgroundColor: "var(--surface-2)", minHeight: "100vh" }}>
      <div style={{ display: "flex", alignItems: "stretch" }}>
        <CockpitNav active="import" email={email} onNavigate={onNavigate} />

        <main style={{ flex: 1, minWidth: 0, backgroundColor: "var(--surface-1)", padding: "40px max(24px, 3vw) 80px" }}>
          <div style={{ maxWidth: "860px", margin: "0 auto" }}>

            {/* Header */}
            <div style={{ marginBottom: "8px", display: "flex", alignItems: "center", gap: "9px" }}>
              <span style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--blue)" }}>
                Import & verify
              </span>
            </div>
            <h1 style={{ margin: "0 0 8px", fontFamily: "var(--font-display, var(--font-geist-sans))", fontSize: "26px", fontWeight: 800, letterSpacing: "-0.02em", color: "var(--ink)" }}>
              {isContacts ? "Check your contact list before you send." : "Paste a list. See which are real."}
            </h1>
            <p style={{ margin: "0 0 20px", fontSize: "14.5px", color: "var(--ink-muted)", lineHeight: 1.6, maxWidth: "640px" }}>
              {isContacts
                ? "Paste an Apollo / ZoomInfo / CRM export. We re-verify what you already have: can the email be delivered, is the company real and a fit, is the title a real buyer. The wrong ones get caught here, not in your reply rate."
                : "Names, domains, or an Apollo / ZoomInfo / CRM export. We verify each is a real, fitting company against your own definition, grade real need, find the dated timing signal, and remember what converts. The junk gets caught here, not in your sending queue."}
            </p>

            {/* Mode toggle — verify a company list, or re-verify a contact export */}
            <div style={{ display: "inline-flex", gap: "3px", padding: "3px", borderRadius: "11px", border: "1px solid var(--border)", backgroundColor: "var(--surface-2)", marginBottom: "22px" }}>
              <ModeToggle active={!isContacts} onClick={() => switchMode("companies")} icon="ph-buildings" label="Companies" />
              <ModeToggle active={isContacts} onClick={() => switchMode("contacts")} icon="ph-address-book" label="Contacts" />
            </div>

            {(phase === "idle" || phase === "error") && (
              <SectionGuide
                id={isContacts ? "contact-verify" : "import"}
                title={isContacts ? "How contact verify works" : "How import + verify works"}
                hue="var(--hue-green)"
                steps={isContacts ? [
                  "Paste your Apollo / ZoomInfo / CRM export (name, title, email, company), a CSV or emails one per line.",
                  "Each contact is re-checked: can the email be delivered, is the company real and a fit, is the title a buyer, not a board seat.",
                  "You get a receipt that leads with what to drop and why, so you never mail a bounce or a board member.",
                ] : [
                  "Paste any list of companies, or an Apollo / ZoomInfo / CRM export, one per line or a CSV.",
                  "Each is checked against real public evidence: is it a real company, does it fit you, is there a live timing signal.",
                  "You get a receipt that leads with what got filtered out and why, so you never mail the junk.",
                ]}
              />
            )}

            {/* Input — idle/error only. During the run we show the live work; when done, the receipt leads. */}
            {(phase === "idle" || phase === "error") && (
              <div style={{ border: "1px solid var(--border)", borderRadius: "14px", backgroundColor: "var(--surface-1)", padding: "16px", boxShadow: "var(--shadow-card)" }}>
                <textarea
                  value={raw}
                  onChange={(e) => setRaw(e.target.value)}
                  placeholder={isContacts
                    ? `Paste your contact export (a CSV with name, title, email, company), or emails one per line. For example:\n${CONTACT_SAMPLE}`
                    : `Paste one company per line, or a CSV. For example:\n${SAMPLE}`}
                  spellCheck={false}
                  rows={9}
                  style={{ width: "100%", resize: "vertical", fontFamily: MONO, fontSize: "13px", lineHeight: 1.7, color: "var(--ink)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "10px", padding: "12px 14px", outline: "none", boxSizing: "border-box" }}
                />
                <div style={{ display: "flex", alignItems: "center", gap: "12px", marginTop: "13px", flexWrap: "wrap" }}>
                  <button onClick={() => void verify()} disabled={!raw.trim()} className="ds-press" style={{
                    display: "inline-flex", alignItems: "center", gap: "8px",
                    backgroundColor: "var(--blue)", color: "#fff", border: "none", borderRadius: "10px", padding: "11px 20px",
                    fontFamily: "var(--font-geist-sans)", fontSize: "14px", fontWeight: 600,
                    cursor: !raw.trim() ? "default" : "pointer", boxShadow: "var(--accent-shadow)", opacity: !raw.trim() ? 0.55 : 1,
                  }}>
                    <i className="ph-fill ph-shield-check" style={{ fontSize: "15px" }} aria-hidden="true" />
                    {isContacts ? "Verify these contacts" : "Verify this list"}
                  </button>
                  <button onClick={() => setRaw(isContacts ? CONTACT_SAMPLE : SAMPLE)} style={{ background: "none", border: "none", cursor: "pointer", fontSize: "12.5px", fontWeight: 500, color: "var(--ink-subtle)", fontFamily: "var(--font-geist-sans)" }}>
                    Try a sample
                  </button>
                </div>
              </div>
            )}

            {phase === "error" && (
              <p style={{ margin: "14px 0 0", fontSize: "13px", fontWeight: 500, color: "var(--danger)" }}>{error}</p>
            )}

            {/* Live run-panel — the engine's real stages, streamed (the "show the work" moment) */}
            {phase === "running" && (
              <RunPanel
                title={isContacts ? "Verifying your contacts" : "Verifying your list"}
                steps={(isContacts ? CONTACT_STAGES : STAGES).map((s): RunStep => ({ label: s.label, status: stages[s.key]?.status ?? "pending", detail: stages[s.key]?.detail }))}
                footer={isContacts ? "Checking each email, company, and title against real evidence, not guessing." : "Checking each company against real public evidence, not guessing. This takes a moment."}
              />
            )}

            {/* THE RECEIPT */}
            {phase === "done" && !isContacts && result && (
              <Receipt result={result} persisted={persisted} onReset={reset} onOpenAccount={onOpenAccount} />
            )}
            {phase === "done" && isContacts && contactResult && (
              <ContactReceipt result={contactResult} onReset={reset} />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

// ─── The verification receipt ───────────────────────────────────────────────────

function Receipt({ result, persisted, onReset, onOpenAccount }: {
  result: ImportResult;
  persisted: { added: number; merged: number } | null;
  onReset: () => void;
  onOpenAccount: (a: { id: string; name: string }) => void;
}) {
  const { summary, killed, verified, unknown, notes } = result;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>

      {/* Headline metric — waste avoided leads */}
      <div style={{ border: "1px solid var(--border)", borderRadius: "16px", backgroundColor: "var(--surface-1)", padding: "22px 24px", boxShadow: "var(--shadow-card)" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: "10px", flexWrap: "wrap" }}>
          <span style={{ fontFamily: "var(--font-display, var(--font-geist-sans))", fontSize: "34px", fontWeight: 800, color: "var(--ink)", letterSpacing: "-0.02em", lineHeight: 1 }}>
            {summary.verifiedCount}
          </span>
          <span style={{ fontSize: "15px", color: "var(--ink-muted)" }}>
            of {summary.total} are real, fitting buyers.
          </span>
          {summary.killedCount > 0 && (
            <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: "7px", fontFamily: MONO, fontSize: "12px", fontWeight: 700, color: "var(--danger)", backgroundColor: "var(--danger-muted)", border: "1px solid var(--danger-line)", borderRadius: "999px", padding: "5px 12px" }}>
              <i className="ph-fill ph-funnel" style={{ fontSize: "12px" }} aria-hidden="true" />
              {summary.killedCount} filtered out · {summary.wasteAvoidedPct}% waste avoided
            </span>
          )}
        </div>
        <SegmentBar
          style={{ marginTop: "16px" }}
          height={12}
          segments={[
            { value: summary.verifiedCount, tone: "good", label: "Verified" },
            { value: summary.killedCount, tone: "bad", label: "Filtered out" },
            { value: unknown.length, tone: "neutral", label: "Couldn't verify" },
          ]}
        />
        {persisted && (persisted.added > 0 || persisted.merged > 0) && (
          <p style={{ margin: "12px 0 0", fontSize: "12.5px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>
            <i className="ph ph-bookmark-simple" style={{ fontSize: "12px", marginRight: "5px", color: "var(--ink-subtle)" }} aria-hidden="true" />
            Remembered in your accounts ({persisted.added} new{persisted.merged ? `, ${persisted.merged} updated` : ""}). Mark one won or lost and DevSignal learns which shapes convert for you.
          </p>
        )}
        <button onClick={onReset} style={{ marginTop: "14px", background: "none", border: "none", cursor: "pointer", fontSize: "12.5px", fontWeight: 600, color: "var(--blue)", fontFamily: "var(--font-geist-sans)", display: "inline-flex", alignItems: "center", gap: "6px", padding: 0 }}>
          <i className="ph ph-arrow-counter-clockwise" style={{ fontSize: "13px" }} aria-hidden="true" />
          Verify another list
        </button>
      </div>

      {/* FILTERED OUT — leads, because this is what nobody else shows you */}
      {killed.length > 0 && (
        <section>
          <SectionLabel icon="ph-x-circle" tone="bad">Filtered out ({killed.length})</SectionLabel>
          <p style={{ margin: "0 0 12px", fontSize: "12.5px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>
            These would have wasted your time. Each was dropped for a real, checkable reason.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: "7px" }}>
            {killed.map((k) => <KilledRow key={k.name} k={k} />)}
          </div>
        </section>
      )}

      {/* VERIFIED */}
      {verified.length > 0 && (
        <section>
          <SectionLabel icon="ph-check-circle" tone="good">Verified buyers ({verified.length})</SectionLabel>
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {verified.map((v) => <VerifiedCard key={v.id} v={v} onOpen={() => onOpenAccount({ id: v.id, name: v.name })} />)}
          </div>
        </section>
      )}

      {/* COULD NOT VERIFY — honest */}
      {unknown.length > 0 && (
        <section>
          <SectionLabel icon="ph-question" tone="muted">Could not verify ({unknown.length})</SectionLabel>
          <p style={{ margin: "0 0 10px", fontSize: "12.5px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>
            We would rather say so than guess. Try these again shortly.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "7px" }}>
            {unknown.map((u) => (
              <span key={u.name} style={{ fontFamily: MONO, fontSize: "12px", color: "var(--ink-muted)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "8px", padding: "5px 10px" }}>
                {u.name}
              </span>
            ))}
          </div>
        </section>
      )}

      {/* Honest operational notes */}
      {notes.length > 0 && (
        <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: "14px", display: "flex", flexDirection: "column", gap: "6px" }}>
          {notes.map((n, i) => (
            <p key={i} style={{ margin: 0, fontSize: "11.5px", color: "var(--ink-placeholder)", lineHeight: 1.5, fontFamily: MONO }}>{n}</p>
          ))}
        </div>
      )}
    </div>
  );
}

function KilledRow({ k }: { k: KilledEntry }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "11px", padding: "10px 13px", borderRadius: "10px", backgroundColor: "var(--surface-2)", border: "1px solid var(--border-subtle)" }}>
      <i className="ph-fill ph-x-circle" style={{ fontSize: "16px", color: "var(--danger)", opacity: 0.75, flexShrink: 0 }} aria-hidden="true" />
      <span style={{ fontFamily: MONO, fontSize: "13px", fontWeight: 600, color: "var(--ink-subtle)", textDecoration: "line-through", textDecorationColor: "var(--danger)", flexShrink: 0 }}>
        {k.name}
      </span>
      <span style={{ fontSize: "9.5px", fontWeight: 700, color: "var(--ink-placeholder)", border: "1px solid var(--border)", borderRadius: "999px", padding: "2px 7px", flexShrink: 0 }}>
        {CAT_LABEL[k.category]}
      </span>
      <span style={{ fontSize: "12.5px", color: "var(--ink-muted)", marginLeft: "auto", textAlign: "right", lineHeight: 1.4 }}>
        {k.reason}
      </span>
    </div>
  );
}

function VerifiedCard({ v, onOpen }: { v: VerifiedEntry; onOpen: () => void }) {
  return (
    <div style={{ border: "1px solid var(--border)", borderRadius: "13px", backgroundColor: "var(--surface-1)", padding: "16px 18px", boxShadow: "var(--shadow-card)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
        <i className="ph-fill ph-check-circle" style={{ fontSize: "17px", color: "var(--good)", flexShrink: 0 }} aria-hidden="true" />
        <span style={{ fontSize: "15px", fontWeight: 700, color: "var(--ink)" }}>{v.name}</span>
        {v.companyType && <span style={{ fontSize: "12px", color: "var(--ink-subtle)" }}>{v.companyType}</span>}
        <FitChip band={v.fitBand} />
        <button onClick={onOpen} style={{ marginLeft: "auto", background: "none", border: "none", cursor: "pointer", fontSize: "12px", fontWeight: 600, color: "var(--blue)", fontFamily: "var(--font-geist-sans)", display: "inline-flex", alignItems: "center", gap: "4px", flexShrink: 0 }}>
          Open <i className="ph ph-arrow-right" style={{ fontSize: "12px" }} aria-hidden="true" />
        </button>
      </div>

      {v.fitReasons.length > 0 && (
        <ul style={{ margin: "10px 0 0", padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "4px" }}>
          {v.fitReasons.slice(0, 3).map((r, i) => (
            <li key={i} style={{ display: "flex", gap: "8px", fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
              <span style={{ color: "var(--ink-placeholder)", flexShrink: 0 }}>·</span>{r}
            </li>
          ))}
        </ul>
      )}

      {/* Dated timing signal (only when we actually found one) */}
      {v.signal && (
        <div style={{ marginTop: "11px", display: "flex", alignItems: "flex-start", gap: "9px", padding: "9px 12px", borderRadius: "9px", backgroundColor: "var(--good-tint)", border: "1px solid var(--good-line)" }}>
          <i className="ph-fill ph-lightning" style={{ fontSize: "13px", color: "var(--good)", marginTop: "2px", flexShrink: 0 }} aria-hidden="true" />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: "12.5px", color: "var(--ink)", lineHeight: 1.5 }}>{v.signal.text}</div>
            <div style={{ marginTop: "3px", display: "flex", alignItems: "center", gap: "8px", fontFamily: MONO, fontSize: "11px", color: "var(--ink-subtle)" }}>
              <span>{v.signal.type || "signal"}{v.signal.date ? ` · ${v.signal.date}` : " · date unknown"}</span>
              {v.signal.sourceUrl && (
                <a href={v.signal.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ color: "var(--blue)", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: "3px" }}>
                  source <i className="ph ph-arrow-up-right" style={{ fontSize: "10px" }} aria-hidden="true" />
                </a>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Conversion likelihood — always honest about N + source */}
      <div style={{ marginTop: "11px", display: "flex", alignItems: "center", gap: "9px", flexWrap: "wrap" }}>
        <span style={{ fontSize: "9.5px", fontWeight: 700, color: "var(--ink-placeholder)" }}>
          Conversion
        </span>
        <LikelihoodChip likelihood={v.conversion.likelihood} rate={v.conversion.conversionRate} />
        <span style={{ fontSize: "11.5px", color: "var(--ink-subtle)", lineHeight: 1.4 }}>{v.conversion.basis}</span>
      </div>
    </div>
  );
}

// ─── Small chips ────────────────────────────────────────────────────────────────

function FitChip({ band }: { band: VerifiedEntry["fitBand"] }) {
  const map = {
    strong: { label: "strong fit", bg: "var(--good-tint)", fg: "var(--good)", bd: "var(--good-line)" },
    weak: { label: "weak fit", bg: "var(--warning-muted)", fg: "var(--warning)", bd: "var(--warning-muted)" },
    none: { label: "no fit", bg: "var(--surface-3)", fg: "var(--ink-subtle)", bd: "var(--border)" },
  } as const;
  // null band = verified real but need NOT graded this run. Label it "not graded"
  // (not "verified") so it can never be skimmed as a positive fit verdict.
  const s = band ? map[band] : { label: "not graded", bg: "var(--surface-3)", fg: "var(--ink-muted)", bd: "var(--border)" };
  return (
    <span style={{ fontSize: "10px", fontWeight: 700, letterSpacing: "0.03em", textTransform: "uppercase", padding: "2px 8px", borderRadius: "999px", backgroundColor: s.bg, color: s.fg, border: `1px solid ${s.bd}`, flexShrink: 0 }}>
      {s.label}
    </span>
  );
}

function LikelihoodChip({ likelihood, rate }: { likelihood: string; rate: number | null }) {
  const tone = likelihood === "high" ? { fg: "var(--good)", bd: "var(--good-line)", bg: "var(--good-tint)" }
    : likelihood === "low" ? { fg: "var(--ink-subtle)", bd: "var(--border)", bg: "var(--surface-3)" }
    : { fg: "var(--warning)", bd: "var(--warning-muted)", bg: "var(--warning-muted)" };
  return (
    <span style={{ fontFamily: MONO, fontSize: "11px", fontWeight: 700, padding: "2px 9px", borderRadius: "999px", backgroundColor: tone.bg, color: tone.fg, border: `1px solid ${tone.bd}` }}>
      {likelihood}{rate != null ? ` · ${Math.round(rate * 100)}%` : ""}
    </span>
  );
}

function SectionLabel({ children, icon, tone }: { children: React.ReactNode; icon: string; tone: "good" | "bad" | "muted" }) {
  const color = tone === "good" ? "var(--good)" : tone === "bad" ? "var(--danger)" : "var(--ink-subtle)";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "7px", marginBottom: "10px" }}>
      <i className={`ph-fill ${icon}`} style={{ fontSize: "14px", color }} aria-hidden="true" />
      <span style={{ fontSize: "11px", fontWeight: 700, color: "var(--ink)" }}>
        {children}
      </span>
    </div>
  );
}

function ModeToggle({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: string; label: string }) {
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

// ─── The contact-verify receipt (tri-state, leads with the flags) ────────────────

function ContactReceipt({ result, onReset }: { result: ContactVerifyResult; onReset: () => void }) {
  const { summary, reachable, flagged, unverified, notes } = result;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "24px" }}>

      {/* Headline — reachable of total; flagged waste leads the pill */}
      <div style={{ border: "1px solid var(--border)", borderRadius: "16px", backgroundColor: "var(--surface-1)", padding: "22px 24px", boxShadow: "var(--shadow-card)" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: "10px", flexWrap: "wrap" }}>
          <span style={{ fontFamily: "var(--font-display, var(--font-geist-sans))", fontSize: "34px", fontWeight: 800, color: "var(--ink)", letterSpacing: "-0.02em", lineHeight: 1 }}>
            {summary.reachable}
          </span>
          <span style={{ fontSize: "15px", color: "var(--ink-muted)" }}>
            of {summary.total} are reachable buyers.
          </span>
          {summary.flagged > 0 && (
            <span style={{ marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: "7px", fontFamily: MONO, fontSize: "12px", fontWeight: 700, color: "var(--danger)", backgroundColor: "var(--danger-muted)", border: "1px solid var(--danger-line)", borderRadius: "999px", padding: "5px 12px" }}>
              <i className="ph-fill ph-funnel" style={{ fontSize: "12px" }} aria-hidden="true" />
              {summary.flagged} flagged · {summary.wastePct}% you would have wasted
            </span>
          )}
        </div>
        <SegmentBar
          style={{ marginTop: "16px" }}
          height={12}
          segments={[
            { value: summary.reachable, tone: "good", label: "Reachable" },
            { value: summary.flagged, tone: "bad", label: "Flagged" },
            { value: summary.unverified, tone: "neutral", label: "Couldn't verify" },
          ]}
        />
        <button onClick={onReset} style={{ marginTop: "14px", background: "none", border: "none", cursor: "pointer", fontSize: "12.5px", fontWeight: 600, color: "var(--blue)", fontFamily: "var(--font-geist-sans)", display: "inline-flex", alignItems: "center", gap: "6px", padding: 0 }}>
          <i className="ph ph-arrow-counter-clockwise" style={{ fontSize: "13px" }} aria-hidden="true" />
          Verify another list
        </button>
      </div>

      {/* FLAGGED — leads */}
      {flagged.length > 0 && (
        <section>
          <SectionLabel icon="ph-x-circle" tone="bad">Flagged ({flagged.length})</SectionLabel>
          <p style={{ margin: "0 0 12px", fontSize: "12.5px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>
            Do not send to these as they are. Each has a real, checkable problem.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {flagged.map((c, i) => <ContactRow key={i} c={c} variant="flagged" />)}
          </div>
        </section>
      )}

      {/* REACHABLE */}
      {reachable.length > 0 && (
        <section>
          <SectionLabel icon="ph-check-circle" tone="good">Reachable buyers ({reachable.length})</SectionLabel>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {reachable.map((c, i) => <ContactRow key={i} c={c} variant="reachable" />)}
          </div>
        </section>
      )}

      {/* COULD NOT VERIFY */}
      {unverified.length > 0 && (
        <section>
          <SectionLabel icon="ph-question" tone="muted">Could not verify ({unverified.length})</SectionLabel>
          <p style={{ margin: "0 0 10px", fontSize: "12.5px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>
            We would rather say so than guess. Try again shortly, or set your ICP so we can grade fit.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {unverified.map((c, i) => <ContactRow key={i} c={c} variant="unverified" />)}
          </div>
        </section>
      )}

      {/* Honest ceiling + operational notes */}
      <div style={{ borderTop: "1px solid var(--border-subtle)", paddingTop: "14px", display: "flex", flexDirection: "column", gap: "6px" }}>
        <p style={{ margin: 0, fontSize: "11.5px", color: "var(--ink-placeholder)", lineHeight: 1.5, fontFamily: MONO }}>
          We confirm the company is real and a fit, the title is a buyer, and the email domain accepts mail. Per-mailbox deliverability and whether they still work there need a live source (an Apollo key), coming next.
        </p>
        {notes.map((n, i) => (
          <p key={i} style={{ margin: 0, fontSize: "11.5px", color: "var(--ink-placeholder)", lineHeight: 1.5, fontFamily: MONO }}>{n}</p>
        ))}
      </div>
    </div>
  );
}

function ContactRow({ c, variant }: { c: ContactRowResult; variant: "flagged" | "reachable" | "unverified" }) {
  const icon = variant === "reachable" ? { name: "ph-check-circle", color: "var(--good)" }
    : variant === "flagged" ? { name: "ph-warning-circle", color: "var(--danger)" }
    : { name: "ph-question", color: "var(--ink-subtle)" };
  const who = c.name || c.email.email || c.company || "Unknown contact";
  const sub = [c.title, c.company].filter(Boolean).join(" · ");
  return (
    <div style={{ padding: "12px 14px", borderRadius: "11px", backgroundColor: variant === "reachable" ? "var(--surface-1)" : "var(--surface-2)", border: "1px solid var(--border-subtle)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
        <i className={`ph-fill ${icon.name}`} style={{ fontSize: "16px", color: icon.color, flexShrink: 0 }} aria-hidden="true" />
        <span style={{ fontSize: "14px", fontWeight: 700, color: "var(--ink)" }}>{who}</span>
        {sub && <span style={{ fontSize: "12.5px", color: "var(--ink-subtle)" }}>{sub}</span>}
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
          <EmailBadge e={c.email} />
          <FitChip band={c.fitBand} />
        </div>
      </div>
      {c.email.email && (
        <div style={{ marginTop: "5px", marginLeft: "26px", fontFamily: MONO, fontSize: "11.5px", color: "var(--ink-subtle)" }}>{c.email.email}</div>
      )}
      {c.flags.length > 0 && (
        <div style={{ marginTop: "8px", marginLeft: "26px", display: "flex", flexDirection: "column", gap: "5px" }}>
          {c.flags.map((f, i) => (
            <div key={i} style={{ display: "flex", alignItems: "baseline", gap: "8px", fontSize: "12px", color: "var(--ink-muted)", lineHeight: 1.45 }}>
              <span style={{ fontSize: "9px", fontWeight: 700, color: "var(--danger)", backgroundColor: "var(--danger-muted)", border: "1px solid var(--danger-line)", borderRadius: "999px", padding: "1px 7px", flexShrink: 0, whiteSpace: "nowrap" }}>{FLAG_LABEL[f.kind]}</span>
              <span>{f.reason}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function EmailBadge({ e }: { e: ContactRowResult["email"] }) {
  const map: Record<string, { label: string; fg: string; bg: string; bd: string; icon: string }> = {
    "deliverable-work": { label: "work email", fg: "var(--good)", bg: "var(--good-tint)", bd: "var(--good-line)", icon: "ph-envelope" },
    "personal-inbox": { label: "personal", fg: "var(--warning)", bg: "var(--warning-muted)", bd: "var(--warning-muted)", icon: "ph-envelope" },
    "role-address": { label: "role address", fg: "var(--warning)", bg: "var(--warning-muted)", bd: "var(--warning-muted)", icon: "ph-users" },
    "no-mx": { label: "no mail server", fg: "var(--danger)", bg: "var(--danger-muted)", bd: "var(--danger-line)", icon: "ph-envelope-simple" },
    "malformed": { label: "invalid", fg: "var(--danger)", bg: "var(--danger-muted)", bd: "var(--danger-line)", icon: "ph-warning" },
    "no-email": { label: "no email", fg: "var(--ink-subtle)", bg: "var(--surface-3)", bd: "var(--border)", icon: "ph-minus" },
  };
  const s = map[e.verdict] ?? map["no-email"];
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "10px", fontWeight: 700, padding: "2px 8px", borderRadius: "999px", backgroundColor: s.bg, color: s.fg, border: `1px solid ${s.bd}`, whiteSpace: "nowrap" }}>
      <i className={`ph ${s.icon}`} style={{ fontSize: "10px" }} aria-hidden="true" /> {s.label}
    </span>
  );
}

