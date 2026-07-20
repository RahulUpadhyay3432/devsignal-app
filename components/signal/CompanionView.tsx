"use client";

// Companion — the primary decision surface.
// It owns the flow: look at who is engaging your repo, run the analysis in place,
// and hand you the one move per account. Shows how it got there (an honest run
// flowchart + a per-account trace of the real chain) and what it has learned from
// your wins. Lead with the read, hide depth behind a click, one primary action.

import { useCallback, useEffect, useState } from "react";
import { StrategyCard } from "@/components/companion/StrategyCard";
import { useIcpPrefill } from "@/lib/signal/useIcpPrefill";
import type { AccountRead, Pipeline } from "@/lib/companion/accounts";
import type { CompanionResult } from "@/lib/companion/types";

const MONO = "var(--font-geist-mono)";

// Read a response as JSON without blowing up when the server returns HTML (a 404
// page, a dev error overlay). Returns a friendly error instead of "Unexpected token <".
async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error(res.ok ? "The server returned an unexpected response." : `Request failed (${res.status}). Try again.`);
  }
}

// Accept a full GitHub URL or owner/name and reduce to owner/name for the scan.
function normalizeRepo(v: string): string {
  const t = v.trim();
  const m = t.match(/github\.com\/([^/]+\/[^/?#]+)/i);
  return (m ? m[1] : t).replace(/\.git$/i, "").replace(/^\/+|\/+$/g, "");
}

interface DeepState {
  loading: boolean;
  result?: CompanionResult;
  error?: string;
}

interface DraftState {
  loading?: boolean;
  message?: string;
  error?: string;
}

export function CompanionView({
  accessToken,
  onGoToSignals,
}: {
  accessToken: string;
  onGoToSignals: () => void;
}) {
  const prefill = useIcpPrefill(accessToken);

  const [loading, setLoading] = useState(true);
  const [analysing, setAnalysing] = useState(false);
  const [reads, setReads] = useState<AccountRead[]>([]);
  const [pipeline, setPipeline] = useState<Pipeline | null>(null);
  const [learning, setLearning] = useState<string | null>(null);
  const [error, setError] = useState("");

  // Editable targeting (seeded from the prefill once it loads).
  const [repo, setRepo] = useState("");
  const [kwText, setKwText] = useState("");
  const [desc, setDesc] = useState("");
  const [editing, setEditing] = useState(false);

  const [openId, setOpenId] = useState<string | null>(null);
  const [deep, setDeep] = useState<Record<string, DeepState>>({});
  const [drafts, setDrafts] = useState<Record<string, DraftState>>({});

  useEffect(() => {
    if (prefill.loaded) {
      setRepo(normalizeRepo(prefill.repo));
      setKwText(prefill.keywords.join(", "));
      setDesc(prefill.desc);
    }
  }, [prefill.loaded, prefill.repo, prefill.keywords, prefill.desc]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/companion/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      });
      const data = await readJson(res);
      if (data.error) setError(String(data.error));
      else {
        setReads((data.reads as AccountRead[]) ?? []);
        setPipeline((data.pipeline as Pipeline) ?? null);
        setLearning((data.learning as string | null) ?? null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your accounts. Try again in a moment.");
    } finally {
      setLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void load();
  }, [load]);

  async function analyse() {
    const keywords = kwText.split(",").map((k) => k.trim()).filter(Boolean);
    if (!keywords.length) {
      setError("Add at least one keyword so the scan knows what to look for.");
      setEditing(true);
      return;
    }
    setAnalysing(true);
    setError("");
    try {
      const res = await fetch("/api/signal/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ icp: { description: desc, keywords, repo: normalizeRepo(repo) } }),
      });
      const data = await readJson(res);
      if (!res.ok) throw new Error(String(data.error ?? "Scan failed."));
      setEditing(false);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Analysis failed.");
    } finally {
      setAnalysing(false);
    }
  }

  async function openAccount(id: string) {
    if (openId === id) { setOpenId(null); return; }
    setOpenId(id);
    if (deep[id]?.result || deep[id]?.loading) return;

    setDeep((d) => ({ ...d, [id]: { loading: true } }));
    try {
      const res = await fetch("/api/companion/account", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ id }),
      });
      const data = (await readJson(res)) as unknown as CompanionResult & { error?: string };
      if (data.error) setDeep((d) => ({ ...d, [id]: { loading: false, error: data.error } }));
      else setDeep((d) => ({ ...d, [id]: { loading: false, result: data } }));
    } catch {
      setDeep((d) => ({ ...d, [id]: { loading: false, error: "Couldn't build the card. Try again." } }));
    }
  }

  // Draft the message — the one approved new feature. Grounds the outreach in the
  // account's real signals server-side (/api/companion/draft).
  async function draftMessage(id: string, move: string) {
    setDrafts((d) => ({ ...d, [id]: { loading: true } }));
    try {
      const res = await fetch("/api/companion/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ id, move }),
      });
      const data = await readJson(res);
      if (data.error) setDrafts((d) => ({ ...d, [id]: { error: String(data.error) } }));
      else setDrafts((d) => ({ ...d, [id]: { message: String(data.message ?? "") } }));
    } catch {
      setDrafts((d) => ({ ...d, [id]: { error: "Couldn't draft the message. Try again." } }));
    }
  }

  function setDraftText(id: string, message: string) {
    setDrafts((d) => ({ ...d, [id]: { message } }));
  }

  const hasResults = reads.length > 0;
  const dateLabel = new Date().toLocaleDateString("en-GB", { weekday: "long", month: "long", day: "numeric" });

  return (
    <div style={{ maxWidth: "760px" }}>
      <div style={{ marginBottom: "20px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "11.5px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "7px" }}>
          <span style={{ color: "var(--blue)" }}>●</span> {dateLabel}
        </div>
        <h1 style={{ fontSize: "28px", fontWeight: 700, letterSpacing: "-0.03em", color: "var(--ink)", margin: "0 0 6px" }}>
          Your read
        </h1>
        <p style={{ fontSize: "14.5px", color: "var(--ink-muted)", margin: 0, lineHeight: 1.5 }}>
          {hasResults
            ? `${reads.length} ${reads.length === 1 ? "account" : "accounts"} ranked by signal. Start at the top.`
            : "I look at the companies engaging your repo and give you the one move per account."}
        </p>
      </div>

      {error && <Muted tone="danger" style={{ marginBottom: "16px" }}>{error}</Muted>}

      {loading && <Muted>Reading your accounts…</Muted>}

      {/* ── Results ─────────────────────────────────────────────────────────── */}
      {!loading && hasResults && (
        <>
          {pipeline && <RunFlowchart pipeline={pipeline} learning={learning} />}

          <div style={{ display: "flex", flexDirection: "column", gap: "12px", marginTop: "20px" }}>
            {reads.map((r, i) => (
              <AccountRow
                key={r.id}
                read={r}
                rank={i + 1}
                top={i === 0}
                open={openId === r.id}
                deep={deep[r.id]}
                draft={drafts[r.id]}
                onToggle={() => openAccount(r.id)}
                onDraft={() => draftMessage(r.id, r.headlineMove)}
                onEditDraft={(text) => setDraftText(r.id, text)}
              />
            ))}
          </div>

          <div style={{ marginTop: "20px" }}>
            <button onClick={analyse} disabled={analysing} style={linkBtn}>
              {analysing ? "Re-analysing…" : "Re-analyse with the latest signals"}
            </button>
          </div>
        </>
      )}

      {/* ── No analysis yet: run it here, no punt ───────────────────────────── */}
      {!loading && !hasResults && !analysing && !prefill.loaded && <Muted>Checking your targeting…</Muted>}
      {!loading && !hasResults && (analysing || prefill.loaded) && (
        <TargetingPanel
          ready={prefill.hasTargeting}
          analysing={analysing}
          editing={editing || !prefill.hasTargeting}
          repo={repo}
          kwText={kwText}
          onRepo={setRepo}
          onKw={setKwText}
          onEdit={() => setEditing(true)}
          onAnalyse={analyse}
          onGoToSignals={onGoToSignals}
          loadedNoTargeting={prefill.loaded && !prefill.hasTargeting}
        />
      )}

      {/* Secondary entry: the lookup tool */}
      {!loading && (
        <div style={{ marginTop: "28px", paddingTop: "16px", borderTop: "1px solid var(--border-subtle)" }}>
          <a href="/companion" style={{ fontFamily: MONO, fontSize: "12px", color: "var(--ink-subtle)", textDecoration: "none" }}>
            Targeting a specific company instead? Look up a company →
          </a>
        </div>
      )}
    </div>
  );
}

