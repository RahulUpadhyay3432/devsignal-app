"use client";

// Chat Companion (design screen 05), wired to real data. Conversations now PERSIST
// per user across sessions/reloads/tab switches via /api/signal/chat. Sidebar lists
// saved threads (click to reopen, "New" to start fresh). Reuses /api/signal/ask
// (real steps + evidence), detects the context account, reuses /api/companion/draft
// for "Draft the move". No fabrication, no em-dashes.

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Skeleton } from "./craft";
import { CockpitNav, type CockpitTab } from "./CockpitNav";

const MONO = "var(--font-geist-mono)";

interface AskSource { title: string; url: string; snippet: string }
interface AskData {
  answer: string; sources: AskSource[]; internalUsed: boolean; searchedWeb: boolean;
  steps: string[]; evidence: string[];
}
interface Account { id: string; name: string }
type ChatMessage =
  | { role: "user"; text: string }
  | ({ role: "assistant" } & AskData & { context?: Account });
interface ChatThread { id: string; title: string; messages: ChatMessage[]; context?: Account; updatedAt: string }
interface DraftState { loading?: boolean; message?: string; error?: string }

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try { return JSON.parse(text) as Record<string, unknown>; }
  catch { throw new Error(res.ok ? "Unexpected response." : `Request failed (${res.status}).`); }
}

function newId(): string {
  try { return crypto.randomUUID(); } catch { return `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`; }
}

