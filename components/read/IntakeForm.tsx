"use client";

// Upfront intake — one page, everything visible. The WEBSITE is the anchor (the
// read works for any GTM team, not just dev tools); the GitHub repo is optional.
// We also take what you sell, the roles you sell into (searchable dropdown +
// add-your-own), competitors (name + website + optional repo), and a deck (URL or
// PDF, read in the browser). Only the website is required; everything else
// sharpens the first read. Warm-light tokens, Phosphor, no em-dashes.

import { useState, useRef, useMemo, useEffect } from "react";
import type { ReadChallenge } from "@/lib/read/types";

const ROLE_SUGGESTIONS = [
  "Data engineer", "Platform engineer", "Analytics engineer", "ML engineer",
  "DevOps / SRE", "Backend engineer", "Infrastructure engineer", "Developer experience",
  "Data scientist", "Developer advocate", "Growth", "Sales engineer",
  "Revenue / GTM", "Marketing", "Product manager", "Founder / exec",
];

// The 7 GTM challenges, in the founder's words. Picking one tells the read exactly
// what to diagnose instead of guessing.
const CHALLENGE_OPTIONS: { value: ReadChallenge; label: string }[] = [
  { value: "awareness",      label: "Barely anyone knows us" },
  { value: "search",         label: "We don't show up in search" },
  { value: "community",      label: "No real community yet" },
  { value: "activation",     label: "Signups, but weak usage" },
  { value: "prioritization", label: "Too many leads, who to chase?" },
  { value: "intent",         label: "Can't tell who's ready to buy" },
  { value: "competitive",    label: "Losing to a competitor" },
];

export interface IntakeValue {
  website: string;
  repo: string;
  productLine: string;
  roles: string[];
  competitors: { name: string; website: string; repo: string }[];
  deckUrl: string;
  deckText: string;
  challenges: ReadChallenge[];
  worked: string;
  notWorked: string;
  goal: string;
}

// Extract text from a PDF entirely in the browser, so nothing is uploaded or stored.
async function extractPdfText(file: File): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  // Version-matched worker from a CDN keeps bundling simple under Turbopack.
  pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;
  const buf = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data: buf }).promise;
  const out: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    out.push(content.items.map((it) => ("str" in it ? it.str : "")).join(" "));
    if (out.join(" ").length > 24000) break; // plenty for positioning; keep it bounded
  }
  return out.join("\n").replace(/\s+\n/g, "\n").trim();
}

