"use client";

// Account deep-dive — rebuilt from design screen 04, wired to real data only.
// Three columns: left nav rail + center read + right "THE MOVE". Every word is
// derived from the account's real evidence (lib/companion/deepdive.ts, no LLM) or
// from the existing draft flow. Cells with no real backing (EXTERNAL HIRING / AI
// ANSWERS / PRECEDENT) are dropped, never padded. Thin accounts get an honest
// hold, not a forced draft. No em-dashes in user-facing copy.

import { useCallback, useEffect, useRef, useState } from "react";
import type { Evidence } from "@/lib/signal/types";
import {
  pickWarmestHuman, buildRead, buildCells, buildMoveReasoning, isThin, tierLabel, draftContext, buildTimeline, reachOutWindow,
  type Cell, type ReasonStep, type TimelineEntry, type ReachWindow,
} from "@/lib/companion/deepdive";
import { Streamed, Skeleton, SkeletonText } from "./craft";
import { CockpitNav } from "./CockpitNav";
import { Logo } from "./Logo";

const MONO = "var(--font-geist-mono)";

interface DeepData {
  id: string; name: string; url: string | null; tier: string; score: number;
  status: string; matchedKeywords: string[]; evidence: Evidence[];
  fitBand?: string | null; fitReasons?: string[]; lookalikeOf?: string | null;
}
interface Sibling { id: string; name: string }
interface DraftState { loading?: boolean; message?: string; error?: string }
interface SequenceStep { step: number; channel: string; waitDays: number; subject?: string; body: string }
interface SeqState { loading?: boolean; steps?: SequenceStep[]; error?: string }
// The outreach tracker stage. Mapped to the existing memory primitives: sent/won/lost
// persist to AccountStatus (won/lost feed the outcome loop), replied/meeting log an
// Outreach touch outcome. "lost" == the AccountStatus "dismissed".
type Stage = "tosend" | "sent" | "replied" | "meeting" | "won" | "lost";
function stageFromStatus(status: string): Stage {
  if (status === "won") return "won";
  if (status === "dismissed") return "lost";
  if (status === "contacted") return "sent";
  return "tosend";
}
function stagePayload(s: Stage): Record<string, string> {
  switch (s) {
    case "sent":    return { action: "status", status: "contacted" };
    case "replied": return { action: "outreach", channel: "email", outcome: "replied" };
    case "meeting": return { action: "outreach", channel: "email", outcome: "meeting" };
    case "won":     return { action: "status", status: "won" };
    case "lost":    return { action: "status", status: "dismissed" };
    default:        return { action: "status", status: "pursued" };
  }
}
interface Precedent { company: string; space: string; mechanic: string; outcome: string; sourceUrl: string; context?: string }
interface Facet { kind: "engagement" | "hiring" | "competitor" | "trigger" | "fit"; label: string; detail: string; phrase: string; strength: "strong" | "medium" | "weak"; weight: number; at: string | null }
interface SignalStack { facets: Facet[]; conviction: number; whyNow: string }
interface AnalystPoint { label: string; text: string }
interface TalkingPoint { angle: string; why: string }
interface Contact { handle: string; name: string; company?: string; location?: string; profileUrl?: string; email?: string; emailKind?: "work" | "personal" }
// Confirmed buyer contact from the agent-reach worker (LinkedIn, name+company matched).
interface BuyerContact { name: string; title?: string; company?: string; linkedinUrl?: string; handle?: string; confirmedAt?: string }
// Conversion likelihood from the cross-customer outcome pool (Phase 2).
interface Prediction { likelihood: "high" | "medium" | "low" | "unknown"; conversionRate: number | null; basedOnN: number; source: "outcomes" | "heuristic"; basis: string }
interface RecentSignal { signal: string; date: string | null; sourceUrl: string | null; type: string | null }
interface AnalystState { loading?: boolean; points?: AnalystPoint[]; precedent?: Precedent | null; theirStage?: string | null; recentSignal?: RecentSignal | null; contact?: Contact | null; talkingPoints?: TalkingPoint[]; summary?: string; watchOuts?: string[] }
type Nav = "companion" | "accounts" | "ask" | "signals" | "competitor-signals" | "integrations" | "import" | "agent" | "playbook" | "customers" | "settings";

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try { return JSON.parse(text) as Record<string, unknown>; }
  catch { throw new Error(res.ok ? "Unexpected response." : `Request failed (${res.status}).`); }
}

// Where the deep-dive was opened from, so its nav highlight + breadcrumb reflect the
// origin surface (opening a contact from Customers should not read as "Accounts").
const ORIGIN_LABEL: Partial<Record<Nav, string>> = {
  companion: "Your read", accounts: "Accounts", customers: "Customers",
  signals: "Signals", "competitor-signals": "Competitors", import: "Import", agent: "Agent",
};