function detectAccount(question: string, accounts: Account[]): Account | undefined {
  for (const a of accounts) {
    if (!a.name || a.name.length < 3) continue;
    const re = new RegExp(`\\b${a.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    if (re.test(question)) return a;
  }
  return undefined;
}

const SUGGESTIONS = ["Who are my warmest accounts right now?", "What changed since last time?", "Who's gone quiet this week?"];

export function ChatView({ accessToken, email, onNavigate }: {
  accessToken: string;
  email: string;
  onNavigate: (tab: CockpitTab) => void;
}) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [currentId, setCurrentId] = useState<string>("");
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [drafts, setDrafts] = useState<Record<string, DraftState>>({});
  const [threadsLoading, setThreadsLoading] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const auth = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };

  const current = threads.find((t) => t.id === currentId);
  const messages = current?.messages ?? [];
  const context = current?.context;

  // Accounts (for context detection) + persisted threads, once on mount.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/companion/accounts", { method: "POST", headers: auth });
        const data = await readJson(res);
        if (!cancelled && Array.isArray(data.reads)) setAccounts((data.reads as Account[]).map((r) => ({ id: r.id, name: r.name })));
      } catch { /* context detection just stays off */ }
    })();
    (async () => {
      try {
        const res = await fetch("/api/signal/chat", { headers: auth });
        const data = await readJson(res);
        if (!cancelled && Array.isArray(data.threads)) {
          const loaded = (data.threads as ChatThread[]).filter((t) => t && t.id && Array.isArray(t.messages));
          setThreads(loaded);
          if (loaded.length) setCurrentId(loaded[0].id);
        }
      } catch { /* start fresh */ }
      finally { if (!cancelled) setThreadsLoading(false); }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  useEffect(() => { scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" }); }, [currentId, messages.length, sending]);

  // Auto-grow the input with its content (up to a cap), and shrink back on reset/send.
  // Keyed on `input` so it also fires on programmatic changes (e.g. clear after submit).
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 160) + "px";
  }, [input]);

  const persist = useCallback((next: ChatThread[]) => {
    fetch("/api/signal/chat", { method: "POST", headers: auth, body: JSON.stringify({ threads: next }) }).catch(() => { /* remembered next time */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const submit = useCallback(async (raw?: string) => {
    const question = (raw ?? input).trim();
    if (!question || sending) return;
    setError("");
    setInput("");
    const found = detectAccount(question, accounts);
    const now = new Date().toISOString();

    const existing = threads.find((t) => t.id === currentId);
    const threadId = existing ? existing.id : newId();
    const ctx = found ?? existing?.context;

    // Append the user message; new thread floats to the top.
    setThreads((prev) => {
      const idx = prev.findIndex((t) => t.id === threadId);
      const userMsg: ChatMessage = { role: "user", text: question };
      if (idx === -1) return [{ id: threadId, title: question, messages: [userMsg], context: ctx, updatedAt: now }, ...prev];
      const t = prev[idx];
      const updated: ChatThread = { ...t, messages: [...t.messages, userMsg], context: ctx, updatedAt: now };
      return [updated, ...prev.filter((_, i) => i !== idx)];
    });
    setCurrentId(threadId);
    setSending(true);

    try {
      const res = await fetch("/api/signal/ask", { method: "POST", headers: auth, body: JSON.stringify({ question }) });
      const data = await readJson(res);
      if (data.error) { setError(String(data.error)); setSending(false); return; }
      const assistant: ChatMessage = {
        role: "assistant",
        answer: String(data.answer ?? ""),
        sources: (data.sources as AskSource[]) ?? [],
        internalUsed: !!data.internalUsed,
        searchedWeb: !!data.searchedWeb,
        steps: (data.steps as string[]) ?? [],
        evidence: (data.evidence as string[]) ?? [],
        context: ctx,
      };
      setThreads((prev) => {
        const next = prev.map((t) => (t.id === threadId ? { ...t, messages: [...t.messages, assistant], updatedAt: now } : t));
        persist(next);
        return next;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ask failed. Try again.");
    }
    setSending(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, sending, accounts, threads, currentId, accessToken, persist]);

  async function draftMove(msgIndex: number, account: Account) {
    const key = `${currentId}#${msgIndex}`;
    setDrafts((d) => ({ ...d, [key]: { loading: true } }));
    try {
      const res = await fetch("/api/companion/draft", { method: "POST", headers: auth, body: JSON.stringify({ id: account.id }) });
      const data = await readJson(res);
      if (data.error) setDrafts((d) => ({ ...d, [key]: { error: String(data.error) } }));
      else setDrafts((d) => ({ ...d, [key]: { message: String(data.message ?? "") } }));
    } catch {
      setDrafts((d) => ({ ...d, [key]: { error: "Couldn't draft the message. Try again." } }));
    }
  }
  const setDraftText = (i: number, message: string) => setDrafts((d) => ({ ...d, [`${currentId}#${i}`]: { message } }));

  const sendFeedback = useCallback((verdict: "helpful" | "not-useful", why: string) => {
    void fetch("/api/signal/chat-feedback", { method: "POST", headers: auth, body: JSON.stringify({ verdict, why }) }).catch(() => { /* best-effort */ });
  }, [auth]);

  return (
    <div style={{ minHeight: "100vh", backgroundColor: "var(--canvas)", fontFamily: "var(--font-geist-sans)", color: "var(--ink)" }}>
      <div style={{ width: "100%", display: "flex", alignItems: "stretch", minHeight: "100vh" }}>
        <CockpitNav active="ask" email={email} onNavigate={onNavigate} context={
          <ThreadPanel threads={threads} currentId={currentId} loading={threadsLoading}
            onSelect={(id) => setCurrentId(id)} onNew={() => setCurrentId("")} />
        } />

        <main style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", height: "100vh", position: "sticky", top: 0 }}>
          {/* header */}
          <div style={{ padding: "18px 30px", borderBottom: "1px solid var(--border-subtle)", display: "flex", alignItems: "center", gap: "10px", flexShrink: 0 }}>
            <i className="ph-fill ph-sparkle" style={{ fontSize: "17px", color: "var(--blue)" }} aria-hidden="true" />
            <span style={{ fontSize: "15px", fontWeight: 700, letterSpacing: "-0.02em" }}>Companion</span>
            {context && (
              <>
                <span style={{ fontSize: "12px", color: "var(--ink-subtle)" }}>· context</span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "11.5px", fontWeight: 600, color: "var(--ink)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "7px", padding: "3px 9px" }}>
                  <AccountDot name={context.name} /> {context.name}
                </span>
              </>
            )}
          </div>

          {/* conversation */}
          <div ref={scrollRef} style={{ flex: 1, overflowY: "auto", padding: "26px 30px" }}>
            {messages.length === 0 ? (
              <Empty onPick={(q) => void submit(q)} />
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "22px", maxWidth: "760px", margin: "0 auto", width: "100%" }}>
                {messages.map((m, i) => m.role === "user"
                  ? <UserBubble key={i} text={m.text} />
                  : <Assistant key={i} msg={m} draft={drafts[`${currentId}#${i}`]} onDraft={() => m.context && draftMove(i, m.context)} onEditDraft={(t) => setDraftText(i, t)} onFeedback={sendFeedback} />
                )}
                {sending && <Thinking />}
                {error && <Muted tone="danger">{error}</Muted>}
              </div>
            )}
          </div>

          {/* input */}
          <div style={{ padding: "16px 30px 22px", borderTop: "1px solid var(--border-subtle)", flexShrink: 0 }}>
            <div style={{ border: "1px solid var(--border)", borderRadius: "13px", backgroundColor: "var(--surface-1)", boxShadow: "var(--shadow-card)", padding: "11px 13px", display: "flex", alignItems: "flex-end", gap: "11px", maxWidth: "760px", margin: "0 auto" }}>
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void submit(); } }}
                placeholder="Ask a follow-up, or dig into another account..."
                rows={1}
                style={{ flex: 1, resize: "none", border: "none", outline: "none", background: "transparent", fontFamily: "var(--font-geist-sans)", fontSize: "14.5px", color: "var(--ink)", lineHeight: 1.5, maxHeight: "160px", overflowY: "auto", padding: "4px 2px" }}
              />
              <button onClick={() => void submit()} disabled={!input.trim() || sending} aria-label="Send" style={{
                width: "34px", height: "34px", borderRadius: "9px", border: "none", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
                backgroundColor: input.trim() && !sending ? "var(--blue)" : "var(--surface-3)", cursor: input.trim() && !sending ? "pointer" : "default",
              }}>
                <i className="ph-fill ph-arrow-up" style={{ fontSize: "15px", color: input.trim() && !sending ? "#fff" : "var(--ink-placeholder)" }} aria-hidden="true" />
              </button>
            </div>
            <div style={{ fontSize: "11.5px", color: "var(--ink-placeholder)", marginTop: "9px", textAlign: "center" }}>
              Grounded in your connected signals. Answers cite the evidence they used.
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