// ─── The run flowchart + learning (honest "how it worked") ──────────────────────

function RunFlowchart({ pipeline, learning }: { pipeline: Pipeline; learning: string | null }) {
  const sources = pipeline.sources.length ? pipeline.sources.join(", ") : "your signals";
  return (
    <div
      style={{
        border: "1px solid var(--border-subtle)",
        borderRadius: "var(--radius-xl)",
        backgroundColor: "var(--surface-2)",
        padding: "14px 16px",
      }}
    >
      <div style={{ fontSize: "10px", color: "var(--ink-subtle)", marginBottom: "10px" }}>
        How this run worked
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
        <FlowNode>{sources}</FlowNode>
        <Arrow />
        <FlowNode>resolved {pipeline.resolved} {pipeline.resolved === 1 ? "company" : "companies"}</FlowNode>
        <Arrow />
        <FlowNode>ranked by score</FlowNode>
        <Arrow />
        <FlowNode>top {pipeline.shown} {pipeline.shown === 1 ? "move" : "moves"}</FlowNode>
      </div>
      <p style={{ fontSize: "12.5px", color: "var(--ink-muted)", margin: "12px 0 0", lineHeight: 1.5 }}>
        <span style={{ fontSize: "10px", color: "var(--blue)", marginRight: "8px" }}>
          Learned
        </span>
        {learning || "I will learn which signals convert as you mark accounts won."}
      </p>
    </div>
  );
}