export function AccountDeepDive({ id, name, accessToken, email, onNavigate, onClose, origin = "accounts" }: {
  id: string;
  name: string;
  accessToken: string;
  email: string;
  onNavigate: (tab: Nav) => void;
  onClose: () => void;
  origin?: Nav;
}) {
  const [focusId, setFocusId] = useState(id);
  const [focusName, setFocusName] = useState(name);
  const [data, setData] = useState<DeepData | null>(null);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [siblings, setSiblings] = useState<Sibling[]>([]);
  const [buyer, setBuyer] = useState<BuyerContact | null>(null);
  const [conversion, setConversion] = useState<Prediction | null>(null);
  const [caseStudy, setCaseStudy] = useState<Precedent | null>(null); // always-present per-account precedent (deterministic base; the analyst take can upgrade it)
  const [stack, setStack] = useState<SignalStack | null>(null); // deterministic score breakdown (the facet stack behind the why-now score)
  const [chatOpen, setChatOpen] = useState(false); // the "Ask AI" per-account chat side-panel
  const [onePagerOpen, setOnePagerOpen] = useState(false); // the composed, print-ready account brief
  const [draft, setDraft] = useState<DraftState>({});
  const [sequence, setSequence] = useState<SeqState>({});
  const [stage, setStage] = useState<Stage>("tosend");
  const [analyst, setAnalyst] = useState<AnalystState>({});
  const draftRef = useRef<HTMLTextAreaElement>(null);

  const auth = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };

  // Esc returns to "Your read".
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Focused account + the "IN YOUR READ" sibling list, in one cheap fetch
  // (re-fetches when the sidebar switches focus; no LLM cost).
  useEffect(() => {
    let cancelled = false;
    setPhase("loading"); setError(""); setData(null); setDraft({}); setSequence({}); setStage("tosend"); setAnalyst({}); setBuyer(null); setConversion(null); setCaseStudy(null); setStack(null);
    (async () => {
      try {
        const res = await fetch(`/api/companion/account?id=${encodeURIComponent(focusId)}`, { headers: auth });
        const json = await readJson(res);
        if (cancelled) return;
        if (json.error || !json.account) { setError(String(json.error ?? "Couldn't load this account.")); setPhase("error"); return; }
        const acc = json.account as DeepData;
        setData(acc);
        setStage(stageFromStatus(acc.status));
        setFocusName(acc.name);
        if (Array.isArray(json.siblings)) setSiblings(json.siblings as Sibling[]);
        setBuyer((json.buyerContact as BuyerContact | null) ?? null);
        setConversion((json.conversion as Prediction | null) ?? null);
        setCaseStudy((json.caseStudy as Precedent | null) ?? null);
        setStack((json.signalStack as SignalStack | null) ?? null);
        setPhase("ready");
      } catch (e) {
        if (!cancelled) { setError(e instanceof Error ? e.message : "Couldn't load this account."); setPhase("error"); }
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, accessToken]);

  // Progressive AI enrichment: the deterministic read paints instantly above; the
  // stage-aware analyst take + a cited precedent load in here. On any failure we just
  // hide the block (honest), the deterministic read stands on its own.
  useEffect(() => {
    if (phase !== "ready") return;
    let cancelled = false;
    setAnalyst({ loading: true });
    (async () => {
      try {
        const res = await fetch("/api/companion/account/analyst", {
          method: "POST", headers: auth, body: JSON.stringify({ id: focusId }),
        });
        const json = await readJson(res);
        if (cancelled) return;
        if (json.error) { setAnalyst({}); return; }
        // The take may be empty (thin account or LLM miss); the contact + stage are
        // still useful, so each piece self-hides rather than discarding everything.
        setAnalyst({
          points: Array.isArray(json.points) ? (json.points as AnalystPoint[]) : [],
          precedent: (json.precedent as Precedent | null) ?? null,
          theirStage: (json.theirStage as string | null) ?? null,
          recentSignal: (json.recentSignal as RecentSignal | null) ?? null,
          contact: (json.contact as Contact | null) ?? null,
          talkingPoints: Array.isArray(json.talkingPoints) ? (json.talkingPoints as TalkingPoint[]) : [],
          summary: typeof json.summary === "string" ? json.summary : "",
          watchOuts: Array.isArray(json.watchOuts) ? (json.watchOuts as string[]) : [],
        });
      } catch { if (!cancelled) setAnalyst({}); }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, focusId]);

  const human = data ? pickWarmestHuman(data.evidence) : null;
  const thin = data ? isThin(data.evidence) : true;

  const draftMessage = useCallback(async () => {
    if (!data) return;
    setDraft({ loading: true });
    try {
      const res = await fetch("/api/companion/draft", {
        method: "POST", headers: auth,
        body: JSON.stringify({ id: focusId, move: draftContext(data, human) }),
      });
      const json = await readJson(res);
      if (json.error) setDraft({ error: String(json.error) });
      else {
        setDraft({ message: String(json.message ?? "") });
        // The draft renders in the right rail, below the fold. Bring it into view +
        // focus it so the user sees what was generated instead of having to hunt for it.
        setTimeout(() => {
          draftRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
          draftRef.current?.focus({ preventScroll: true });
        }, 70);
      }
    } catch {
      setDraft({ error: "Couldn't draft the message. Try again." });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, human, focusId, accessToken]);

  // The multi-touch sequence: DevSignal drafts the whole cadence, the human sends it.
  const draftSequence = useCallback(async () => {
    if (!data) return;
    setSequence({ loading: true });
    try {
      const res = await fetch("/api/companion/sequence", {
        method: "POST", headers: auth,
        body: JSON.stringify({ id: focusId, move: draftContext(data, human) }),
      });
      const json = await readJson(res);
      if (json.error) setSequence({ error: String(json.error) });
      else setSequence({ steps: Array.isArray(json.sequence) ? (json.sequence as SequenceStep[]) : [] });
    } catch {
      setSequence({ error: "Couldn't draft the sequence. Try again." });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, human, focusId, accessToken]);

  // Advance the outreach stage. Optimistic; persists to memory via the existing account
  // route (won/lost fire the cross-customer outcome loop server-side). Best-effort.
  const changeStage = useCallback(async (s: Stage) => {
    setStage(s);
    try {
      await fetch("/api/signal/account", {
        method: "POST", headers: auth,
        body: JSON.stringify({ accountId: focusId, ...stagePayload(s) }),
      });
    } catch { /* the optimistic stage stays; a retry re-persists */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, accessToken]);

  return (
    <div style={{ minHeight: "100vh", backgroundColor: "var(--canvas)", fontFamily: "var(--font-geist-sans)", color: "var(--ink)" }}>
      <div style={{ width: "100%", display: "flex", alignItems: "stretch", minHeight: "100vh" }}>
        <CockpitNav active={origin} email={email} onNavigate={onNavigate} context={
          <SiblingList siblings={siblings} focusId={focusId} focusName={focusName}
            onSelect={(s) => { setFocusId(s.id); setFocusName(s.name); }} />
        } />

        {/* Center column */}
        <main style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          {/* breadcrumb + header */}
          <div style={{ padding: "22px 30px 18px", borderBottom: "1px solid var(--border-subtle)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "12.5px", color: "var(--ink-subtle)", marginBottom: "14px" }}>
              <button onClick={() => onNavigate(origin)} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", color: "var(--ink-subtle)", fontFamily: "inherit", fontSize: "12.5px" }}>{ORIGIN_LABEL[origin] ?? "Accounts"}</button>
              <i className="ph ph-caret-right" style={{ fontSize: "11px" }} aria-hidden="true" />
              <span style={{ color: "var(--ink-muted)", fontWeight: 600 }}>{focusName}</span>
            </div>

            {phase === "ready" && data && (
              <Header data={data} thin={thin} theirStage={analyst.theirStage ?? null} onDraft={() => void draftMessage()} drafting={!!draft.loading} onAskAI={() => setChatOpen(true)} onOnePager={() => setOnePagerOpen(true)} />
            )}
            {phase === "ready" && data && analyst.loading && (
              <div style={{ marginTop: "13px", display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "12.5px", fontWeight: 500, color: "var(--ink-muted)", backgroundColor: "var(--blue-muted)", border: "1px solid var(--blue-border)", borderRadius: "999px", padding: "6px 13px" }}>
                <i className="ph-fill ph-sparkle" style={{ fontSize: "13px", color: "var(--blue)" }} aria-hidden="true" />
                Analysing {data.name} against your stage, the take + move load in a moment<span className="ds-caret" aria-hidden="true" />
              </div>
            )}
            {phase === "loading" && (
              <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
                <Skeleton w={44} h={44} r={11} />
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  <Skeleton w={180} h={20} />
                  <Skeleton w={90} h={11} />
                </div>
              </div>
            )}
            {phase === "error" && <p style={{ margin: 0, fontSize: "14px", color: "var(--danger)" }}>{error}</p>}
          </div>

          {/* read + cross-related signals */}
          {phase === "loading" && (
            <div style={{ padding: "24px 30px", display: "flex", flexDirection: "column", gap: "26px" }}>
              <div>
                <Skeleton w={70} h={11} />
                <div style={{ marginTop: "12px" }}><SkeletonText lines={3} lastWidth="72%" /></div>
              </div>
              <div>
                <Skeleton w={120} h={11} />
                <div style={{ marginTop: "12px", display: "flex", gap: "12px" }}>
                  <Skeleton w="48%" h={72} r={12} />
                  <Skeleton w="48%" h={72} r={12} />
                </div>
              </div>
            </div>
          )}
          {phase === "ready" && data && (
            <div style={{ padding: "24px 30px", overflowY: "auto" }}>
              <TheRead data={data} />
              <AnalystTake analyst={analyst} name={data.name} />
              {/* Always-present per-account case study: the deterministic base from the GET,
                  upgraded to the analyst take's LLM buyer-pain pick when it lands. */}
              {(analyst.precedent ?? caseStudy) && <PrecedentCard p={(analyst.precedent ?? caseStudy)!} />}
              {/* Timeline sits high in the read so it is easy to find (was second from bottom). */}
              <ActivityTimeline data={data} buyer={buyer} />
              {stack && stack.facets.length > 0 && <ScoreBreakdown stack={stack} score={data.score} />}
              {stack && <NextMoves facets={stack.facets} />}
              <CrossRelated cells={buildCells(data, human)} />
            </div>
          )}
        </main>

        {/* Right column — THE MOVE */}
        <TheMove
          ready={phase === "ready" && !!data}
          thin={thin}
          human={human ? human.name : null}
          contact={analyst.contact ?? null}
          buyer={buyer}
          conversion={conversion}
          reasoning={data ? buildMoveReasoning(data, human) : []}
          talkingPoints={analyst.talkingPoints ?? []}
          draft={draft}
          onDraft={() => void draftMessage()}
          onEdit={(t) => setDraft({ message: t })}
          focusDraft={() => draftRef.current?.focus()}
          draftRef={draftRef}
          sequence={sequence}
          onSequence={() => void draftSequence()}
          stage={stage}
          onStage={(s) => void changeStage(s)}
        />
      </div>
      {chatOpen && data && (
        <AccountChat id={focusId} name={data.name} accessToken={accessToken} thin={thin} onClose={() => setChatOpen(false)} />
      )}
      {onePagerOpen && data && (
        <OnePager data={data} stack={stack} analyst={analyst} buyer={buyer} conversion={conversion} caseStudy={caseStudy} human={human} draft={draft} onClose={() => setOnePagerOpen(false)} />
      )}
    </div>
  );
}

// ─── Center: header ───────────────────────────────────────────────────────────

function Header({ data, thin, theirStage, onDraft, drafting, onAskAI, onOnePager }: { data: DeepData; thin: boolean; theirStage: string | null; onDraft: () => void; drafting: boolean; onAskAI: () => void; onOnePager: () => void }) {
  const tier = tierLabel(data.score);
  const reach = reachOutWindow(data);
  let host = "";
  try { if (data.url) host = new URL(data.url).hostname.replace(/^www\./, ""); } catch { /* ignore */ }
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: "14px" }}>
      <AccountMark name={data.name} url={data.url} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: "11px", flexWrap: "wrap" }}>
          <h2 style={{ fontSize: "24px", fontWeight: 700, letterSpacing: "-0.03em", margin: 0 }}>{data.name}</h2>
          <TierPill tier={tier} />
          {theirStage && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11px", fontWeight: 600, padding: "3px 10px", borderRadius: "999px", backgroundColor: "var(--surface-3)", color: "var(--ink-muted)", border: "1px solid var(--border)" }}>
              <i className="ph ph-trend-up" style={{ fontSize: "11px" }} aria-hidden="true" />{theirStage}
            </span>
          )}
        </div>
        {host && <div style={{ fontSize: "13px", color: "var(--ink-subtle)", marginTop: "6px" }}>{host}</div>}
        <ReachChip reach={reach} />
        <ConvictionBar score={data.score} />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
        <button onClick={onOnePager} className="ds-press" title="Generate a one-page brief" style={{
          display: "inline-flex", alignItems: "center", gap: "7px",
          backgroundColor: "transparent", color: "var(--ink-muted)", border: "1px solid var(--border)", borderRadius: "9px", padding: "9px 13px",
          fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, cursor: "pointer",
        }}>
          <i className="ph ph-file-text" style={{ fontSize: "15px" }} aria-hidden="true" /> One-pager
        </button>
        <button onClick={onAskAI} className="ds-press" style={{
          display: "inline-flex", alignItems: "center", gap: "7px",
          backgroundColor: "var(--blue-muted)", color: "var(--blue-hover)", border: "1px solid var(--blue-border)", borderRadius: "9px", padding: "9px 14px",
          fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, cursor: "pointer",
        }}>
          <i className="ph-fill ph-sparkle" style={{ fontSize: "14px" }} aria-hidden="true" /> Ask AI
        </button>
        {!thin && (
          <button onClick={onDraft} disabled={drafting} className="ds-press" style={{
            display: "inline-flex", alignItems: "center", gap: "7px",
            backgroundColor: "var(--blue)", color: "#fff", border: "none", borderRadius: "9px", padding: "10px 16px",
            fontFamily: "var(--font-geist-sans)", fontSize: "13.5px", fontWeight: 600, cursor: drafting ? "default" : "pointer",
            boxShadow: "var(--accent-shadow)",
          }}>
            <i className="ph-fill ph-pen-nib" style={{ fontSize: "14px" }} aria-hidden="true" /> {drafting ? "Drafting…" : "Draft the move"}
          </button>
        )}
      </div>
    </div>
  );
}

// The reach-out window chip — speed is the biggest lever on reply rates, so the
// urgency is front and centre. Hidden when the signal is undated or stale (honest).
function ReachChip({ reach }: { reach: ReachWindow }) {
  if (!reach.urgency) return null;
  const tone = reach.freshness === "fresh"
    ? { bg: "var(--blue-muted)", fg: "var(--blue)", bd: "var(--blue-border)" }
    : reach.freshness === "recent"
    ? { bg: "var(--good-tint)", fg: "var(--good)", bd: "var(--good-line)" }
    : { bg: "var(--warning-muted)", fg: "var(--warning)", bd: "var(--warning)" };
  const ago = reach.daysSince != null ? (reach.daysSince === 0 ? "today" : `${reach.daysSince}d ago`) : "";
  return (
    <div style={{ marginTop: "9px", display: "inline-flex", alignItems: "center", gap: "7px", fontSize: "12px", fontWeight: 600, padding: "5px 11px", borderRadius: "8px", backgroundColor: tone.bg, color: tone.fg, border: `1px solid ${tone.bd}` }}>
      <i className="ph-fill ph-clock" style={{ fontSize: "13px" }} aria-hidden="true" />
      {reach.urgency}{ago ? ` · last engaged ${ago}` : ""}
    </div>
  );
}

function TierPill({ tier }: { tier: { label: string; tone: "accent" | "amber" | "neutral" } }) {
  const tones: Record<string, React.CSSProperties> = {
    accent: { backgroundColor: "var(--blue)", color: "#fff" },
    amber: { backgroundColor: "var(--warning-muted)", color: "var(--warning)", border: "1px solid var(--warning)" },
    neutral: { backgroundColor: "var(--surface-3)", color: "var(--ink-muted)", border: "1px solid var(--border)" },
  };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11px", fontWeight: 700, padding: "3px 10px", borderRadius: "999px", ...tones[tier.tone] }}>
      {tier.tone === "accent" && <i className="ph-fill ph-lightning" style={{ fontSize: "10px" }} aria-hidden="true" />}
      {tier.label}
    </span>
  );
}

// A thin segmented conviction meter, coloured by tier. Shows signal STRENGTH at a
// glance (the deep-dive deliberately drops the bare number, the bar carries it).
function ConvictionBar({ score }: { score: number }) {
  const tier = tierLabel(score);
  const color = tier.tone === "accent" ? "var(--blue)" : tier.tone === "amber" ? "var(--warning)" : "var(--ink-subtle)";
  const SEGMENTS = 12;
  const filled = Math.max(1, Math.round((Math.max(1, Math.min(100, score)) / 100) * SEGMENTS));
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "9px", marginTop: "12px" }}>
      <span style={{ fontSize: "9.5px", color: "var(--ink-subtle)" }}>Conviction</span>
      <div style={{ display: "flex", gap: "2.5px" }} aria-hidden="true">
        {Array.from({ length: SEGMENTS }).map((_, i) => (
          <span key={i} style={{ width: "11px", height: "5px", borderRadius: "1.5px", backgroundColor: i < filled ? color : "var(--surface-3)" }} />
        ))}
      </div>
    </div>
  );
}

// ─── Center: THE READ ─────────────────────────────────────────────────────────