// ─── Sidebar ─────────────────────────────────────────────────────────────────

function ThreadPanel({ threads, currentId, onSelect, onNew, loading }: {
  threads: ChatThread[]; currentId: string;
  onSelect: (id: string) => void; onNew: () => void; loading?: boolean;
}) {
  return (
    <div style={{ flex: 1, minHeight: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "12px" }}>
        <span style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--ink-subtle)" }}>Recent threads</span>
        <button onClick={onNew} aria-label="New thread" className="ws-row" style={{ display: "inline-flex", alignItems: "center", gap: "4px", background: "none", border: "none", cursor: "pointer", fontFamily: "var(--font-geist-sans)", fontSize: "11.5px", fontWeight: 600, color: "var(--blue-hover)", padding: "2px 4px" }}>
          <i className="ph ph-plus" style={{ fontSize: "12px" }} aria-hidden="true" /> New
        </button>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: "2px", overflowY: "auto" }}>
        {loading
          ? <div style={{ display: "flex", flexDirection: "column", gap: "8px", padding: "4px 0" }}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} w="100%" h={30} r={8} />)}</div>
          : threads.length === 0
          ? <div style={{ fontSize: "12px", color: "var(--ink-placeholder)", padding: "2px 0" }}>No threads yet.</div>
          : threads.map((t) => {
              const isCurrent = t.id === currentId;
              return (
                <button key={t.id} onClick={() => onSelect(t.id)} className="ws-row" style={{
                  fontSize: "12.5px", lineHeight: 1.35, padding: "8px 10px", borderRadius: "8px", textAlign: "left", width: "100%", cursor: "pointer",
                  fontFamily: "var(--font-geist-sans)", fontWeight: isCurrent ? 600 : 500, color: isCurrent ? "var(--ink)" : "var(--ink-muted)",
                  backgroundColor: isCurrent ? "var(--surface-1)" : "transparent",
                  border: isCurrent ? "1px solid var(--border)" : "1px solid transparent",
                  overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                }}>{t.title}</button>
              );
            })}
      </div>
    </div>
  );
}