function FlowNode({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ fontFamily: MONO, fontSize: "11px", color: "var(--ink)", backgroundColor: "var(--surface-1)", border: "1px solid var(--border-subtle)", borderRadius: "6px", padding: "3px 8px" }}>
      {children}
    </span>
  );
}

function Arrow() {
  return <span style={{ color: "var(--ink-subtle)", fontSize: "12px" }}>→</span>;
}

// ─── Account row + per-account trace ────────────────────────────────────────────

function AccountRow({ read, rank, top, open, deep, draft, onToggle, onDraft, onEditDraft }: {
  read: AccountRead; rank: number; top: boolean; open: boolean; deep?: DeepState; draft?: DraftState;
  onToggle: () => void; onDraft: () => void; onEditDraft: (text: string) => void;
}) {
  return (
    <div className="ds-soft-card" style={{ borderRadius: "14px", overflow: "hidden", animation: top ? "rise .5s cubic-bezier(.22,1,.36,1) both" : undefined }}>
      <button
        onClick={onToggle}
        className="ws-row"
        style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", cursor: "pointer", padding: "18px 20px 4px", display: "flex", alignItems: "flex-start", gap: "13px" }}
      >
        <span style={{ flexShrink: 0, fontFamily: MONO, fontSize: "12.5px", fontWeight: 700, color: "var(--ink-placeholder)", fontVariantNumeric: "tabular-nums", paddingTop: "9px" }}>
          {String(rank).padStart(2, "0")}
        </span>
        <AccountMark name={read.name} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <span style={{ fontSize: "18px", fontWeight: 700, letterSpacing: "-0.02em", color: "var(--ink)" }}>{read.name}</span>
            <TierPill engagement={read.engagement} top={top} />
          </div>
          <p style={{ fontSize: "14.5px", color: "var(--ink-muted)", margin: "8px 0 0", lineHeight: 1.55 }}>{read.read}</p>
        </div>
        <span style={{ flexShrink: 0, fontFamily: MONO, fontSize: "12px", color: "var(--ink-subtle)", paddingTop: "9px", whiteSpace: "nowrap" }}>
          {open ? "Close" : "Full play →"}
        </span>
      </button>

      {/* the move block — always visible, with Draft the message */}
      <div style={{ padding: "12px 20px 18px" }}>
        <MoveBlock move={read.headlineMove} draft={draft} onDraft={onDraft} onEditDraft={onEditDraft} />
      </div>

      {open && (
        <div style={{ padding: "0 20px 18px", borderTop: "1px solid var(--border-subtle)" }}>
          <Trace read={read} deep={deep} />
          <div style={{ marginTop: "16px" }}>
            {deep?.loading && <Muted>Building the full play…</Muted>}
            {deep?.error && <Muted tone="danger">{deep.error}</Muted>}
            {deep?.result && (deep.result.matched && deep.result.card
              ? <StrategyCard result={deep.result} />
              : <Muted>{deep.result.note || "No precedent in the corpus fits this account."}</Muted>)}
          </div>
        </div>
      )}
    </div>
  );
}