function TheRead({ data }: { data: DeepData }) {
  const read = buildRead(data);
  return (
    <div style={{ maxWidth: "680px" }}>
      <Label icon={<span style={{ color: "var(--blue)" }}>●</span>}>The read</Label>
      <p style={{ fontSize: "16.5px", lineHeight: 1.65, color: "var(--ink)", margin: "12px 0 12px" }}>
        <span style={{ fontWeight: 600 }}>{read.lead}</span>
        <Streamed text={read.leadRest} />
      </p>
      <Streamed as="p" text={read.note} style={{ fontSize: "14.5px", lineHeight: 1.6, color: "var(--ink-muted)", margin: 0 }} />
      {data.fitReasons && data.fitReasons.length > 0 && (() => {
        const band = data.fitBand ?? "";
        const tone = band === "strong" ? { bg: "var(--blue-muted)", fg: "var(--blue)", bd: "var(--blue-border)" }
          : band === "none" ? { bg: "var(--warning-muted)", fg: "var(--warning)", bd: "var(--warning)" }
          : { bg: "var(--surface-3)", fg: "var(--ink-muted)", bd: "var(--border)" };
        return (
          <div style={{ marginTop: "18px", padding: "12px 14px", borderRadius: "10px", backgroundColor: "var(--surface-2)", border: "1px solid var(--border-subtle)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px", flexWrap: "wrap" }}>
              <span style={{ fontSize: "10px", fontWeight: 600, color: "var(--ink-subtle)" }}>Why they fit</span>
              {band && <span style={{ fontSize: "10.5px", fontWeight: 600, padding: "2px 8px", borderRadius: "999px", backgroundColor: tone.bg, color: tone.fg, border: `1px solid ${tone.bd}`, textTransform: "capitalize" }}>{band} fit</span>}
              {data.lookalikeOf && <span style={{ fontSize: "11.5px", color: "var(--ink-subtle)" }}>Like {data.lookalikeOf}</span>}
            </div>
            <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "5px" }}>
              {data.fitReasons.slice(0, 3).map((r, i) => (
                <li key={i} style={{ fontSize: "13.5px", lineHeight: 1.5, color: "var(--ink-muted)", display: "flex", gap: "7px" }}>
                  <span style={{ color: "var(--blue)", flexShrink: 0 }}>·</span><span>{r}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })()}
    </div>
  );
}

// ─── Center: ANALYST TAKE (AI, progressive) ───────────────────────────────────

function AnalystTake({ analyst, name }: { analyst: AnalystState; name: string }) {
  const points = analyst.points ?? [];
  // Honest: nothing renders unless the AI produced real points.
  if (!analyst.loading && points.length === 0) return null;
  return (
    <div style={{ marginTop: "24px", maxWidth: "680px" }}>
      <Label icon={<i className="ph-fill ph-sparkle" style={{ fontSize: "13px", color: "var(--blue)" }} aria-hidden="true" />}>Analyst take</Label>
      {analyst.loading ? (
        <div style={{ marginTop: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "var(--ink-subtle)", fontSize: "13px", marginBottom: "14px" }}>
            <i className="ph-fill ph-sparkle" style={{ fontSize: "13px", color: "var(--blue)" }} aria-hidden="true" />
            Analysing {name} against your stage<span className="ds-caret" aria-hidden="true" />
          </div>
          <SkeletonText lines={4} />
        </div>
      ) : (
        <>
          {analyst.summary && (
            <p style={{ margin: "14px 0 4px", fontSize: "14.5px", lineHeight: 1.6, fontWeight: 600, color: "var(--ink)" }}>{analyst.summary}</p>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: "13px", marginTop: "14px" }}>
            {points.map((pt, i) => (
              <div key={i} style={{ display: "flex", gap: "11px", alignItems: "flex-start" }}>
                <span style={{ marginTop: "8px", width: "5px", height: "5px", borderRadius: "50%", backgroundColor: "var(--blue)", flexShrink: 0 }} aria-hidden="true" />
                <p style={{ margin: 0, fontSize: "14.5px", lineHeight: 1.6, color: "var(--ink)" }}>
                  {pt.label && <span style={{ fontWeight: 700 }}>{pt.label}. </span>}
                  <Streamed text={pt.text} />
                </p>
              </div>
            ))}
          </div>
          {analyst.recentSignal && <RecentSignalCard s={analyst.recentSignal} />}
          {(analyst.watchOuts?.length ?? 0) > 0 && <WatchOuts items={analyst.watchOuts!} />}
        </>
      )}
    </div>
  );
}

// Honest caveats grounded only in what the signal shows (thin engagement, star-not-fork,
// old activity, no confirmed decision-maker, weak fit). Never a fabricated churn/health
// claim. Self-hides when the take found nothing honest to flag.
function WatchOuts({ items }: { items: string[] }) {
  return (
    <div style={{ marginTop: "14px", border: "1px solid color-mix(in srgb, var(--hue-amber) 26%, transparent)", borderRadius: "12px", backgroundColor: "color-mix(in srgb, var(--hue-amber) 7%, transparent)", padding: "13px 15px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "7px", marginBottom: "8px" }}>
        <i className="ph-fill ph-warning" style={{ fontSize: "13px", color: "var(--hue-amber)" }} aria-hidden="true" />
        <span style={{ fontSize: "10px", fontWeight: 600, color: "var(--hue-amber)" }}>Watch-outs</span>
      </div>
      <ul style={{ margin: 0, paddingLeft: "16px", display: "flex", flexDirection: "column", gap: "5px" }}>
        {items.map((w, i) => <li key={i} style={{ fontSize: "12.5px", lineHeight: 1.5, color: "var(--ink-muted)" }}>{w}</li>)}
      </ul>
    </div>
  );
}

// The single VERIFIED, dated, linked public signal the take is grounded in. Shows the
// real date (or an honest "date unknown") and a clickable source, so a claim like a
// funding raise can be checked and is never presented as fresher than its evidence.
function RecentSignalCard({ s }: { s: RecentSignal }) {
  let host = "";
  if (s.sourceUrl) { try { host = new URL(s.sourceUrl).hostname.replace(/^www\./, ""); } catch { /* ignore */ } }
  return (
    <div style={{ marginTop: "14px", border: "1px solid var(--border)", borderRadius: "12px", padding: "13px 15px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
        <i className="ph-fill ph-broadcast" style={{ fontSize: "13px", color: "var(--blue)" }} aria-hidden="true" />
        <span style={{ fontSize: "10px", fontWeight: 600, color: "var(--ink-subtle)" }}>Verified signal</span>
        <span style={{ fontFamily: MONO, fontSize: "11px", color: s.date ? "var(--ink-muted)" : "var(--ink-subtle)" }}>{s.date || "date unknown"}</span>
      </div>
      <p style={{ margin: "0 0 9px", fontSize: "13.5px", lineHeight: 1.55, color: "var(--ink)" }}>{s.signal}</p>
      {s.sourceUrl && (
        <a href={s.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "12px", fontWeight: 600, color: "var(--blue-hover)", textDecoration: "none" }}>
          <i className="ph ph-arrow-up-right" style={{ fontSize: "12px" }} aria-hidden="true" />{host || "Source"}
        </a>
      )}
    </div>
  );
}

// The per-account case study: "a play that worked in a similar situation." Reused for
// both the deterministic base (from the GET) and the analyst take's LLM buyer-pain pick.
function PrecedentCard({ p }: { p: Precedent }) {
  let host = "";
  try { host = new URL(p.sourceUrl).hostname.replace(/^www\./, ""); } catch { /* ignore */ }
  return (
    <div style={{ marginTop: "24px", maxWidth: "680px", border: "1px solid var(--blue-border)", borderRadius: "12px", backgroundColor: "var(--blue-muted)", padding: "15px 16px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "7px", marginBottom: "9px", flexWrap: "wrap" }}>
        <i className="ph-fill ph-books" style={{ fontSize: "13px", color: "var(--blue-hover)" }} aria-hidden="true" />
        <span style={{ fontSize: "10px", fontWeight: 600, color: "var(--blue-hover)" }}>A play that worked</span>
        <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--ink)" }}>{p.company}</span>
        <span style={{ fontSize: "12px", color: "var(--ink-subtle)" }}>· {p.space}</span>
      </div>
      <p style={{ margin: "0 0 7px", fontSize: "13px", lineHeight: 1.55, color: "var(--ink)" }}>{p.mechanic}</p>
      <p style={{ margin: `0 0 ${p.context ? "7px" : "10px"}`, fontSize: "12.5px", lineHeight: 1.5, color: "var(--ink-muted)" }}>{p.outcome}</p>
      {p.context && <p style={{ margin: "0 0 10px", fontSize: "11.5px", lineHeight: 1.5, color: "var(--ink-subtle)" }}>{p.context}</p>}
      {p.sourceUrl && (
        <a href={p.sourceUrl} target="_blank" rel="noopener noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "12px", fontWeight: 600, color: "var(--blue-hover)", textDecoration: "none" }}>
          <i className="ph ph-arrow-up-right" style={{ fontSize: "12px" }} aria-hidden="true" />{host || "Source"}
        </a>
      )}
    </div>
  );
}

// ─── Center: SCORE BREAKDOWN (why this score, deterministic) ──────────────────
// Renders the real facet stack behind the why-now score: each stacked signal with
// its strength + date. No LLM, nothing inferred; the honest "why this number".

const FACET_HUE: Record<Facet["kind"], { hue: string; icon: string }> = {
  engagement: { hue: "var(--hue-blue)", icon: "ph-git-fork" },
  hiring: { hue: "var(--hue-slate)", icon: "ph-briefcase" },
  competitor: { hue: "var(--hue-red)", icon: "ph-crosshair" },
  trigger: { hue: "var(--hue-green)", icon: "ph-lightning" },
  fit: { hue: "var(--hue-amber)", icon: "ph-target" },
};

// Deterministic engagement momentum from the facet stack (recency of the freshest
// dated signal x breadth of distinct signals). Honest: it reads how live + how broad
// the engagement is, NOT a customer-health/churn score (we have no post-sale data).
function momentumOf(stack: SignalStack): { label: string; hue: string } | null {
  const dates = stack.facets.map((f) => (f.at ? Date.parse(f.at) : NaN)).filter((t) => !Number.isNaN(t));
  if (!dates.length) return null;
  const days = Math.floor((Date.now() - Math.max(...dates)) / 86_400_000);
  const breadth = stack.facets.length;
  if (days <= 10 && breadth >= 2) return { label: "Heating up", hue: "var(--hue-green)" };
  if (days <= 14) return { label: "Active", hue: "var(--hue-blue)" };
  if (days <= 35) return { label: "Cooling", hue: "var(--hue-amber)" };
  return { label: "Quiet", hue: "var(--hue-slate)" };
}

function ScoreBreakdown({ stack, score }: { stack: SignalStack; score: number }) {
  const fmt = (at: string | null) => {
    if (!at) return "";
    const t = Date.parse(at);
    return Number.isNaN(t) ? "" : new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  };
  const mom = momentumOf(stack);
  return (
    <div style={{ marginTop: "24px", maxWidth: "680px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
        <Label icon={<i className="ph-fill ph-gauge" style={{ fontSize: "13px", color: "var(--ink-muted)" }} aria-hidden="true" />}>Score breakdown</Label>
        {mom && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "10.5px", fontWeight: 700, padding: "2px 8px", borderRadius: "999px", color: mom.hue, backgroundColor: `color-mix(in srgb, ${mom.hue} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${mom.hue} 30%, transparent)` }}>
            <i className="ph-fill ph-pulse" style={{ fontSize: "10px" }} aria-hidden="true" />{mom.label}
          </span>
        )}
      </div>
      <p style={{ margin: "10px 0 14px", fontSize: "13px", lineHeight: 1.55, color: "var(--ink-muted)" }}>{stack.whyNow}</p>
      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
        {stack.facets.map((f, i) => {
          const s = FACET_HUE[f.kind];
          return (
            <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: "11px", padding: "11px 13px", border: "1px solid var(--border-subtle)", borderRadius: "11px", backgroundColor: "var(--surface-1)" }}>
              <div style={{ width: "30px", height: "30px", borderRadius: "8px", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: `color-mix(in srgb, ${s.hue} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${s.hue} 30%, transparent)` }}>
                <i className={`ph-fill ${s.icon}`} style={{ fontSize: "14px", color: s.hue }} aria-hidden="true" />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                  <span style={{ fontSize: "13px", fontWeight: 700, color: "var(--ink)" }}>{f.label}</span>
                  <span style={{ fontSize: "9.5px", fontWeight: 600, color: s.hue }}>{f.strength}</span>
                  {f.at && <span style={{ fontFamily: MONO, fontSize: "10.5px", color: "var(--ink-subtle)", marginLeft: "auto" }}>{fmt(f.at)}</span>}
                </div>
                <p style={{ margin: "3px 0 0", fontSize: "12.5px", lineHeight: 1.5, color: "var(--ink-muted)" }}>{f.detail}</p>
              </div>
            </div>
          );
        })}
      </div>
      <p style={{ margin: "11px 0 0", fontSize: "11.5px", color: "var(--ink-subtle)" }}>These stacked signals set the why-now score of {score}. Every line is a real, dated signal, nothing inferred.</p>
      <ScoreMethodology />
    </div>
  );
}

// A transparent, honest explanation of the intent-scoring model. It IS the real
// ranking logic (lib/signal/scoring.ts), in plain language, so the founder can
// trust the number instead of taking a black-box score on faith. No new data.
function ScoreMethodology() {
  const [open, setOpen] = useState(false);
  const rows: { hue: string; head: string; body: string }[] = [
    { hue: "var(--hue-blue)", head: "Engagement with your repo is the strongest signal", body: "so it ranks highest. A star is interest; a fork means they cloned your code, which counts for more." },
    { hue: "var(--hue-red)", head: "Activity on a competitor's open source is outbound", body: "it ranks below your own engagement. They have the pain but have not touched you yet." },
    { hue: "var(--hue-amber)", head: "A lookalike of a customer you have won is a watch", body: "worth pursuing, but it is an ICP-fit guess with no public signal, so it ranks lower." },
    { hue: "var(--hue-slate)", head: "Hiring in your space is a background signal", body: "it sets a floor, then real engagement lifts the score above it." },
    { hue: "var(--hue-green)", head: "Convergence raises the score", body: "matching your ICP keywords, several people from one company, and a fork over a star each add to it." },
  ];
  return (
    <div style={{ marginTop: "14px" }}>
      <button type="button" onClick={() => setOpen((o) => !o)} style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontSize: "10.5px", fontWeight: 600, color: "var(--ink-muted)", display: "inline-flex", alignItems: "center", gap: "6px" }}>
        <i className="ph ph-caret-right" style={{ fontSize: "11px", transition: "transform .2s var(--ease)", transform: open ? "rotate(90deg)" : "none" }} aria-hidden="true" />How this score works
      </button>
      {open && (
        <div style={{ marginTop: "12px", display: "flex", flexDirection: "column", gap: "9px" }}>
          {rows.map((r, i) => (
            <div key={i} style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
              <span style={{ width: "6px", height: "6px", borderRadius: "999px", flexShrink: 0, marginTop: "6px", backgroundColor: r.hue }} aria-hidden="true" />
              <p style={{ margin: 0, fontSize: "12.5px", lineHeight: 1.55, color: "var(--ink-muted)" }}>
                <span style={{ fontWeight: 700, color: "var(--ink)" }}>{r.head}</span>, {r.body}
              </p>
            </div>
          ))}
          <p style={{ margin: "2px 0 0", fontSize: "11.5px", lineHeight: 1.5, color: "var(--ink-subtle)" }}>Momentum reads how recent and how broad the signals are, not customer health (we have no post-sale data). Nothing here is inferred; every input is a real, dated public signal.</p>
        </div>
      )}
    </div>
  );
}

// ─── Center: WAYS IN (one grounded angle per live signal, deterministic) ──────
// The honest "next move" is per-SIGNAL, not per-stakeholder: a
// distinct angle for each real, dated signal (fork / hiring / competitor / trigger),
// so the founder sees every real entry point. No LLM, nothing invented.

function moveForFacet(f: Facet): string {
  if (f.kind === "engagement") return /fork/i.test(f.label)
    ? "Ask what they are wiring your repo into; lead with the problem it solves, not the fork."
    : "Open with the outcome you deliver; a star is interest, so give them a reason to go deeper.";
  if (f.kind === "hiring") return "Reach the hiring lead with a concrete use case for the role they are filling.";
  if (f.kind === "competitor") return "Lead with your sharpest, most concrete difference from the open source they are on.";
  if (f.kind === "trigger") return "Tie your note to this public moment and where it points them next, without leading with the date.";
  return "Lead with the specific problem you solve for a team like theirs.";
}

function NextMoves({ facets }: { facets: Facet[] }) {
  const dated = facets.filter((f) => f.at);
  if (dated.length < 2) return null; // a single signal is already covered by "the move"; show this only when there are multiple angles
  const fmt = (at: string | null) => {
    if (!at) return "";
    const t = Date.parse(at);
    return Number.isNaN(t) ? "" : new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  };
  return (
    <div style={{ marginTop: "24px", maxWidth: "680px" }}>
      <Label icon={<i className="ph-fill ph-path" style={{ fontSize: "13px", color: "var(--ink-muted)" }} aria-hidden="true" />}>Ways in</Label>
      <p style={{ margin: "10px 0 12px", fontSize: "12.5px", color: "var(--ink-subtle)" }}>An angle for each live signal. Pick the strongest one, do not stack them.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
        {dated.map((f, i) => {
          const s = FACET_HUE[f.kind];
          return (
            <div key={i} style={{ display: "flex", gap: "11px", alignItems: "flex-start", padding: "11px 13px", border: "1px solid var(--border-subtle)", borderRadius: "11px", backgroundColor: "var(--surface-1)" }}>
              <div style={{ width: "26px", height: "26px", borderRadius: "7px", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: `color-mix(in srgb, ${s.hue} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${s.hue} 30%, transparent)` }}>
                <i className={`ph-fill ${s.icon}`} style={{ fontSize: "12px", color: s.hue }} aria-hidden="true" />
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: "8px", flexWrap: "wrap" }}>
                  <span style={{ fontSize: "12.5px", fontWeight: 700, color: "var(--ink)" }}>{f.label}</span>
                  {f.at && <span style={{ fontFamily: MONO, fontSize: "10px", color: "var(--ink-subtle)" }}>{fmt(f.at)}</span>}
                </div>
                <p style={{ margin: "3px 0 0", fontSize: "12.5px", lineHeight: 1.5, color: "var(--ink-muted)" }}>{moveForFacet(f)}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Account one-pager (composed, print-ready brief) ──────────────────────────
// A single-page brief for ONE account, composed entirely from data ALREADY loaded
// in the deep-dive (the deterministic read/score/timeline + the grounded analyst
// take + precedent + contact + moves). No new fetch, no fabrication. Exports by
// Print / Save-as-PDF and Copy-as-text so the founder can hand it off deliberately
// (an account brief is private pipeline intel, so there is no public share URL).

type OnePagerData = {
  data: DeepData;
  stack: SignalStack | null;
  analyst: AnalystState;
  buyer: BuyerContact | null;
  conversion: Prediction | null;
  caseStudy: Precedent | null;
  human: { name: string; handle: string; label: string; at?: string } | null;
  draft: DraftState;
};

// A code-host, blog, or link-aggregator is never a company's own domain; suppress it
// rather than print a wrong domain under the company name.
function isGenericHost(h: string): boolean {
  if (!h) return true;
  if (["github.com", "gist.github.com", "gitlab.com", "bitbucket.org", "linktr.ee", "dev.to", "medium.com", "substack.com", "blogspot.com", "twitter.com", "x.com", "linkedin.com", "facebook.com", "youtube.com", "reddit.com", "news.ycombinator.com", "notion.so"].includes(h)) return true;
  return /\.(github\.io|tistory\.com|blogspot\.com|wordpress\.com|medium\.com|substack\.com|notion\.site|netlify\.app|vercel\.app|herokuapp\.com|pages\.dev|gitbook\.io|web\.app|firebaseapp\.com)$/.test(h);
}
function hostOf(url: string | null): string {
  if (!url) return "";
  try { const h = new URL(url).hostname.replace(/^www\./, ""); return isGenericHost(h) ? "" : h; } catch { return ""; }
}
function fmtBriefDate(at?: string | null): string {
  if (!at) return "";
  const t = Date.parse(at);
  return Number.isNaN(t) ? "" : new Date(t).toLocaleDateString("en-GB", { month: "short", day: "numeric", year: "numeric" });
}

function whoToReach(a: OnePagerData): { name: string; line: string; link?: string } | null {
  if (a.buyer?.name) {
    const bits = [a.buyer.title, a.buyer.company].filter(Boolean).join(", ");
    return { name: a.buyer.name, line: bits || "confirmed buyer contact", link: a.buyer.linkedinUrl || (a.buyer.handle ? `https://github.com/${a.buyer.handle}` : undefined) };
  }
  if (a.analyst.contact?.name) {
    const c = a.analyst.contact;
    const bits = [c.company, c.email ? `${c.email}${c.emailKind === "work" ? " (work)" : ""}` : ""].filter(Boolean).join(" · ");
    return { name: c.name, line: bits || `@${c.handle}`, link: c.profileUrl || (c.handle ? `https://github.com/${c.handle}` : undefined) };
  }
  if (a.human?.name) return { name: a.human.name, line: `${a.human.label} your repo${a.human.handle ? ` · @${a.human.handle}` : ""}`, link: a.human.handle ? `https://github.com/${a.human.handle}` : undefined };
  return null;
}

function briefText(a: OnePagerData): string {
  const L: string[] = [];
  const host = hostOf(a.data.url);
  L.push(`${a.data.name} — DevSignal account brief`);
  if (host) L.push(host);
  L.push(`Tier: ${tierLabel(a.data.score).label} · why-now ${a.data.score}/100`);
  L.push("");
  const read = buildRead(a.data);
  L.push("THE READ");
  L.push(`${read.lead}${read.leadRest}`);
  if (read.note) L.push(read.note);
  if (a.data.fitReasons?.length) {
    L.push("");
    L.push(`WHY THEY FIT${a.data.fitBand ? ` (${a.data.fitBand} fit)` : ""}`);
    a.data.fitReasons.slice(0, 3).forEach((r) => L.push(`- ${r}`));
  }
  if (a.stack?.facets.length) {
    L.push("");
    L.push("WHY NOW");
    if (a.stack.whyNow) L.push(a.stack.whyNow);
    a.stack.facets.forEach((f) => L.push(`- ${f.label}${f.at ? ` (${fmtBriefDate(f.at)})` : ""}: ${f.detail}`));
  }
  if (a.analyst.summary || (a.analyst.points?.length ?? 0) > 0) {
    L.push("");
    L.push("ANALYST TAKE");
    if (a.analyst.summary) L.push(a.analyst.summary);
    (a.analyst.points ?? []).forEach((p) => L.push(`- ${p.label}: ${p.text}`));
    (a.analyst.watchOuts ?? []).forEach((w) => L.push(`- Watch out: ${w}`));
  }
  const prec = a.analyst.precedent ?? a.caseStudy;
  if (prec) {
    L.push("");
    L.push("A PLAY THAT WORKED");
    L.push(`${prec.company} (${prec.space}): ${prec.mechanic}`);
    if (prec.outcome) L.push(prec.outcome);
    if (prec.context) L.push(prec.context);
    if (prec.sourceUrl) L.push(prec.sourceUrl);
  }
  const who = whoToReach(a);
  if (who) {
    L.push("");
    L.push("WHO TO REACH");
    L.push(`${who.name} — ${who.line}`);
    if (who.link) L.push(who.link);
  }
  const dated = (a.stack?.facets ?? []).filter((f) => f.at);
  if (dated.length) {
    L.push("");
    L.push("WAYS IN");
    dated.forEach((f) => L.push(`- ${f.label}: ${moveForFacet(f)}`));
  }
  if (a.draft.message) {
    L.push("");
    L.push("DRAFTED MESSAGE");
    L.push(a.draft.message);
  }
  if (a.conversion && a.conversion.likelihood !== "unknown") {
    L.push("");
    L.push(`CONVERSION LIKELIHOOD: ${a.conversion.likelihood}. ${a.conversion.basis}`);
  }
  L.push("");
  L.push("Generated by DevSignal. Every line is a real, dated public signal, nothing inferred.");
  return L.join("\n");
}

function OnePager({ onClose, ...a }: OnePagerData & { onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const host = hostOf(a.data.url);
  const tier = tierLabel(a.data.score);
  const read = buildRead(a.data);
  const timeline = buildTimeline(a.data, a.buyer);
  const prec = a.analyst.precedent ?? a.caseStudy;
  const who = whoToReach(a);
  const dated = (a.stack?.facets ?? []).filter((f) => f.at);

  const doPrint = () => {
    document.body.classList.add("ds-printing-brief");
    const done = () => { document.body.classList.remove("ds-printing-brief"); window.removeEventListener("afterprint", done); };
    window.addEventListener("afterprint", done);
    window.print();
    // Safari sometimes never fires afterprint; clear defensively.
    setTimeout(done, 1500);
  };
  const doCopy = async () => {
    try { await navigator.clipboard.writeText(briefText(a)); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* clipboard blocked */ }
  };

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 60, backgroundColor: "rgba(15,18,22,0.55)", display: "flex", justifyContent: "center", overflowY: "auto", padding: "30px 16px" }} onClick={onClose}>
      <div className="ds-brief" onClick={(e) => e.stopPropagation()} style={{ width: "100%", maxWidth: "780px", backgroundColor: "#FFFFFF", borderRadius: "14px", boxShadow: "0 20px 60px rgba(0,0,0,0.28)", alignSelf: "flex-start", overflow: "hidden" }}>
        {/* Action bar (never printed) */}
        <div className="ds-no-print" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 20px", borderBottom: "1px solid var(--border-subtle)", backgroundColor: "var(--surface-2)" }}>
          <span style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--ink-subtle)" }}>Account brief</span>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <button onClick={() => void doCopy()} className="ds-press" style={briefBtn}>
              <i className={`ph ${copied ? "ph-check" : "ph-copy"}`} style={{ fontSize: "14px" }} aria-hidden="true" /> {copied ? "Copied" : "Copy text"}
            </button>
            <button onClick={doPrint} className="ds-press" style={{ ...briefBtn, backgroundColor: "var(--blue)", color: "#fff", border: "none" }}>
              <i className="ph ph-printer" style={{ fontSize: "14px" }} aria-hidden="true" /> Print / PDF
            </button>
            <button onClick={onClose} title="Close" aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer", padding: "6px", display: "flex", color: "var(--ink-subtle)" }}>
              <i className="ph ph-x" style={{ fontSize: "17px" }} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* The brief document */}
        <div style={{ padding: "34px 40px 40px", color: "#101828", fontFamily: "var(--font-geist-sans)" }}>
          {/* Masthead */}
          <div style={{ display: "flex", alignItems: "center", gap: "14px", paddingBottom: "18px", borderBottom: "2px solid #101828" }}>
            <Logo name={a.data.name} url={a.data.url} size={40} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: "21px", fontWeight: 800, letterSpacing: "-0.02em" }}>{a.data.name}</div>
              {host && <div style={{ fontSize: "12.5px", color: "#667085" }}>{host}</div>}
            </div>
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: "12.5px", fontWeight: 700, color: tier.tone === "accent" ? "var(--blue)" : tier.tone === "amber" ? "var(--warning)" : "#475467" }}>{tier.label}</div>
              <div style={{ fontFamily: MONO, fontSize: "11px", color: "#667085" }}>why-now {a.data.score}/100</div>
            </div>
          </div>

          <BriefSection label="The read">
            <p style={{ margin: 0, fontSize: "15px", lineHeight: 1.6 }}><b>{read.lead}</b>{read.leadRest}</p>
            {read.note && <p style={{ margin: "8px 0 0", fontSize: "13.5px", lineHeight: 1.55, color: "#475467" }}>{read.note}</p>}
          </BriefSection>

          {a.data.fitReasons && a.data.fitReasons.length > 0 && (
            <BriefSection label={`Why they fit${a.data.fitBand ? ` · ${a.data.fitBand} fit` : ""}`}>
              <BriefList items={a.data.fitReasons.slice(0, 3)} />
            </BriefSection>
          )}

          {a.stack && a.stack.facets.length > 0 && (
            <BriefSection label="Why now">
              {a.stack.whyNow && <p style={{ margin: "0 0 8px", fontSize: "13.5px", color: "#475467" }}>{a.stack.whyNow}</p>}
              {a.stack.facets.map((f, i) => (
                <div key={i} style={{ display: "flex", gap: "8px", marginBottom: "5px", fontSize: "13.5px", lineHeight: 1.5 }}>
                  <span style={{ color: FACET_HUE[f.kind].hue }}>●</span>
                  <span><b>{f.label}</b>{f.at ? ` · ${fmtBriefDate(f.at)}` : ""} — {f.detail}</span>
                </div>
              ))}
            </BriefSection>
          )}

          {(a.analyst.summary || (a.analyst.points?.length ?? 0) > 0) && (
            <BriefSection label="Analyst take">
              {a.analyst.summary && <p style={{ margin: "0 0 8px", fontSize: "14px", lineHeight: 1.55 }}>{a.analyst.summary}</p>}
              {(a.analyst.points ?? []).map((p, i) => (
                <p key={i} style={{ margin: "0 0 5px", fontSize: "13.5px", lineHeight: 1.5 }}><b>{p.label}.</b> {p.text}</p>
              ))}
              {(a.analyst.watchOuts ?? []).map((w, i) => (
                <p key={i} style={{ margin: "0 0 5px", fontSize: "13px", lineHeight: 1.5, color: "var(--warning)" }}><b>Watch out.</b> {w}</p>
              ))}
            </BriefSection>
          )}

          {prec && (
            <BriefSection label="A play that worked">
              <p style={{ margin: 0, fontSize: "13.5px", lineHeight: 1.55 }}><b>{prec.company}</b> ({prec.space}): {prec.mechanic}</p>
              {prec.outcome && <p style={{ margin: "5px 0 0", fontSize: "13px", color: "#475467" }}>{prec.outcome}</p>}
              {prec.context && <p style={{ margin: "5px 0 0", fontSize: "12px", color: "#667085" }}>{prec.context}</p>}
              {prec.sourceUrl && <a href={prec.sourceUrl} target="_blank" rel="noreferrer" style={{ fontSize: "12px", color: "var(--blue)" }}>{hostOf(prec.sourceUrl) || "source"}</a>}
            </BriefSection>
          )}

          {who && (
            <BriefSection label="Who to reach">
              <p style={{ margin: 0, fontSize: "14px" }}><b>{who.name}</b> — {who.line}</p>
              {who.link && <a href={who.link} target="_blank" rel="noreferrer" style={{ fontSize: "12.5px", color: "var(--blue)" }}>{who.link}</a>}
            </BriefSection>
          )}

          {dated.length > 0 && (
            <BriefSection label="Ways in">
              {dated.map((f, i) => (
                <p key={i} style={{ margin: "0 0 5px", fontSize: "13.5px", lineHeight: 1.5 }}><b>{f.label}.</b> {moveForFacet(f)}</p>
              ))}
            </BriefSection>
          )}

          {a.draft.message && (
            <BriefSection label="Drafted message">
              <p style={{ margin: 0, fontSize: "13.5px", lineHeight: 1.6, whiteSpace: "pre-wrap", color: "#344054" }}>{a.draft.message}</p>
            </BriefSection>
          )}

          {timeline.length > 0 && (
            <BriefSection label="Activity, remembered">
              {timeline.map((e, i) => (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: "12px", fontSize: "13px", marginBottom: "4px" }}>
                  <span><b>{e.label}</b>{e.detail ? ` · ${e.detail}` : ""}</span>
                  <span style={{ fontFamily: MONO, fontSize: "11.5px", color: "#667085", flexShrink: 0 }}>{fmtBriefDate(e.at)}</span>
                </div>
              ))}
            </BriefSection>
          )}

          {a.conversion && a.conversion.likelihood !== "unknown" && (
            <BriefSection label="Conversion likelihood">
              <p style={{ margin: 0, fontSize: "13.5px", textTransform: "capitalize" }}><b>{a.conversion.likelihood}</b> <span style={{ textTransform: "none", color: "#475467" }}>— {a.conversion.basis}</span></p>
            </BriefSection>
          )}

          <p style={{ margin: "26px 0 0", paddingTop: "14px", borderTop: "1px solid #EAECF0", fontSize: "11px", color: "#98A2B3" }}>
            Generated by DevSignal on {new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}. Every line is a real, dated public signal, nothing inferred.
          </p>
        </div>
      </div>
    </div>
  );
}