// ─── Conversation ────────────────────────────────────────────────────────────

function UserBubble({ text }: { text: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "flex-end" }}>
      <div style={{ maxWidth: "72%", backgroundColor: "var(--ink)", color: "var(--surface-1)", borderRadius: "14px 14px 4px 14px", padding: "11px 16px", fontSize: "14px", lineHeight: 1.55 }}>{text}</div>
    </div>
  );
}

function Assistant({ msg, draft, onDraft, onEditDraft, onFeedback }: { msg: { role: "assistant" } & AskData & { context?: Account }; draft?: DraftState; onDraft: () => void; onEditDraft: (t: string) => void; onFeedback: (verdict: "helpful" | "not-useful", why: string) => void }) {
  return (
    <div style={{ display: "flex", gap: "13px" }}>
      <div style={{ width: "30px", height: "30px", borderRadius: "9px", backgroundColor: "var(--blue-muted)", border: "1px solid var(--blue-border)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        <i className="ph-fill ph-sparkle" style={{ fontSize: "14px", color: "var(--blue)" }} aria-hidden="true" />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        {msg.steps.length > 0 && (
          <div style={{ border: "1px solid var(--border-subtle)", borderRadius: "11px", backgroundColor: "var(--surface-2)", padding: "12px 14px", marginBottom: "13px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "11px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "10px" }}>
              <i className="ph ph-path" style={{ fontSize: "13px" }} aria-hidden="true" /> Reasoning · {msg.steps.length} {msg.steps.length === 1 ? "step" : "steps"}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {msg.steps.map((s, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: "9px", fontSize: "12.5px", color: "var(--ink-muted)" }}>
                  <i className="ph-fill ph-check-circle" style={{ fontSize: "14px", color: "var(--blue)", flexShrink: 0 }} aria-hidden="true" /> {s}
                </div>
              ))}
            </div>
          </div>
        )}

        <div style={{ fontSize: "14.5px", lineHeight: 1.62, color: "var(--ink)", whiteSpace: "pre-wrap" }}>{msg.answer}</div>

        {(msg.evidence.length > 0 || msg.sources.length > 0) && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "13px" }}>
            {msg.evidence.map((e, i) => (
              <span key={`e${i}`} style={chipStyle}>
                <i className="ph ph-git-fork" style={{ fontSize: "12px", color: "var(--ink-subtle)" }} aria-hidden="true" /> {e}
              </span>
            ))}
            {msg.sources.slice(0, 4).map((s, i) => {
              let host = s.url; try { host = new URL(s.url).hostname.replace(/^www\./, ""); } catch { /* keep */ }
              return (
                <a key={`s${i}`} href={s.url} target="_blank" rel="noopener noreferrer" style={{ ...chipStyle, textDecoration: "none" }}>
                  <i className="ph ph-link" style={{ fontSize: "12px", color: "var(--ink-subtle)" }} aria-hidden="true" /> {host}
                </a>
              );
            })}
          </div>
        )}

        {msg.context && !draft?.message && (
          <div style={{ display: "flex", alignItems: "center", gap: "14px", marginTop: "14px" }}>
            <button onClick={onDraft} disabled={draft?.loading} style={actionLink}>
              <i className="ph ph-arrow-bend-down-right" style={{ fontSize: "14px" }} aria-hidden="true" /> {draft?.loading ? "Drafting…" : `Draft the move on ${msg.context.name}`}
            </button>
            {draft?.error && <Muted tone="danger">{draft.error}</Muted>}
          </div>
        )}

        {draft?.message && (
          <DraftPanel message={draft.message} onEdit={onEditDraft} onRegenerate={onDraft} regenerating={draft.loading} />
        )}

        <FeedbackRow onSend={onFeedback} />
      </div>
    </div>
  );
}