function AccountMark({ name }: { name: string }) {
  const colors = ["#1C2B4A", "#7A3FA8", "#3F6B8A", "#B5742A", "#2E7D6B"];
  const c = colors[(name.charCodeAt(0) || 0) % colors.length];
  return (
    <div style={{ width: "34px", height: "34px", borderRadius: "9px", backgroundColor: c, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 700, fontSize: "14px", flexShrink: 0 }}>
      {(name[0] || "?").toUpperCase()}
    </div>
  );
}

function TierPill({ engagement, top }: { engagement: string; top: boolean }) {
  const label = engagement || (top ? "Act now" : "Tracking");
  if (top) {
    return (
      <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", backgroundColor: "var(--blue)", color: "#fff", fontSize: "11px", fontWeight: 700, padding: "3px 9px", borderRadius: "999px" }}>
        <i className="ph-fill ph-lightning" style={{ fontSize: "10px" }} aria-hidden="true" /> {label}
      </span>
    );
  }
  return (
    <span style={{ display: "inline-flex", alignItems: "center", backgroundColor: "var(--surface-3)", color: "var(--ink-muted)", fontSize: "11px", fontWeight: 700, padding: "3px 9px", borderRadius: "999px", border: "1px solid var(--border)" }}>
      {label}
    </span>
  );
}

// ─── The move block + Draft the message (Use / Edit / Regenerate) ───────────────