function BriefSection({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ marginTop: "20px" }}>
      <div style={{ fontSize: "10px", fontWeight: 700, color: "#98A2B3", marginBottom: "8px" }}>{label}</div>
      {children}
    </div>
  );
}
function BriefList({ items }: { items: string[] }) {
  return (
    <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: "4px" }}>
      {items.map((it, i) => (
        <li key={i} style={{ display: "flex", gap: "8px", fontSize: "13.5px", lineHeight: 1.5 }}><span style={{ color: "var(--blue)", flexShrink: 0 }}>·</span><span>{it}</span></li>
      ))}
    </ul>
  );
}
const briefBtn: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: "6px", padding: "7px 12px", borderRadius: "8px",
  border: "1px solid var(--border)", backgroundColor: "var(--surface-1)", color: "var(--ink)",
  fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer",
};

// ─── Center: ACTIVITY TIMELINE (visible memory, deterministic) ────────────────

function ActivityTimeline({ data, buyer }: { data: DeepData; buyer: BuyerContact | null }) {
  const entries = buildTimeline(data, buyer);
  if (entries.length === 0) return null;
  return (
    <div style={{ marginTop: "28px", maxWidth: "680px" }}>
      <Label icon={<i className="ph-fill ph-clock-counter-clockwise" style={{ fontSize: "13px", color: "var(--blue)" }} aria-hidden="true" />}>Activity timeline</Label>
      <div style={{ marginTop: "15px" }}>
        {entries.map((e, i) => <TimelineRow key={i} entry={e} last={i === entries.length - 1} />)}
      </div>
    </div>
  );
}