// Per-answer feedback — teaches the assistant what lands. Sends to /api/signal/chat-feedback.
function FeedbackRow({ onSend }: { onSend: (verdict: "helpful" | "not-useful", why: string) => void }) {
  const [state, setState] = useState<"idle" | "why" | "done">("idle");
  const [why, setWhy] = useState("");

  if (state === "done") return <div style={{ marginTop: "12px", fontFamily: MONO, fontSize: "10.5px", color: "var(--ink-placeholder)" }}>Thanks, noted.</div>;

  if (state === "why") return (
    <div style={{ display: "flex", gap: "8px", marginTop: "12px", alignItems: "center" }}>
      <input
        autoFocus value={why} onChange={(e) => setWhy(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") { onSend("not-useful", why); setState("done"); } }}
        placeholder="What was off? (optional)"
        style={{ flex: 1, maxWidth: "320px", boxSizing: "border-box", fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", color: "var(--ink)", backgroundColor: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: "8px", padding: "7px 10px", outline: "none" }}
      />
      <button onClick={() => { onSend("not-useful", why); setState("done"); }} style={{ background: "none", border: "1px solid var(--border)", borderRadius: "8px", padding: "6px 11px", cursor: "pointer", fontFamily: "var(--font-geist-sans)", fontSize: "12px", fontWeight: 600, color: "var(--ink-muted)" }}>Send</button>
    </div>
  );

  return (
    <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "12px" }}>
      <span style={{ fontSize: "10px", color: "var(--ink-placeholder)" }}>Was this useful?</span>
      <button onClick={() => { onSend("helpful", ""); setState("done"); }} aria-label="Helpful" style={fbBtn}>
        <i className="ph ph-thumbs-up" style={{ fontSize: "14px" }} aria-hidden="true" />
      </button>
      <button onClick={() => setState("why")} aria-label="Not useful" style={fbBtn}>
        <i className="ph ph-thumbs-down" style={{ fontSize: "14px" }} aria-hidden="true" />
      </button>
    </div>
  );
}

const fbBtn: CSSProperties = { background: "none", border: "none", cursor: "pointer", color: "var(--ink-subtle)", padding: "2px", display: "flex" };

function DraftPanel({ message, onEdit, onRegenerate, regenerating }: { message: string; onEdit: (t: string) => void; onRegenerate: () => void; regenerating?: boolean }) {
  const [copied, setCopied] = useState(false);
  async function use() { try { await navigator.clipboard.writeText(message); } catch { /* blocked */ } setCopied(true); setTimeout(() => setCopied(false), 1600); }
  return (
    <div style={{ marginTop: "14px", border: "1.5px solid var(--blue-border)", borderRadius: "12px", background: "linear-gradient(180deg, var(--blue-muted), var(--surface-1) 80%)", padding: "13px 14px", display: "flex", flexDirection: "column", gap: "10px", maxWidth: "560px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "10.5px", fontWeight: 600, color: "var(--blue-hover)" }}>
        <i className="ph-fill ph-sparkle" style={{ fontSize: "11px" }} aria-hidden="true" /> Drafted reply
        <span style={{ marginLeft: "auto", fontFamily: "var(--font-geist-sans)", fontSize: "10px", fontWeight: 700, color: "var(--blue-hover)", border: "1px solid var(--blue-border)", borderRadius: "999px", padding: "2px 8px" }}>Needs approval</span>
      </div>
      <textarea value={message} onChange={(e) => onEdit(e.target.value)} rows={4} style={{ width: "100%", resize: "vertical", fontFamily: "var(--font-geist-sans)", fontSize: "13px", lineHeight: 1.55, color: "var(--ink)", backgroundColor: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: "10px", padding: "11px 13px", outline: "none", boxSizing: "border-box" }} />
      <div style={{ display: "flex", gap: "9px", alignItems: "center" }}>
        <button onClick={use} style={{ display: "inline-flex", alignItems: "center", gap: "6px", backgroundColor: "var(--blue)", color: "#fff", border: "none", borderRadius: "9px", padding: "9px 14px", fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, cursor: "pointer" }}>
          <i className={copied ? "ph-fill ph-check" : "ph-fill ph-paper-plane-tilt"} style={{ fontSize: "13px" }} aria-hidden="true" /> {copied ? "Copied" : "Use this message"}
        </button>
        <button onClick={onRegenerate} disabled={regenerating} style={{ backgroundColor: "var(--surface-1)", color: "var(--ink)", border: "1px solid var(--border)", borderRadius: "9px", padding: "9px 13px", fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, cursor: regenerating ? "default" : "pointer" }}>
          {regenerating ? "Drafting…" : "Regenerate"}
        </button>
      </div>
    </div>
  );
}

function Thinking() {
  return (
    <div style={{ display: "flex", gap: "13px", alignItems: "center" }}>
      <div style={{ width: "30px", height: "30px", borderRadius: "9px", backgroundColor: "var(--blue-muted)", border: "1px solid var(--blue-border)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        <i className="ph-fill ph-sparkle" style={{ fontSize: "14px", color: "var(--blue)" }} aria-hidden="true" />
      </div>
      <span style={{ fontSize: "13.5px", color: "var(--ink-muted)" }}>Thinking…</span>
    </div>
  );
}

function Empty({ onPick }: { onPick: (q: string) => void }) {
  return (
    <div style={{ maxWidth: "560px", margin: "8vh auto 0", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: "10px" }}>
      <div style={{ width: "44px", height: "44px", borderRadius: "12px", backgroundColor: "var(--blue-muted)", border: "1px solid var(--blue-border)", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <i className="ph-fill ph-sparkle" style={{ fontSize: "20px", color: "var(--blue)" }} aria-hidden="true" />
      </div>
      <h2 style={{ fontSize: "20px", fontWeight: 700, letterSpacing: "-0.02em", margin: "6px 0 2px" }}>Ask about any account or signal</h2>
      <p style={{ fontSize: "14px", color: "var(--ink-muted)", margin: "0 0 8px", lineHeight: 1.5 }}>Plain language. Grounded in your real signals, cited.</p>
      <div style={{ display: "flex", flexDirection: "column", gap: "8px", width: "100%", maxWidth: "380px" }}>
        {SUGGESTIONS.map((s) => (
          <button key={s} onClick={() => onPick(s)} className="ws-row" style={{ display: "flex", alignItems: "center", gap: "9px", padding: "11px 14px", borderRadius: "10px", border: "1px solid var(--border)", backgroundColor: "var(--surface-1)", cursor: "pointer", textAlign: "left", fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-muted)" }}>
            <i className="ph ph-arrow-up-right" style={{ fontSize: "13px", color: "var(--ink-subtle)", flexShrink: 0 }} aria-hidden="true" /> {s}
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── Atoms ───────────────────────────────────────────────────────────────────

function AccountDot({ name }: { name: string }) {
  const colors = ["#1C2B4A", "#7A3FA8", "#3F6B8A", "#B5742A", "#2E7D6B"];
  const c = colors[(name.charCodeAt(0) || 0) % colors.length];
  return <span style={{ width: "14px", height: "14px", borderRadius: "4px", backgroundColor: c, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: "8px", fontWeight: 700 }}>{(name[0] || "?").toUpperCase()}</span>;
}

function Muted({ children, tone }: { children: React.ReactNode; tone?: "danger" }) {
  return <span style={{ fontSize: "12.5px", color: tone === "danger" ? "var(--danger)" : "var(--ink-muted)" }}>{children}</span>;
}

const chipStyle: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "11px", fontWeight: 600,
  color: "var(--ink-muted)", backgroundColor: "var(--surface-1)", border: "1px solid var(--border)",
  borderRadius: "7px", padding: "4px 8px",
};

const actionLink: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: "6px", background: "transparent", border: "none",
  color: "var(--blue-hover)", fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, cursor: "pointer", padding: 0,
};