function MoveBlock({ move, draft, onDraft, onEditDraft }: {
  move: string; draft?: DraftState; onDraft: () => void; onEditDraft: (text: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const msg = draft?.message;
  async function use() {
    if (!msg) return;
    try { await navigator.clipboard.writeText(msg); } catch { /* clipboard blocked */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }
  return (
    <div style={{ border: "1.5px solid var(--blue-border)", borderRadius: "13px", background: "linear-gradient(180deg, var(--blue-muted), var(--surface-1) 78%)", padding: "14px 16px", display: "flex", flexDirection: "column", gap: "11px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "11px", fontWeight: 700, color: "var(--blue-hover)" }}>
        <i className="ph-fill ph-arrow-bend-down-right" style={{ fontSize: "13px" }} aria-hidden="true" /> The move
      </div>
      <p style={{ margin: 0, fontSize: "14.5px", lineHeight: 1.55, color: "var(--ink)" }}>{move}</p>

      {!msg && (
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <button onClick={onDraft} disabled={draft?.loading} className="ds-press" style={{
            display: "inline-flex", alignItems: "center", gap: "7px", alignSelf: "flex-start",
            backgroundColor: "var(--blue)", color: "#fff", border: "none", borderRadius: "9px",
            padding: "10px 16px", fontFamily: "var(--font-geist-sans)", fontSize: "13.5px", fontWeight: 600,
            cursor: draft?.loading ? "default" : "pointer", boxShadow: "var(--accent-shadow)",
          }}>
            <i className="ph-fill ph-pen-nib" style={{ fontSize: "14px" }} aria-hidden="true" />
            {draft?.loading ? "Drafting…" : "Draft the message"}
          </button>
          {draft?.error && <Muted tone="danger">{draft.error}</Muted>}
        </div>
      )}

      {msg && (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "10.5px", fontWeight: 600, color: "var(--blue-hover)" }}>
            <i className="ph-fill ph-sparkle" style={{ fontSize: "11px" }} aria-hidden="true" /> Drafted reply
            <span style={{ marginLeft: "auto", fontFamily: "var(--font-geist-sans)", fontSize: "10px", fontWeight: 700, color: "var(--blue-hover)", border: "1px solid var(--blue-border)", borderRadius: "999px", padding: "2px 8px", textTransform: "none", letterSpacing: 0 }}>Needs approval</span>
          </div>
          <textarea
            value={msg}
            onChange={(e) => onEditDraft(e.target.value)}
            rows={4}
            style={{ width: "100%", resize: "vertical", fontFamily: "var(--font-geist-sans)", fontSize: "13px", lineHeight: 1.55, color: "var(--ink)", backgroundColor: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: "10px", padding: "11px 13px", outline: "none", boxSizing: "border-box" }}
          />
          <div style={{ display: "flex", gap: "9px", alignItems: "center" }}>
            <button onClick={use} className="ds-press" style={{
              display: "inline-flex", alignItems: "center", gap: "7px",
              backgroundColor: "var(--blue)", color: "#fff", border: "none", borderRadius: "9px",
              padding: "9px 15px", fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, cursor: "pointer",
            }}>
              <i className={copied ? "ph-fill ph-check" : "ph-fill ph-paper-plane-tilt"} style={{ fontSize: "13px" }} aria-hidden="true" />
              {copied ? "Copied" : "Use this message"}
            </button>
            <button onClick={onDraft} disabled={draft?.loading} style={{
              backgroundColor: "var(--surface-1)", color: "var(--ink)", border: "1px solid var(--border)", borderRadius: "9px",
              padding: "9px 14px", fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, cursor: draft?.loading ? "default" : "pointer",
            }}>
              {draft?.loading ? "Drafting…" : "Regenerate"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// The honest per-account chain: every node is real data from the run.
function Trace({ read, deep }: { read: AccountRead; deep?: DeepState }) {
  const precedent = deep?.result?.precedentCompany;
  const precedentNode = deep?.loading ? "finding the precedent…" : precedent ? precedent : "in the full play below";
  const steps: { label: string; value: string }[] = [
    { label: "Signal found", value: read.signalDetail },
    { label: "Company resolved", value: `${read.name} (via ${read.via})` },
    { label: "Why it matters", value: read.read },
    { label: "The move", value: read.headlineMove },
    { label: "Precedent", value: precedentNode },
  ];
  return (
    <div style={{ marginTop: "16px" }}>
      <div style={{ fontSize: "10px", color: "var(--ink-subtle)", marginBottom: "10px" }}>
        How I got here
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        {steps.map((s, i) => (
          <div key={s.label} style={{ display: "flex", gap: "10px" }}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0 }}>
              <span style={{ width: "7px", height: "7px", borderRadius: "50%", backgroundColor: "var(--blue)", marginTop: "5px" }} />
              {i < steps.length - 1 && <span style={{ width: "1px", flex: 1, backgroundColor: "var(--border)", margin: "2px 0" }} />}
            </div>
            <div style={{ paddingBottom: i < steps.length - 1 ? "12px" : 0, minWidth: 0 }}>
              <div style={{ fontSize: "10px", color: "var(--ink-subtle)" }}>{s.label}</div>
              <div style={{ fontSize: "13px", color: "var(--ink)", marginTop: "2px", lineHeight: 1.45 }}>{s.value}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── No-analysis-yet panel (run it here, never a dead end) ──────────────────────

function TargetingPanel({
  ready, analysing, editing, repo, kwText, onRepo, onKw, onEdit, onAnalyse, onGoToSignals, loadedNoTargeting,
}: {
  ready: boolean; analysing: boolean; editing: boolean; repo: string; kwText: string;
  onRepo: (v: string) => void; onKw: (v: string) => void; onEdit: () => void; onAnalyse: () => void;
  onGoToSignals: () => void; loadedNoTargeting: boolean;
}) {
  return (
    <div style={{ border: "1px solid var(--border-subtle)", borderRadius: "12px", backgroundColor: "var(--surface-1)", padding: "22px" }}>
      <p style={{ fontSize: "14px", color: "var(--ink)", margin: "0 0 4px", fontWeight: 500 }}>
        {ready ? "Ready to run" : "Tell me what you are tracking"}
      </p>
      <p style={{ fontSize: "13px", color: "var(--ink-muted)", margin: "0 0 16px", lineHeight: 1.5 }}>
        {ready
          ? "I'll look at who is starring, forking, and hiring around your repo, then give you the move for each."
          : "Point me at your repo and the keywords that describe who you sell to. I'll find who is engaging and what to do about it."}
      </p>

      {analysing ? (
        <Muted>Reading your stargazers, resolving companies, finding the move…</Muted>
      ) : (
        <>
          {editing ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginBottom: "16px" }}>
              <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <FieldLabel>Your repo (owner/name)</FieldLabel>
                <input value={repo} onChange={(e) => onRepo(e.target.value)} placeholder="datazip-inc/olake" style={inputStyle} />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <FieldLabel>Keywords (comma separated)</FieldLabel>
                <input value={kwText} onChange={(e) => onKw(e.target.value)} placeholder="postgres, cdc, iceberg" style={inputStyle} />
              </label>
            </div>
          ) : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "16px", alignItems: "center" }}>
              {repo && <Chip>{repo}</Chip>}
              {kwText.split(",").map((k) => k.trim()).filter(Boolean).map((k) => <Chip key={k}>{k}</Chip>)}
              <button onClick={onEdit} style={linkBtn}>edit targeting</button>
            </div>
          )}

          <button onClick={onAnalyse} style={primaryBtn}>Analyse my accounts →</button>

          {loadedNoTargeting && (
            <p style={{ fontSize: "12px", color: "var(--ink-subtle)", margin: "14px 0 0" }}>
              Prefer the full setup?{" "}
              <button onClick={onGoToSignals} style={{ ...linkBtn, fontSize: "12px" }}>Open Signals</button>
            </p>
          )}
        </>
      )}
    </div>
  );
}

// ─── Atoms ──────────────────────────────────────────────────────────────────────

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ fontFamily: MONO, fontSize: "11px", color: "var(--ink-muted)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border-subtle)", borderRadius: "6px", padding: "3px 8px" }}>
      {children}
    </span>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <span style={{ fontSize: "11px", fontWeight: 500, color: "var(--ink-subtle)" }}>{children}</span>;
}

function Muted({ children, tone, style }: { children: React.ReactNode; tone?: "danger"; style?: React.CSSProperties }) {
  return <p style={{ fontSize: "13px", color: tone === "danger" ? "var(--danger)" : "var(--ink-muted)", margin: 0, lineHeight: 1.5, ...style }}>{children}</p>;
}

const inputStyle: React.CSSProperties = {
  width: "100%", fontFamily: "inherit", fontSize: "14px", color: "var(--ink)",
  backgroundColor: "var(--surface-1)", border: "1px solid var(--border-subtle)",
  borderRadius: "var(--radius-md)", padding: "10px 12px", outline: "none",
};

const primaryBtn: React.CSSProperties = {
  fontFamily: MONO, fontSize: "13px", fontWeight: 500, color: "#fff",
  backgroundColor: "var(--primary)", border: "none", borderRadius: "var(--radius-md)",
  padding: "9px 16px", cursor: "pointer",
};

const linkBtn: React.CSSProperties = {
  fontFamily: MONO, fontSize: "12px", color: "var(--blue)", background: "none",
  border: "none", cursor: "pointer", padding: 0, textDecoration: "none",
};