function TimelineRow({ entry, last }: { entry: TimelineEntry; last: boolean }) {
  let when = "";
  try { when = new Date(entry.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); } catch { /* keep */ }
  return (
    <div style={{ display: "flex", gap: "13px" }}>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0 }}>
        <span style={{ width: "28px", height: "28px", borderRadius: "8px", backgroundColor: "var(--blue-muted)", border: "1px solid var(--blue-border)", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <i className={`ph ${entry.icon}`} style={{ fontSize: "14px", color: "var(--blue)" }} aria-hidden="true" />
        </span>
        {!last && <span style={{ width: "1.5px", flex: 1, backgroundColor: "var(--border)", marginTop: "3px", minHeight: "14px" }} />}
      </div>
      <div style={{ paddingBottom: last ? 0 : "16px", paddingTop: "3px" }}>
        <div style={{ fontSize: "14px", fontWeight: 600, color: "var(--ink)", lineHeight: 1.35 }}>{entry.label}</div>
        {entry.detail && <div style={{ fontSize: "12.5px", color: "var(--ink-muted)", marginTop: "1px" }}>{entry.detail}</div>}
        {when && <div style={{ fontFamily: MONO, fontSize: "11px", color: "var(--ink-subtle)", marginTop: "3px" }}>{when}</div>}
      </div>
    </div>
  );
}