export function IntakeForm({ busy, error, onSubmit }: {
  busy: boolean;
  error: string | null;
  onSubmit: (v: IntakeValue) => void;
}) {
  const [website, setWebsite] = useState("");
  const [repo, setRepo] = useState("");
  const [productLine, setProductLine] = useState("");
  const [roles, setRoles] = useState<string[]>([]);
  const [competitors, setCompetitors] = useState<{ name: string; website: string; repo: string }[]>([{ name: "", website: "", repo: "" }]);
  const [deckUrl, setDeckUrl] = useState("");
  const [deckText, setDeckText] = useState("");
  const [deckFileName, setDeckFileName] = useState("");
  const [deckStatus, setDeckStatus] = useState<"idle" | "reading" | "ready" | "error">("idle");
  const fileRef = useRef<HTMLInputElement>(null);
  const [challenges, setChallenges] = useState<ReadChallenge[]>([]);
  const [worked, setWorked] = useState("");
  const [notWorked, setNotWorked] = useState("");
  const [goal, setGoal] = useState("");
  // Guided build: one focused chapter at a time. 0 = Company, 1 = Situation, 2 = Depth.
  // Each step trades a little input for a deeper read; only the website is ever required.
  const [step, setStep] = useState(0);
  const toggleChallenge = (c: ReadChallenge) => setChallenges((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));

  const setComp = (i: number, patch: Partial<{ name: string; website: string; repo: string }>) =>
    setCompetitors((prev) => prev.map((c, idx) => (idx === i ? { ...c, ...patch } : c)));
  const addComp = () => setCompetitors((prev) => (prev.length >= 3 ? prev : [...prev, { name: "", website: "", repo: "" }]));
  const removeComp = (i: number) => setCompetitors((prev) => (prev.length <= 1 ? [{ name: "", website: "", repo: "" }] : prev.filter((_, idx) => idx !== i)));

  async function onPickDeck(file: File) {
    setDeckFileName(file.name);
    setDeckUrl("");
    setDeckStatus("reading");
    try {
      const text = await extractPdfText(file);
      setDeckText(text);
      setDeckStatus(text ? "ready" : "error");
    } catch {
      setDeckText("");
      setDeckStatus("error");
    }
  }

  const websiteOk = /\.[a-z]{2,}/i.test(website.trim());

  const submit = () => {
    if (busy || !websiteOk) return;
    onSubmit({
      website: website.trim(),
      repo: repo.trim(),
      productLine: productLine.trim(),
      roles,
      competitors: competitors
        .map((c) => ({ name: c.name.trim(), website: c.website.trim(), repo: c.repo.trim() }))
        .filter((c) => c.name || c.website || c.repo),
      deckUrl: deckUrl.trim(),
      deckText: deckText.trim(),
      challenges,
      worked: worked.trim(),
      notWorked: notWorked.trim(),
      goal: goal.trim(),
    });
  };

  const STEP_META = [
    { key: "Company", title: "Start with your company", sub: "This is what we anchor the read on." },
    { key: "Situation", title: "What you're working against", sub: "Tell us the real challenge and we diagnose it, instead of guessing. We weigh what you say above anything we infer." },
    { key: "Depth", title: "Go deeper", sub: "Optional sources that sharpen the read: who you sell to, who you're up against, and how you pitch." },
  ];

  return (
    <div style={{ maxWidth: "640px", margin: "0 auto", width: "100%", fontFamily: "var(--font-geist-sans)", color: "var(--ink)" }}>
      <h1 style={{ fontSize: "26px", fontWeight: 700, letterSpacing: "-0.03em", margin: "0 0 6px", textAlign: "center" }}>Build your read</h1>
      <p style={{ fontSize: "14.5px", color: "var(--ink-muted)", lineHeight: 1.55, margin: "0 0 24px", textAlign: "center" }}>
        The more you tell us about your world, the sharper your read. Only your website is required, everything else is optional and every field you add makes the read better.
      </p>

      <div className="ds-soft-card" style={{ borderRadius: "14px", padding: "22px 24px", display: "flex", flexDirection: "column", gap: "20px" }}>
        {/* Progress — system status: where you are in the build (Nielsen #1) */}
        <Progress step={step} labels={STEP_META.map((s) => s.key)} />

        {/* Step header */}
        <div>
          <h2 style={{ margin: 0, fontSize: "18px", fontWeight: 700, letterSpacing: "-0.02em", color: "var(--ink)" }}>{STEP_META[step].title}</h2>
          <p style={{ margin: "5px 0 0", fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.5 }}>{STEP_META[step].sub}</p>
        </div>

        {/* Step body — keyed so each chapter fades in (information, not decoration) */}
        <div key={step} style={{ display: "flex", flexDirection: "column", gap: "20px", animation: "ds-row-in 280ms cubic-bezier(0.16,1,0.3,1) both" }}>

          {/* ── Step 1: Your company ─────────────────────────────────────────── */}
          {step === 0 && (
            <>
              <Field label="Your website" required>
                <input
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && websiteOk) { e.preventDefault(); setStep(1); } }}
                  placeholder="yourcompany.com"
                  style={inputStyle}
                  autoFocus
                />
              </Field>
              <Field label="GitHub repo" optional hint="Unlocks who stars, runs, and hires off your repo. We try to find it from your website if you leave it blank.">
                <input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="github.com/your-org/your-repo" style={inputStyle} />
              </Field>
              <Field label="What you sell, in one line" optional>
                <input value={productLine} onChange={(e) => setProductLine(e.target.value)} placeholder="Open-source change-data-capture for Apache Iceberg." style={inputStyle} />
              </Field>
            </>
          )}

          {/* ── Step 2: Your situation ───────────────────────────────────────── */}
          {step === 1 && (
            <>
              <Field label="What's the challenge you're feeling?" hint="Pick any that fit.">
                <div style={{ display: "flex", flexWrap: "wrap", gap: "7px" }}>
                  {CHALLENGE_OPTIONS.map((c) => {
                    const on = challenges.includes(c.value);
                    return (
                      <button key={c.value} type="button" onClick={() => toggleChallenge(c.value)} style={{
                        fontSize: "12.5px", fontWeight: 600, borderRadius: "8px", padding: "6px 11px", cursor: "pointer", fontFamily: "inherit",
                        color: on ? "#fff" : "var(--ink-muted)",
                        backgroundColor: on ? "var(--blue)" : "var(--surface-1)",
                        border: on ? "1px solid var(--blue)" : "1px solid var(--border)",
                      }}>{c.label}</button>
                    );
                  })}
                </div>
              </Field>
              <Field label="Your goal this quarter" optional>
                <input value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="e.g. 20 activated teams, or our first 5 paying customers" style={inputStyle} />
              </Field>
              <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
                <div style={{ flex: "1 1 200px", minWidth: 0 }}>
                  <Field label="What's worked so far?" optional>
                    <textarea value={worked} onChange={(e) => setWorked(e.target.value)} rows={2} placeholder="e.g. founder DMs to data engineers, a talk that drove our first signups" style={areaStyle} />
                  </Field>
                </div>
                <div style={{ flex: "1 1 200px", minWidth: 0 }}>
                  <Field label="What hasn't worked?" optional>
                    <textarea value={notWorked} onChange={(e) => setNotWorked(e.target.value)} rows={2} placeholder="e.g. paid LinkedIn ads burned budget, generic cold email got ignored" style={areaStyle} />
                  </Field>
                </div>
              </div>
            </>
          )}

          {/* ── Step 3: Go deeper ────────────────────────────────────────────── */}
          {step === 2 && (
            <>
              <Field label="Target roles you sell into" optional hint="Search or add your own. Drives who we watch for hiring.">
                <RoleSelect roles={roles} onChange={setRoles} />
              </Field>
              <Field label="Competitors" optional hint="We read their site and look for co-mentions. Add a repo to scan their audience too. Up to 3.">
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {competitors.map((c, i) => (
                    <div key={i} style={{ display: "flex", flexDirection: "column", gap: "6px", padding: "10px", borderRadius: "10px", border: "1px solid var(--border)", backgroundColor: "var(--surface-2)" }}>
                      <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                        <input value={c.name} onChange={(e) => setComp(i, { name: e.target.value })} placeholder="Competitor name" style={{ ...inputStyle, flex: 1 }} />
                        <button type="button" onClick={() => removeComp(i)} aria-label="Remove" style={{ background: "none", border: "none", cursor: "pointer", color: "var(--ink-subtle)", padding: "4px", display: "flex" }}>
                          <i className="ph ph-x" style={{ fontSize: "14px" }} aria-hidden="true" />
                        </button>
                      </div>
                      <div style={{ display: "flex", gap: "8px" }}>
                        <input value={c.website} onChange={(e) => setComp(i, { website: e.target.value })} placeholder="their website (optional)" style={{ ...inputStyle, flex: 1 }} />
                        <input value={c.repo} onChange={(e) => setComp(i, { repo: e.target.value })} placeholder="their repo (optional)" style={{ ...inputStyle, flex: 1 }} />
                      </div>
                    </div>
                  ))}
                  {competitors.length < 3 && (
                    <button type="button" onClick={addComp} style={{ alignSelf: "flex-start", background: "none", border: "none", cursor: "pointer", fontFamily: "inherit", fontSize: "12.5px", fontWeight: 600, color: "var(--blue-hover)", display: "inline-flex", alignItems: "center", gap: "5px", padding: "2px 0" }}>
                      <i className="ph ph-plus" style={{ fontSize: "12px" }} aria-hidden="true" /> Add competitor
                    </button>
                  )}
                </div>
              </Field>
              <Field label="Deck or positioning doc" optional hint="A link or a PDF. We read it to compare how you describe yourself vs the market.">
                <input
                  value={deckUrl}
                  onChange={(e) => { setDeckUrl(e.target.value); if (e.target.value) { setDeckText(""); setDeckFileName(""); setDeckStatus("idle"); } }}
                  placeholder="https://... (Notion, Slides, Figma)"
                  style={inputStyle}
                />
                <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "8px", flexWrap: "wrap" }}>
                  <span style={{ fontSize: "12px", color: "var(--ink-subtle)" }}>or</span>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    style={{ background: "none", border: "1px solid var(--border)", cursor: "pointer", padding: "5px 11px", borderRadius: "8px", fontFamily: "inherit", fontSize: "12.5px", fontWeight: 600, color: "var(--ink-muted)", display: "inline-flex", alignItems: "center", gap: "6px" }}
                  >
                    <i className="ph ph-file-pdf" style={{ fontSize: "14px" }} aria-hidden="true" /> Choose PDF
                  </button>
                  {deckStatus === "reading" && <span style={{ fontSize: "12px", color: "var(--ink-subtle)" }}>Reading {deckFileName}…</span>}
                  {deckStatus === "ready" && <span style={{ fontSize: "12px", color: "var(--blue-hover)" }}><i className="ph-fill ph-check" style={{ fontSize: "12px" }} aria-hidden="true" /> {deckFileName} read</span>}
                  {deckStatus === "error" && <span style={{ fontSize: "12px", color: "var(--danger)" }}>Couldn&apos;t read that PDF. Try a link instead.</span>}
                  <input ref={fileRef} type="file" accept="application/pdf,.pdf" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) void onPickDeck(f); }} />
                </div>
              </Field>
            </>
          )}
        </div>

        {error && <p style={{ margin: 0, fontSize: "13px", color: "var(--danger)" }}>{error}</p>}

        {/* Nav — one primary per screen; Back + a quiet skip give control (Nielsen #3) */}
        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginTop: "2px" }}>
          {step > 0 && (
            <button type="button" onClick={() => setStep((s) => s - 1)} className="ds-press" style={{
              height: "44px", padding: "0 16px", borderRadius: "10px", border: "1px solid var(--border-strong)",
              backgroundColor: "var(--surface-1)", color: "var(--ink-muted)", fontFamily: "inherit", fontSize: "14px", fontWeight: 600,
              cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "7px",
            }}>
              <i className="ph ph-arrow-left" style={{ fontSize: "14px" }} aria-hidden="true" /> Back
            </button>
          )}

          {step < 2 ? (
            <button type="button" onClick={() => { if (step === 0 && !websiteOk) return; setStep((s) => s + 1); }} disabled={step === 0 && !websiteOk} className="ds-press" style={{
              flex: 1, height: "44px", borderRadius: "10px", border: "none", cursor: step === 0 && !websiteOk ? "not-allowed" : "pointer",
              backgroundColor: "var(--blue)", color: "#fff", fontFamily: "inherit", fontSize: "15px", fontWeight: 600,
              display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "8px",
              opacity: step === 0 && !websiteOk ? 0.5 : 1, boxShadow: step === 0 && !websiteOk ? "none" : "var(--accent-shadow)",
            }}>
              Continue <i className="ph ph-arrow-right" style={{ fontSize: "14px" }} aria-hidden="true" />
            </button>
          ) : (
            <button onClick={submit} disabled={busy || !websiteOk} className="ds-press" style={{
              flex: 1, height: "44px", borderRadius: "10px", border: "none", cursor: busy || !websiteOk ? "default" : "pointer",
              backgroundColor: "var(--blue)", color: "#fff", fontFamily: "inherit", fontSize: "15px", fontWeight: 600,
              display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "8px",
              opacity: !websiteOk ? 0.6 : 1, boxShadow: "var(--accent-shadow)",
            }}>
              <i className={`ph-fill ${busy ? "ph-spinner-gap" : "ph-magic-wand"}`} style={{ fontSize: "16px", animation: busy ? "spin-slow 700ms linear infinite" : undefined }} aria-hidden="true" />
              {busy ? "Reading your world…" : "Build my read"}
            </button>
          )}
        </div>

        {/* Quiet skip on the optional steps — never trapped, website-only stays fast */}
        {step > 0 && step < 2 && (
          <button type="button" onClick={submit} disabled={busy || !websiteOk} style={{
            alignSelf: "center", background: "none", border: "none", cursor: busy || !websiteOk ? "default" : "pointer",
            fontFamily: "inherit", fontSize: "12.5px", color: "var(--ink-subtle)", textDecoration: "underline", textUnderlineOffset: "2px", padding: "0",
          }}>
            skip to my read
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Searchable role dropdown (filter as you type + add-your-own) ───────────────

function RoleSelect({ roles, onChange }: { roles: string[]; onChange: (next: string[]) => void }) {
  const [draft, setDraft] = useState("");
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const add = (r: string) => { const v = r.trim(); if (v && !roles.includes(v)) onChange([...roles, v]); setDraft(""); setOpen(false); };
  const remove = (r: string) => onChange(roles.filter((x) => x !== r));

  const matches = useMemo(() => {
    const q = draft.trim().toLowerCase();
    return ROLE_SUGGESTIONS.filter((r) => !roles.includes(r) && (!q || r.toLowerCase().includes(q)));
  }, [draft, roles]);

  const exact = ROLE_SUGGESTIONS.some((r) => r.toLowerCase() === draft.trim().toLowerCase());
  const canAddCustom = draft.trim().length > 1 && !exact && !roles.some((r) => r.toLowerCase() === draft.trim().toLowerCase());

  // Close the dropdown on outside click.
  useEffect(() => {
    function onDoc(e: MouseEvent) { if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false); }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  return (
    <div ref={wrapRef} style={{ position: "relative" }}>
      {roles.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "7px", marginBottom: "9px" }}>
          {roles.map((r) => (
            <span key={r} style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "12.5px", fontWeight: 600, borderRadius: "8px", padding: "5px 9px", color: "var(--blue-hover)", backgroundColor: "var(--blue-muted)", border: "1px solid var(--blue-border)" }}>
              {r}
              <button type="button" onClick={() => remove(r)} aria-label={`Remove ${r}`} style={{ background: "none", border: "none", cursor: "pointer", color: "var(--blue-hover)", padding: 0, display: "flex" }}>
                <i className="ph ph-x" style={{ fontSize: "11px" }} aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}

      <input
        value={draft}
        onChange={(e) => { setDraft(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); if (matches.length) add(matches[0]); else if (canAddCustom) add(draft); }
          if (e.key === "Escape") setOpen(false);
        }}
        placeholder="Search roles, or type your own and press Enter"
        style={{ ...inputStyle, fontSize: "13px" }}
      />

      {open && (matches.length > 0 || canAddCustom) && (
        <div style={{
          position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, zIndex: 20,
          maxHeight: "208px", overflowY: "auto", borderRadius: "10px",
          border: "1px solid var(--border)", backgroundColor: "var(--surface-1)", boxShadow: "0 8px 24px rgba(0,0,0,.10)",
          padding: "5px",
        }}>
          {matches.map((r) => (
            <button key={r} type="button" onMouseDown={(e) => { e.preventDefault(); add(r); }} style={dropdownRow}>
              {r}
            </button>
          ))}
          {canAddCustom && (
            <button type="button" onMouseDown={(e) => { e.preventDefault(); add(draft); }} style={{ ...dropdownRow, color: "var(--blue-hover)", fontWeight: 600 }}>
              <i className="ph ph-plus" style={{ fontSize: "12px", marginRight: "6px" }} aria-hidden="true" />
              Add &ldquo;{draft.trim()}&rdquo;
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// Progress — the build's system status: which chapter you're on, how many remain.
function Progress({ step, labels }: { step: number; labels: string[] }) {
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
        <span style={{ fontSize: "11px", fontWeight: 600, color: "var(--ink-subtle)" }}>
          Step {step + 1} of {labels.length}
        </span>
        <span style={{ fontSize: "12px", fontWeight: 600, color: "var(--blue-hover)" }}>{labels[step]}</span>
      </div>
      <div style={{ display: "flex", gap: "6px" }}>
        {labels.map((_, i) => (
          <div key={i} style={{ flex: 1, height: "4px", borderRadius: "2px", backgroundColor: i <= step ? "var(--blue)" : "var(--surface-3)", transition: "background-color 250ms ease" }} />
        ))}
      </div>
    </div>
  );
}

function Field({ label, hint, required, optional, children }: { label: string; hint?: string; required?: boolean; optional?: boolean; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ display: "flex", alignItems: "baseline", gap: "8px", marginBottom: "8px", flexWrap: "wrap" }}>
        <span style={{ fontSize: "13px", fontWeight: 600, color: "var(--ink)", whiteSpace: "nowrap", flexShrink: 0 }}>{label}</span>
        {required && (
          <span style={{ fontSize: "9.5px", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--blue-hover)", backgroundColor: "var(--blue-muted)", border: "1px solid var(--blue-border)", borderRadius: "5px", padding: "2px 6px" }}>required</span>
        )}
        {optional && !required && <span style={{ fontSize: "11.5px", color: "var(--ink-subtle)" }}>optional</span>}
        {hint && <span style={{ fontSize: "11.5px", color: "var(--ink-subtle)" }}>{hint}</span>}
      </div>
      {children}
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", fontFamily: "var(--font-geist-sans)", fontSize: "14px",
  color: "var(--ink)", backgroundColor: "var(--surface-1)", border: "1px solid var(--border)",
  borderRadius: "9px", padding: "10px 12px", outline: "none",
};

const areaStyle: React.CSSProperties = { ...inputStyle, fontSize: "13.5px", resize: "vertical", lineHeight: 1.5 };

const dropdownRow: React.CSSProperties = {
  display: "flex", alignItems: "center", width: "100%", textAlign: "left", cursor: "pointer",
  background: "none", border: "none", borderRadius: "7px", padding: "8px 10px",
  fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink)",
};