// ─── Center: CROSS-RELATED SIGNALS ────────────────────────────────────────────

function CrossRelated({ cells }: { cells: Cell[] }) {
  if (cells.length === 0) return null;
  const cols = Math.min(cells.length, 3);
  return (
    <div style={{ marginTop: "26px", maxWidth: "680px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "7px", marginBottom: "12px" }}>
        <i className="ph ph-graph" style={{ fontSize: "14px", color: "var(--ink-muted)" }} aria-hidden="true" />
        <span style={{ fontSize: "11px", fontWeight: 600, color: "var(--ink-subtle)" }}>Cross-related signals</span>
        <span style={{ fontSize: "12px", color: "var(--ink-placeholder)" }}>how the read was built</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gap: "10px" }}>
        {cells.map((c) => (
          <div key={c.kind} style={{ border: "1px solid var(--border)", borderRadius: "11px", backgroundColor: "var(--surface-1)", padding: "14px", boxShadow: "0 1px 2px rgba(0,0,0,.03)" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "7px", marginBottom: "9px" }}>
              <i className={`ph ${c.icon}`} style={{ fontSize: "15px", color: "var(--ink)" }} aria-hidden="true" />
              <span style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--ink-subtle)" }}>{c.label}</span>
            </div>
            <div style={{ fontSize: "13.5px", fontWeight: 600, lineHeight: 1.4, marginBottom: "6px" }}>{c.title}</div>
            <div style={{ fontSize: "12px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>{c.detail}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Right column: THE MOVE ───────────────────────────────────────────────────

function TheMove({ ready, thin, human, contact, buyer, conversion, reasoning, talkingPoints, draft, onDraft, onEdit, focusDraft, draftRef, sequence, onSequence, stage, onStage }: {
  ready: boolean; thin: boolean; human: string | null; contact: Contact | null; buyer: BuyerContact | null; conversion: Prediction | null; reasoning: ReasonStep[];
  talkingPoints: TalkingPoint[];
  draft: DraftState; onDraft: () => void; onEdit: (t: string) => void; focusDraft: () => void;
  draftRef: React.RefObject<HTMLTextAreaElement | null>;
  sequence: SeqState; onSequence: () => void; stage: Stage; onStage: (s: Stage) => void;
}) {
  return (
    <aside style={{ width: "330px", flexShrink: 0, borderLeft: "1px solid var(--border-subtle)", backgroundColor: "var(--surface-2)", display: "flex", flexDirection: "column", position: "sticky", top: 0, alignSelf: "stretch", minHeight: "100vh" }}>
      <div style={{ padding: "18px 20px", borderBottom: "1px solid var(--border-subtle)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <i className="ph-fill ph-sparkle" style={{ fontSize: "16px", color: "var(--blue)" }} aria-hidden="true" />
          <span style={{ fontSize: "13.5px", fontWeight: 700 }}>The move</span>
        </div>
        <span style={{ fontSize: "10.5px", fontWeight: 700, color: "var(--blue-hover)", backgroundColor: "var(--surface-1)", border: "1px solid var(--blue-border)", borderRadius: "999px", padding: "3px 9px" }}>Needs approval</span>
      </div>

      <div style={{ flex: 1, overflowY: "auto", padding: "18px 20px", display: "flex", flexDirection: "column", gap: "16px" }}>
        {!ready ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "13px" }}>
            <Skeleton w="50%" h={11} />
            <SkeletonText lines={3} />
          </div>
        ) : (
          <>
            {conversion && <ConversionBlock p={conversion} />}
            {(contact || buyer) && <ContactBlock contact={contact} buyer={buyer} />}
            <Tracker stage={stage} onStage={onStage} />
            {thin ? (
              <Hold draft={draft} onDraft={onDraft} onEdit={onEdit} draftRef={draftRef} />
            ) : (
              <>
                {reasoning.length > 0 && <Reasoning steps={reasoning} />}
                {talkingPoints.length > 0 && <TalkingPoints points={talkingPoints} />}
                <DraftArea human={human} draft={draft} onDraft={onDraft} onEdit={onEdit} focusDraft={focusDraft} draftRef={draftRef} />
                <SequenceArea sequence={sequence} onSequence={onSequence} />
              </>
            )}
          </>
        )}
      </div>
    </aside>
  );
}

// The outreach tracker. Progress the account through the funnel with one tap. "Sent"
// marks it contacted, "Replied"/"Meeting" log an outreach outcome, "Won"/"Lost" set the
// terminal status that feeds the cross-customer outcome loop (the memory moat). DevSignal
// never sends anything; this is a record of what the human did.
const PROG: { key: Stage; label: string }[] = [
  { key: "tosend",  label: "To send" },
  { key: "sent",    label: "Sent" },
  { key: "replied", label: "Replied" },
  { key: "meeting", label: "Meeting" },
];
const PROG_ORDER: Stage[] = ["tosend", "sent", "replied", "meeting"];

function Tracker({ stage, onStage }: { stage: Stage; onStage: (s: Stage) => void }) {
  const terminal = stage === "won" || stage === "lost";
  const idx = terminal ? PROG_ORDER.length - 1 : PROG_ORDER.indexOf(stage);
  return (
    <div style={{ border: "1px solid var(--border-subtle)", borderRadius: "11px", backgroundColor: "var(--surface-1)", padding: "13px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "11px" }}>
        <span style={{ fontSize: "10px", fontWeight: 600, color: "var(--ink-subtle)" }}>Outreach</span>
        {stage === "won" && <span style={{ fontSize: "10px", fontWeight: 700, color: "var(--good)", backgroundColor: "var(--good-tint)", border: "1px solid var(--good-line)", borderRadius: "999px", padding: "2px 9px" }}>Won</span>}
        {stage === "lost" && <span style={{ fontSize: "10px", fontWeight: 700, color: "var(--ink-subtle)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "999px", padding: "2px 9px" }}>Lost</span>}
      </div>
      <div style={{ display: "flex", gap: "5px" }}>
        {PROG.map((s, i) => {
          const done = !terminal && i <= idx;
          const cur = !terminal && s.key === stage;
          return (
            <button key={s.key} onClick={() => onStage(s.key)} className="ds-press" style={{
              flex: 1, padding: "7px 3px", borderRadius: "7px", cursor: "pointer", fontFamily: "inherit",
              fontSize: "10px", fontWeight: 600, lineHeight: 1.1, whiteSpace: "nowrap",
              border: `1px solid ${cur ? "var(--blue)" : done ? "var(--blue-border)" : "var(--border)"}`,
              backgroundColor: cur ? "var(--blue)" : done ? "var(--blue-muted)" : "var(--surface-2)",
              color: cur ? "#fff" : done ? "var(--blue-hover)" : "var(--ink-subtle)",
            }}>{s.label}</button>
          );
        })}
      </div>
      <div style={{ display: "flex", gap: "7px", marginTop: "8px" }}>
        <button onClick={() => onStage("won")} className="ds-press" style={{
          flex: 1, padding: "7px", borderRadius: "7px", cursor: "pointer", fontFamily: "inherit", fontSize: "11px", fontWeight: 700,
          border: `1px solid ${stage === "won" ? "var(--good-line)" : "var(--border)"}`,
          backgroundColor: stage === "won" ? "var(--good)" : "var(--surface-2)",
          color: stage === "won" ? "#fff" : "var(--good)",
        }}>Won</button>
        <button onClick={() => onStage("lost")} className="ds-press" style={{
          flex: 1, padding: "7px", borderRadius: "7px", cursor: "pointer", fontFamily: "inherit", fontSize: "11px", fontWeight: 700,
          border: "1px solid var(--border)",
          backgroundColor: stage === "lost" ? "var(--ink-subtle)" : "var(--surface-2)",
          color: stage === "lost" ? "#fff" : "var(--ink-subtle)",
        }}>Lost</button>
      </div>
    </div>
  );
}

// The follow-up sequence. One tap drafts a full 2-4 touch cadence (email + LinkedIn),
// each grounded in the signal, each copyable. The human sends every message.
function SequenceArea({ sequence, onSequence }: { sequence: SeqState; onSequence: () => void }) {
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "10px" }}>
        <span style={{ fontSize: "10px", fontWeight: 600, color: "var(--ink-subtle)" }}>Follow-up sequence</span>
        <button onClick={onSequence} disabled={!!sequence.loading} className="ds-press" style={{
          display: "inline-flex", alignItems: "center", gap: "6px", fontFamily: "inherit",
          fontSize: "11.5px", fontWeight: 600, cursor: sequence.loading ? "default" : "pointer",
          color: "var(--blue-hover)", backgroundColor: "var(--surface-1)",
          border: "1px solid var(--blue-border)", borderRadius: "8px", padding: "5px 11px",
        }}>
          <i className="ph ph-stack" style={{ fontSize: "13px" }} aria-hidden="true" />
          {sequence.loading ? "Drafting…" : sequence.steps && sequence.steps.length ? "Redraft" : "Draft the sequence"}
        </button>
      </div>
      {sequence.error && <p style={{ margin: 0, fontSize: "12px", color: "var(--danger)" }}>{sequence.error}</p>}
      {!sequence.steps && !sequence.loading && !sequence.error && (
        <p style={{ margin: 0, fontSize: "12px", lineHeight: 1.5, color: "var(--ink-subtle)" }}>A full follow-up cadence you send yourself. DevSignal drafts every touch, grounded in the signal.</p>
      )}
      {sequence.steps && sequence.steps.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          {sequence.steps.map((s) => (
            <div key={s.step} style={{ border: "1px solid var(--border-subtle)", borderRadius: "10px", backgroundColor: "var(--surface-1)", padding: "11px 12px" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "6px" }}>
                <span style={{ fontSize: "10px", fontWeight: 700, color: "var(--ink-subtle)", textTransform: "capitalize" }}>
                  Step {s.step} · {s.channel}{s.waitDays ? ` · +${s.waitDays}d` : ""}
                </span>
                <button onClick={() => { void navigator.clipboard?.writeText((s.subject ? `Subject: ${s.subject}\n\n` : "") + s.body); }} className="ds-press" style={{
                  fontSize: "10.5px", fontWeight: 600, color: "var(--ink-muted)", background: "none",
                  border: "1px solid var(--border)", borderRadius: "6px", padding: "2px 8px", cursor: "pointer", fontFamily: "inherit",
                }}>Copy</button>
              </div>
              {s.subject && <div style={{ fontSize: "12px", fontWeight: 600, color: "var(--ink)", marginBottom: "3px" }}>{s.subject}</div>}
              <p style={{ margin: 0, fontSize: "12.5px", lineHeight: 1.55, color: "var(--ink-muted)" }}>{s.body}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Talking points — quick angles to riff on, lighter than the full draft. Each is
// grounded in the real signal (the LLM is told never to invent). Hidden when empty.
function TalkingPoints({ points }: { points: TalkingPoint[] }) {
  return (
    <div>
      <div style={{ fontSize: "10px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "10px" }}>Talking points</div>
      <div style={{ display: "flex", flexDirection: "column", gap: "9px" }}>
        {points.map((p, i) => (
          <div key={i} style={{ display: "flex", gap: "9px", alignItems: "flex-start" }}>
            <i className="ph-fill ph-chat-teardrop-dots" style={{ fontSize: "14px", color: "var(--blue)", marginTop: "2px", flexShrink: 0 }} aria-hidden="true" />
            <div style={{ minWidth: 0 }}>
              <p style={{ margin: 0, fontSize: "13px", lineHeight: 1.5, color: "var(--ink)", fontWeight: 500 }}>{p.angle}</p>
              {p.why && <p style={{ margin: "2px 0 0", fontSize: "12px", lineHeight: 1.45, color: "var(--ink-subtle)" }}>{p.why}</p>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// Conversion likelihood — from the cross-customer outcome pool. Honest by construction:
// shows the band, the basis, and (when it is real outcome data) the sample size; a thin
// pool reads as a labelled heuristic, never a fabricated number.
function ConversionBlock({ p }: { p: Prediction }) {
  const base = p.likelihood === "high"
    ? { tint: "var(--good-tint)", border: "var(--good-line)", fg: "var(--good)", label: "High" }
    : p.likelihood === "low"
    ? { tint: "var(--surface-2)", border: "var(--border)", fg: "var(--ink-subtle)", label: "Low" }
    : p.likelihood === "medium"
    ? { tint: "var(--blue-muted)", border: "var(--blue-border)", fg: "var(--blue-hover)", label: "Medium" }
    : { tint: "var(--surface-2)", border: "var(--border)", fg: "var(--ink-subtle)", label: "Unknown" };
  // A heuristic (no real outcome pool yet) must not wear a confident colour: a green
  // "High" next to "N=0" oversells. Keep the label, drop the colour until real outcomes.
  const tone = p.source === "outcomes" ? base : { tint: "var(--surface-2)", border: "var(--border)", fg: "var(--ink-subtle)", label: base.label };
  return (
    <div style={{ border: "1px solid var(--border-subtle)", borderRadius: "11px", backgroundColor: "var(--surface-1)", padding: "13px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
        <span style={{ fontSize: "10px", fontWeight: 600, color: "var(--ink-subtle)" }}>Conversion likelihood</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontSize: "11px", fontWeight: 700, padding: "2px 9px", borderRadius: "999px", backgroundColor: tone.tint, color: tone.fg, border: `1px solid ${tone.border}` }}>
          {tone.label}{p.conversionRate != null ? ` · ${Math.round(p.conversionRate * 100)}%` : ""}
        </span>
      </div>
      <p style={{ margin: 0, fontSize: "12px", lineHeight: 1.5, color: "var(--ink-subtle)" }}>{p.basis}</p>
    </div>
  );
}

// Who to reach — the warmest human, enriched honestly. The GitHub profile (the engineer
// who engaged) and a CONFIRMED LinkedIn buyer (the worker matched name + company; this is
// the confirmed-profile exception to the old no-LinkedIn rule). Real fields only, each
// self-hides when absent.
function ContactBlock({ contact, buyer }: { contact: Contact | null; buyer: BuyerContact | null }) {
  const name = contact?.name || buyer?.name || "";
  const company = contact?.company || buyer?.company;
  const sub = [buyer?.title, company, contact?.location].filter(Boolean).join("  ·  ");
  return (
    <div style={{ border: "1px solid var(--border-subtle)", borderRadius: "11px", backgroundColor: "var(--surface-1)", padding: "13px" }}>
      <div style={{ fontSize: "10px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "9px" }}>Who to reach</div>
      <div style={{ fontSize: "13.5px", fontWeight: 700, color: "var(--ink)" }}>{name}</div>
      {sub && <div style={{ fontSize: "12px", color: "var(--ink-subtle)", marginTop: "2px" }}>{sub}</div>}
      {/* A published WORK email is the strongest reachable signal (they use their name at the
          company), so it gets its own highlighted row with a badge, above the chips. */}
      {contact?.email && contact.emailKind === "work" && (
        <a href={`mailto:${contact.email}`} target="_blank" rel="noopener noreferrer" className="ds-press" style={{
          display: "flex", alignItems: "center", gap: "8px", marginTop: "11px", textDecoration: "none",
          backgroundColor: "var(--green-muted, color-mix(in srgb, var(--hue-green) 12%, transparent))",
          border: "1px solid color-mix(in srgb, var(--hue-green) 34%, transparent)", borderRadius: "9px", padding: "8px 10px",
        }}>
          <i className="ph-fill ph-buildings" style={{ fontSize: "14px", color: "var(--hue-green)", flexShrink: 0 }} aria-hidden="true" />
          <span style={{ fontSize: "12px", fontWeight: 700, color: "var(--ink)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{contact.email}</span>
          <span style={{ marginLeft: "auto", flexShrink: 0, fontSize: "9.5px", fontWeight: 700, color: "var(--hue-green)" }}>work email</span>
        </a>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "7px", marginTop: "11px" }}>
        {contact?.profileUrl && <ContactLink href={contact.profileUrl} icon="ph-github-logo" label={contact.handle ? `@${contact.handle}` : "GitHub"} />}
        {buyer?.linkedinUrl && <ContactLink href={buyer.linkedinUrl} icon="ph-linkedin-logo" label="LinkedIn" />}
        {/* A personal email still shows as a normal chip, marked so the founder knows it is a
            weaker (non-work) address. The work email above is deliberately not duplicated here. */}
        {contact?.email && contact.emailKind !== "work" && <ContactLink href={`mailto:${contact.email}`} icon="ph-envelope-simple" label={contact.email} sub="personal" />}
      </div>
    </div>
  );
}

function ContactLink({ href, icon, label, sub }: { href: string; icon: string; label: string; sub?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="ds-press" style={{
      display: "inline-flex", alignItems: "center", gap: "6px", maxWidth: "100%",
      fontSize: "11.5px", fontWeight: 600, color: "var(--ink-muted)", textDecoration: "none",
      backgroundColor: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "7px", padding: "4px 9px",
    }}>
      <i className={`ph ${icon}`} style={{ fontSize: "13px", flexShrink: 0 }} aria-hidden="true" />
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
      {sub && <span style={{ flexShrink: 0, fontSize: "9px", fontWeight: 600, color: "var(--ink-subtle)" }}>{sub}</span>}
    </a>
  );
}

function Reasoning({ steps }: { steps: ReasonStep[] }) {
  return (
    <div>
      <div style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "12px" }}>How DevSignal reasoned</div>
      {steps.map((s, i) => (
        <div key={i} style={{ display: "flex", gap: "10px" }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <i className="ph-fill ph-check-circle" style={{ fontSize: "15px", color: "var(--blue)" }} aria-hidden="true" />
            {i < steps.length - 1 && <div style={{ width: "1.5px", flex: 1, backgroundColor: "var(--blue-border)" }} />}
          </div>
          <div style={{ paddingBottom: i < steps.length - 1 ? "13px" : 0 }}>
            <div style={{ fontSize: "12.5px", fontWeight: 600, lineHeight: 1.4 }}>{s.title}</div>
            <div style={{ fontSize: "11.5px", color: "var(--ink-subtle)", marginTop: "2px", lineHeight: 1.45 }}>{s.detail}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function DraftArea({ human, draft, onDraft, onEdit, focusDraft, draftRef }: {
  human: string | null; draft: DraftState; onDraft: () => void; onEdit: (t: string) => void;
  focusDraft: () => void; draftRef: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const [copied, setCopied] = useState(false);
  async function use() {
    if (!draft.message) return;
    try { await navigator.clipboard.writeText(draft.message); } catch { /* blocked */ }
    setCopied(true); setTimeout(() => setCopied(false), 1600);
  }

  if (!draft.message) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        <button onClick={onDraft} disabled={draft.loading} className="ds-press" style={primaryBtn(draft.loading)}>
          <i className="ph-fill ph-pen-nib" style={{ fontSize: "14px" }} aria-hidden="true" />
          {draft.loading ? "Drafting…" : "Draft the message"}
        </button>
        {draft.error && <span style={{ fontSize: "12.5px", color: "var(--danger)" }}>{draft.error}</span>}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <div style={{ border: "1px solid var(--border-subtle)", borderRadius: "11px", backgroundColor: "var(--surface-1)", overflow: "hidden" }}>
        <div style={{ padding: "10px 13px", borderBottom: "1px solid var(--border-subtle)", display: "flex", alignItems: "center", gap: "7px" }}>
          <i className="ph-fill ph-sparkle" style={{ fontSize: "12px", color: "var(--blue)" }} aria-hidden="true" />
          <span style={{ fontSize: "11.5px", fontWeight: 600, color: "var(--blue-hover)" }}>Drafted reply</span>
          {human && <span style={{ marginLeft: "auto", fontSize: "11px", color: "var(--ink-subtle)" }}>to {human}</span>}
        </div>
        <textarea ref={draftRef} value={draft.message} onChange={(e) => onEdit(e.target.value)} rows={6}
          style={{ width: "100%", resize: "vertical", fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", lineHeight: 1.6, color: "var(--ink)", backgroundColor: "var(--surface-1)", border: "none", padding: "13px", outline: "none", boxSizing: "border-box", display: "block" }} />
      </div>
      <button onClick={use} className="ds-press" style={primaryBtn(false, "11px")}>
        <i className={copied ? "ph-fill ph-check" : "ph-fill ph-paper-plane-tilt"} style={{ fontSize: "14px" }} aria-hidden="true" />
        {copied ? "Copied" : "Use this message"}
      </button>
      <div style={{ display: "flex", gap: "9px" }}>
        <button onClick={focusDraft} style={secondaryBtn}>Edit</button>
        <button onClick={onDraft} disabled={draft.loading} style={secondaryBtn}>{draft.loading ? "Drafting…" : "Regenerate"}</button>
      </div>
    </div>
  );
}

function Hold({ draft, onDraft, onEdit, draftRef }: {
  draft: DraftState; onDraft: () => void; onEdit: (t: string) => void; draftRef: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const [copied, setCopied] = useState(false);
  async function use() {
    if (!draft.message) return;
    try { await navigator.clipboard.writeText(draft.message); } catch { /* blocked */ }
    setCopied(true); setTimeout(() => setCopied(false), 1600);
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <div style={{ border: "1px solid var(--border-subtle)", borderRadius: "11px", backgroundColor: "var(--surface-1)", padding: "14px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "7px", marginBottom: "8px" }}>
          <i className="ph ph-moon-stars" style={{ fontSize: "15px", color: "var(--ink-subtle)" }} aria-hidden="true" />
          <span style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--ink-subtle)" }}>Investigate</span>
        </div>
        <p style={{ margin: 0, fontSize: "13px", lineHeight: 1.55, color: "var(--ink-muted)" }}>
          A real signal, but no named person to reach yet. Find the right contact before you send anything.
        </p>
      </div>

      {!draft.message ? (
        <button onClick={onDraft} disabled={draft.loading} style={{ ...secondaryBtn, alignSelf: "flex-start" }}>
          {draft.loading ? "Drafting…" : "Draft one anyway →"}
        </button>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <textarea ref={draftRef} value={draft.message} onChange={(e) => onEdit(e.target.value)} rows={6}
            style={{ width: "100%", resize: "vertical", fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", lineHeight: 1.6, color: "var(--ink)", backgroundColor: "var(--surface-1)", border: "1px solid var(--border-subtle)", borderRadius: "11px", padding: "13px", outline: "none", boxSizing: "border-box" }} />
          <button onClick={use} className="ds-press" style={primaryBtn(false, "11px")}>
            <i className={copied ? "ph-fill ph-check" : "ph-fill ph-paper-plane-tilt"} style={{ fontSize: "14px" }} aria-hidden="true" />
            {copied ? "Copied" : "Use this message"}
          </button>
        </div>
      )}
      {draft.error && <span style={{ fontSize: "12.5px", color: "var(--danger)" }}>{draft.error}</span>}
    </div>
  );
}

// ─── Left sidebar ─────────────────────────────────────────────────────────────

function SiblingList({ siblings, focusId, focusName, onSelect }: {
  siblings: Sibling[]; focusId: string; focusName: string; onSelect: (s: Sibling) => void;
}) {
  // Ensure the focused account always appears in the list, even before /accounts loads.
  const list = siblings.some((s) => s.id === focusId) ? siblings : [{ id: focusId, name: focusName }, ...siblings];
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
      <div style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "12px" }}>In your read</div>
      <div style={{ display: "flex", flexDirection: "column", gap: "2px", overflowY: "auto" }}>
        {list.map((s) => {
          const active = s.id === focusId;
          return (
            <button key={s.id} onClick={() => onSelect(s)} className="ws-row" style={{
              display: "flex", alignItems: "center", gap: "9px", width: "100%", textAlign: "left",
              padding: "8px 9px", borderRadius: "8px", cursor: active ? "default" : "pointer",
              border: active ? "1px solid var(--border)" : "1px solid transparent",
              backgroundColor: active ? "var(--surface-1)" : "transparent",
              fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", fontWeight: active ? 600 : 500,
              color: active ? "var(--ink)" : "var(--ink-muted)",
            }}>
              <Mark name={s.name} />
              <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ─── Atoms ───────────────────────────────────────────────────────────────────

const MARK_COLORS = ["#1C2B4A", "#7A3FA8", "#3F6B8A", "#B5742A", "#2E7D6B"];

function AccountMark({ name, url }: { name: string; url?: string | null }) {
  return <Logo name={name} url={url} size={46} radius={11} />;
}

function Mark({ name, url }: { name: string; url?: string | null }) {
  return <Logo name={name} url={url} size={20} radius={6} />;
}

// ─── Per-account AI chat (the "Ask AI" slide-in) ──────────────────────────────
// A scoped chat over the open account. Reuses the grounded chat engine (/api/signal/ask,
// scoped by naming the account so its evidence-based reasoning fires) + the real drafter
// (/api/companion/draft). Honest by construction: answers cite the account's real signals.

function AccountChat({ id, name, accessToken, thin, onClose }: { id: string; name: string; accessToken: string; thin: boolean; onClose: () => void }) {
  const [msgs, setMsgs] = useState<{ role: "user" | "ai"; text: string }[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const auth = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [msgs, busy]);
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [onClose]);

  async function ask(q: string) {
    const question = q.trim();
    if (!question || busy) return;
    setMsgs((m) => [...m, { role: "user", text: question }]);
    setInput("");
    setBusy(true);
    try {
      // Scope to this account by naming it, so runAsk's evidence-based reasoning fires.
      const scoped = question.toLowerCase().includes(name.toLowerCase()) ? question : `About ${name}: ${question}`;
      const res = await fetch("/api/signal/ask", { method: "POST", headers: auth, body: JSON.stringify({ question: scoped }) });
      const j = await res.json();
      setMsgs((m) => [...m, { role: "ai", text: String(j.answer || j.error || "Could not answer right now.") }]);
    } catch { setMsgs((m) => [...m, { role: "ai", text: "Something went wrong. Try again." }]); }
    setBusy(false);
  }

  async function draft() {
    if (busy) return;
    setMsgs((m) => [...m, { role: "user", text: "Draft an outreach message." }]);
    setBusy(true);
    try {
      const res = await fetch("/api/companion/draft", { method: "POST", headers: auth, body: JSON.stringify({ id }) });
      const j = await res.json();
      setMsgs((m) => [...m, { role: "ai", text: String(j.message || j.error || "Could not draft right now.") }]);
    } catch { setMsgs((m) => [...m, { role: "ai", text: "Something went wrong. Try again." }]); }
    setBusy(false);
  }

  return (
    <div style={{ position: "fixed", top: "48px", right: 0, bottom: 0, width: "min(400px, 92vw)", backgroundColor: "var(--surface-1)", borderLeft: "1px solid var(--border)", boxShadow: "-8px 0 24px rgba(16,24,40,.10)", display: "flex", flexDirection: "column", zIndex: 50, animation: "rise .22s var(--ease) both" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "9px", padding: "14px 16px", borderBottom: "1px solid var(--border-subtle)" }}>
        <i className="ph-fill ph-sparkle" style={{ fontSize: "15px", color: "var(--blue)" }} aria-hidden="true" />
        <span style={{ fontSize: "13.5px", fontWeight: 700 }}>AI Chat</span>
        <span style={{ fontSize: "12.5px", color: "var(--ink-subtle)" }}>· {name}</span>
        <button onClick={onClose} className="ds-press" style={{ marginLeft: "auto", background: "none", border: "none", cursor: "pointer", color: "var(--ink-subtle)", fontSize: "16px", lineHeight: 1 }} aria-label="Close">
          <i className="ph ph-x" aria-hidden="true" />
        </button>
      </div>
      <div ref={scrollRef} style={{ flex: 1, overflowY: "auto", padding: "16px", display: "flex", flexDirection: "column", gap: "12px" }}>
        {msgs.length === 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <p style={{ margin: 0, fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.5 }}>Ask anything about {name}, grounded in their real signals.</p>
            {["What is their strongest signal?", "How should I approach them?", "Why do they fit?"].map((s) => (
              <button key={s} onClick={() => void ask(s)} className="ds-press" style={{ textAlign: "left", fontSize: "12.5px", color: "var(--ink-muted)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border-subtle)", borderRadius: "9px", padding: "8px 11px", cursor: "pointer" }}>{s}</button>
            ))}
          </div>
        )}
        {msgs.map((m, i) => (
          m.role === "user"
            ? <div key={i} style={{ alignSelf: "flex-end", maxWidth: "85%", fontSize: "13px", fontWeight: 600, color: "#fff", backgroundColor: "var(--ink)", borderRadius: "12px 12px 3px 12px", padding: "9px 13px" }}>{m.text}</div>
            : <div key={i} style={{ display: "flex", gap: "9px", alignItems: "flex-start" }}>
                <i className="ph-fill ph-sparkle" style={{ fontSize: "13px", color: "var(--blue)", marginTop: "3px", flexShrink: 0 }} aria-hidden="true" />
                <p style={{ margin: 0, fontSize: "13px", lineHeight: 1.6, color: "var(--ink)", whiteSpace: "pre-wrap" }}>{m.text}</p>
              </div>
        ))}
        {busy && <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "var(--ink-subtle)", fontSize: "12.5px" }}><i className="ph-fill ph-sparkle" style={{ fontSize: "13px", color: "var(--blue)" }} aria-hidden="true" />Thinking<span className="ds-caret" aria-hidden="true" /></div>}
      </div>
      <div style={{ padding: "12px 14px", borderTop: "1px solid var(--border-subtle)" }}>
        {!thin && <button onClick={() => void draft()} disabled={busy} className="ds-press" style={{ display: "inline-flex", alignItems: "center", gap: "6px", marginBottom: "9px", fontSize: "12px", fontWeight: 600, color: "var(--blue-hover)", backgroundColor: "var(--blue-muted)", border: "1px solid var(--blue-border)", borderRadius: "8px", padding: "6px 11px", cursor: busy ? "default" : "pointer" }}><i className="ph-fill ph-pen-nib" style={{ fontSize: "12px" }} aria-hidden="true" />Draft outreach</button>}
        <form onSubmit={(e) => { e.preventDefault(); void ask(input); }} style={{ display: "flex", gap: "8px", alignItems: "center" }}>
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder={`Ask about ${name}...`} style={{ flex: 1, minWidth: 0, fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "9px", padding: "10px 12px", outline: "none", boxSizing: "border-box" }} />
          <button type="submit" disabled={busy || !input.trim()} className="ds-press" style={{ flexShrink: 0, width: "36px", height: "36px", borderRadius: "9px", border: "none", backgroundColor: "var(--blue)", color: "#fff", cursor: busy || !input.trim() ? "default" : "pointer", display: "flex", alignItems: "center", justifyContent: "center" }} aria-label="Send"><i className="ph-fill ph-arrow-up" style={{ fontSize: "15px" }} aria-hidden="true" /></button>
        </form>
      </div>
    </div>
  );
}

function Label({ icon, children }: { icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "11px", fontWeight: 600, color: "var(--ink-subtle)" }}>
      {icon}<span>{children}</span>
    </div>
  );
}


function primaryBtn(loading?: boolean, padding = "10px 16px"): React.CSSProperties {
  return {
    display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "7px",
    backgroundColor: "var(--blue)", color: "#fff", border: "none", borderRadius: "9px", padding,
    fontFamily: "var(--font-geist-sans)", fontSize: "13.5px", fontWeight: 600,
    cursor: loading ? "default" : "pointer", boxShadow: "var(--accent-shadow)",
  };
}

const secondaryBtn: React.CSSProperties = {
  flex: 1, backgroundColor: "var(--surface-1)", color: "var(--ink)", border: "1px solid var(--border)",
  borderRadius: "9px", padding: "9px", fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", fontWeight: 600, cursor: "pointer",
};
