"use client";

// Account-detail drill-down (spec §5) — an Attio-style panel that slides in over
// the cockpit when you click any account. The company is the unit: header + links,
// a chronological activity log (every evidence event from every source), the
// people who engaged, the triangulated evidence chips, and status actions +
// Copy as task. Reads the evidence already on the account — nothing invented.

import { useEffect, useState, type CSSProperties } from "react";
import type { Evidence, AccountStatus, AccountTier } from "@/lib/signal/types";

// The minimal account shape the panel needs — satisfied by StoredAccount and the
// trimmed HomeAccount alike.
export interface PanelAccount {
  id: string;
  name: string;
  url?: string;
  score: number;
  tier: AccountTier;
  status: AccountStatus;
  matchedKeywords: string[];
  evidence: Evidence[];
}

const SOURCE_LABEL: Record<string, string> = {
  "github-stars": "Repo star",
  "github-forks": "Repo fork",
  "hn-hiring": "HN hiring",
};

const STATUS_ACTIONS: { value: AccountStatus; label: string }[] = [
  { value: "pursued", label: "Pursued" },
  { value: "contacted", label: "Contacted" },
  { value: "won", label: "Won" },
  { value: "dismissed", label: "Dismissed" },
];

function fmtDate(at?: string): string {
  if (!at) return "";
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

// "@octocat (Mona)" → "octocat" — pull a person handle out of an evidence detail.
function personFrom(detail: string): string | null {
  const m = detail.match(/@([A-Za-z0-9_-]+)/);
  return m ? m[1] : null;
}

export function AccountDetail({
  account,
  accessToken,
  onClose,
  onStatusChange,
}: {
  account: PanelAccount;
  accessToken: string;
  onClose: () => void;
  onStatusChange?: (id: string, status: AccountStatus) => void;
}) {
  const [status, setStatusState] = useState<AccountStatus>(account.status);
  const [busy, setBusy] = useState<AccountStatus | null>(null);
  const [mounted, setMounted] = useState(false);
  const [copied, setCopied] = useState(false);
  const [draft, setDraft] = useState<{ loading?: boolean; message?: string; error?: string }>({});
  const [draftCopied, setDraftCopied] = useState(false);

  // Drive the slide-in transition on mount, and close on Escape.
  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true));
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("keydown", onKey); };
  }, [onClose]);

  // The parent remounts this panel per account (keyed by id), so local status
  // seeds from the prop once and there's no prop→state sync effect to maintain.

  async function setStatus(next: AccountStatus) {
    const applied = status === next ? "new" : next;
    setBusy(next);
    setStatusState(applied);
    try {
      await fetch("/api/signal/account", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ accountId: account.id, action: "status", status: applied }),
      });
      onStatusChange?.(account.id, applied);
    } catch { /* optimistic — a failed write just isn't remembered */ }
    setBusy(null);
  }

  // ── Derive the activity log, people, evidence chips from real evidence ──────
  const evidence = account.evidence ?? [];
  const activity = [...evidence].sort((a, b) => {
    const ta = a.at ? Date.parse(a.at) : 0;
    const tb = b.at ? Date.parse(b.at) : 0;
    return tb - ta;
  });

  const people = [...new Set(
    evidence.map((e) => personFrom(e.detail)).filter((p): p is string => !!p),
  )].slice(0, 12);

  const sources = new Map<string, number>();
  for (const e of evidence) sources.set(e.source, (sources.get(e.source) ?? 0) + 1);

  const kws = [...new Set(evidence.flatMap((e) => e.matchedKeywords ?? []).concat(account.matchedKeywords ?? []))].slice(0, 8);

  // Grounded Copy-as-task — built from the account's real evidence, never invented.
  const engCount = evidence.filter((e) => e.kind === "engagement").length;
  const hiring = evidence.some((e) => e.kind === "hiring");
  const why = [
    engCount > 0 ? `${engCount} engineer${engCount > 1 ? "s" : ""} engaged your repo` : "",
    hiring ? "hiring in your space" : "",
    kws.length ? `keywords: ${kws.slice(0, 3).join(", ")}` : "",
  ].filter(Boolean).join("; ");
  const task = `Reach out to ${account.name}${why ? `, ${why}` : ""}`;

  async function copyTask() {
    try { await navigator.clipboard.writeText(task); } catch { /* clipboard blocked */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  // Draft the message — same approved feature as on "Your read", grounded server-side.
  async function draftMessage() {
    setDraft({ loading: true });
    try {
      const res = await fetch("/api/companion/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ id: account.id, move: task }),
      });
      const data = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (data.error) setDraft({ error: data.error });
      else setDraft({ message: String(data.message ?? "") });
    } catch {
      setDraft({ error: "Couldn't draft the message. Try again." });
    }
  }
  async function useDraft() {
    if (!draft.message) return;
    try { await navigator.clipboard.writeText(draft.message); } catch { /* clipboard blocked */ }
    setDraftCopied(true);
    setTimeout(() => setDraftCopied(false), 1600);
  }

  let host = "";
  try { if (account.url) host = new URL(account.url).hostname.replace(/^www\./, ""); } catch { /* ignore */ }

  return (
    <div
      style={{ position: "fixed", inset: 0, zIndex: 60, display: "flex", justifyContent: "flex-end" }}
      role="dialog"
      aria-modal="true"
      aria-label={`${account.name} detail`}
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        style={{
          position: "absolute", inset: 0,
          backgroundColor: "rgba(15,23,42,0.28)",
          opacity: mounted ? 1 : 0, transition: "opacity 220ms ease-out",
        }}
      />

      {/* Panel */}
      <div
        style={{
          position: "relative", height: "100%", width: "min(460px, 92vw)",
          backgroundColor: "var(--surface-1)", borderLeft: "0.5px solid var(--border-strong)",
          boxShadow: "-8px 0 32px rgba(15,23,42,0.12)",
          display: "flex", flexDirection: "column",
          transform: mounted ? "translateX(0)" : "translateX(24px)",
          opacity: mounted ? 1 : 0,
          transition: "transform 260ms cubic-bezier(0.16,1,0.3,1), opacity 220ms ease-out",
        }}
      >
        {/* ── Header ─────────────────────────────────────────────────────── */}
        <div style={{ padding: "18px 22px 16px", borderBottom: "0.5px solid var(--border)" }}>
          <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "12px" }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <h2 style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "19px", fontWeight: 600, letterSpacing: "-0.02em", color: "var(--ink)" }}>
                  {account.name}
                </h2>
                <Chip tone={account.tier === "warm" ? "accent" : "default"}>{account.tier === "warm" ? "warm" : "new"}</Chip>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "6px", flexWrap: "wrap" }}>
                <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "12px", color: "var(--ink-subtle)", fontVariantNumeric: "tabular-nums" }}>
                  score {Math.round(account.score)}
                </span>
                {account.url && (
                  <a href={account.url} target="_blank" rel="noopener noreferrer"
                    style={{ fontFamily: "var(--font-geist-mono)", fontSize: "12px", color: "var(--blue)", textDecoration: "none" }}>
                    {host || "website"} ↗
                  </a>
                )}
                {status !== "new" && <Chip tone="muted">{status}</Chip>}
              </div>
            </div>
            <button onClick={onClose} aria-label="Close" className="ws-row" style={closeBtn}><i className="ph ph-x" style={{ fontSize: "15px" }} aria-hidden="true" /></button>
          </div>
        </div>

        {/* ── Body (scrolls) ─────────────────────────────────────────────── */}
        <div style={{ flex: 1, overflowY: "auto", padding: "18px 22px", display: "flex", flexDirection: "column", gap: "22px" }}>

          {/* Evidence chips */}
          {(sources.size > 0 || kws.length > 0) && (
            <Section label="Evidence">
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                {[...sources.entries()].map(([src, n]) => (
                  <Chip key={src} tone="source">{SOURCE_LABEL[src] ?? src}{n > 1 ? ` · ${n}` : ""}</Chip>
                ))}
                {kws.map((k) => <Chip key={k}>{k}</Chip>)}
              </div>
            </Section>
          )}

          {/* People */}
          {people.length > 0 && (
            <Section label={`People (${people.length})`}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                {people.map((p) => (
                  <span key={p} style={{ display: "inline-flex", alignItems: "center", gap: "6px", height: "26px", padding: "0 10px", borderRadius: "999px", backgroundColor: "var(--surface-2)", border: "0.5px solid var(--border)", fontFamily: "var(--font-geist-mono)", fontSize: "12px", color: "var(--ink-muted)" }}>
                    <span style={{ width: "5px", height: "5px", borderRadius: "50%", backgroundColor: "var(--blue)" }} />
                    @{p}
                  </span>
                ))}
              </div>
            </Section>
          )}

          {/* Activity log */}
          <Section label="Activity">
            {activity.length === 0 ? (
              <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-subtle)" }}>
                No source events recorded yet.
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column" }}>
                {activity.map((e, i) => (
                  <ActivityRow key={`${e.source}-${e.postingId}-${i}`} ev={e} last={i === activity.length - 1} />
                ))}
              </div>
            )}
          </Section>
        </div>

        {/* ── Actions (sticky footer) ────────────────────────────────────── */}
        <div style={{ padding: "14px 22px", borderTop: "0.5px solid var(--border)", backgroundColor: "var(--surface-1)", display: "flex", flexDirection: "column", gap: "10px" }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
            {STATUS_ACTIONS.map((s) => {
              const active = status === s.value;
              return (
                <button
                  key={s.value}
                  onClick={() => setStatus(s.value)}
                  disabled={busy !== null}
                  className="ws-row"
                  style={{
                    height: "32px", padding: "0 12px", borderRadius: "8px",
                    border: active ? "1px solid var(--blue)" : "0.5px solid var(--border-strong)",
                    backgroundColor: active ? "var(--blue-muted)" : "transparent",
                    color: active ? "var(--blue)" : "var(--ink-muted)",
                    fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500,
                    cursor: busy !== null ? "default" : "pointer",
                  }}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
          {/* The move — draft outreach grounded in this account's real signals */}
          <div style={{ border: "1.5px solid var(--blue-border)", borderRadius: "12px", background: "linear-gradient(180deg, var(--blue-muted), var(--surface-1) 78%)", padding: "13px 14px", display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "10.5px", fontWeight: 700, color: "var(--blue-hover)" }}>
              <i className="ph-fill ph-arrow-bend-down-right" style={{ fontSize: "12px" }} aria-hidden="true" /> The move
            </div>
            {!draft.message ? (
              <>
                <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                  <button onClick={draftMessage} disabled={draft.loading} className="ds-press" style={{
                    display: "inline-flex", alignItems: "center", gap: "7px",
                    backgroundColor: "var(--blue)", color: "#fff", border: "none", borderRadius: "9px",
                    padding: "9px 15px", fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600,
                    cursor: draft.loading ? "default" : "pointer", boxShadow: "var(--accent-shadow)",
                  }}>
                    <i className="ph-fill ph-pen-nib" style={{ fontSize: "13px" }} aria-hidden="true" />
                    {draft.loading ? "Drafting…" : "Draft the message"}
                  </button>
                  <button onClick={copyTask} style={{
                    backgroundColor: "transparent", color: "var(--ink-muted)", border: "1px solid var(--border)", borderRadius: "9px",
                    padding: "9px 13px", fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, cursor: "pointer",
                  }}>
                    {copied ? "Copied" : "Copy as task"}
                  </button>
                </div>
                {draft.error && <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", color: "var(--danger)" }}>{draft.error}</span>}
              </>
            ) : (
              <>
                <textarea
                  value={draft.message}
                  onChange={(e) => setDraft({ message: e.target.value })}
                  rows={4}
                  style={{ width: "100%", resize: "vertical", fontFamily: "var(--font-geist-sans)", fontSize: "13px", lineHeight: 1.55, color: "var(--ink)", backgroundColor: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: "10px", padding: "10px 12px", outline: "none", boxSizing: "border-box" }}
                />
                <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                  <button onClick={useDraft} className="ds-press" style={{
                    display: "inline-flex", alignItems: "center", gap: "6px",
                    backgroundColor: "var(--blue)", color: "#fff", border: "none", borderRadius: "9px",
                    padding: "9px 14px", fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, cursor: "pointer",
                  }}>
                    <i className={draftCopied ? "ph-fill ph-check" : "ph-fill ph-paper-plane-tilt"} style={{ fontSize: "13px" }} aria-hidden="true" />
                    {draftCopied ? "Copied" : "Use this message"}
                  </button>
                  <button onClick={draftMessage} disabled={draft.loading} style={{
                    backgroundColor: "var(--surface-1)", color: "var(--ink)", border: "1px solid var(--border)", borderRadius: "9px",
                    padding: "9px 13px", fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, cursor: draft.loading ? "default" : "pointer",
                  }}>
                    {draft.loading ? "Drafting…" : "Regenerate"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Pieces ──────────────────────────────────────────────────────────────────

function ActivityRow({ ev, last }: { ev: Evidence; last: boolean }) {
  const person = personFrom(ev.detail);
  const date = fmtDate(ev.at);
  return (
    <div style={{ display: "flex", gap: "12px" }}>
      {/* Timeline rail */}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", flexShrink: 0 }}>
        <span style={{ width: "8px", height: "8px", borderRadius: "50%", marginTop: "5px", backgroundColor: ev.kind === "engagement" ? "var(--blue)" : "var(--ink-placeholder)" }} />
        {!last && <span style={{ flex: 1, width: "1px", backgroundColor: "var(--border)", marginTop: "3px" }} />}
      </div>
      {/* Event */}
      <div style={{ paddingBottom: last ? 0 : "16px", minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: "7px", flexWrap: "wrap" }}>
          <Chip tone="source">{SOURCE_LABEL[ev.source] ?? ev.source}</Chip>
          {date && <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-placeholder)" }}>{date}</span>}
        </div>
        <p style={{ margin: "6px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "13px", lineHeight: 1.45, color: "var(--ink)" }}>
          {person && <span style={{ fontWeight: 500 }}>@{person} </span>}
          <span style={{ color: "var(--ink-muted)" }}>{ev.label}{ev.detail && !person ? `, ${ev.detail}` : ""}</span>
        </p>
        {ev.url && (
          <a href={ev.url} target="_blank" rel="noopener noreferrer"
            style={{ display: "inline-block", marginTop: "4px", fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--blue)", textDecoration: "none" }}>
            evidence ↗
          </a>
        )}
      </div>
    </div>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <span style={{ fontSize: "10px", color: "var(--ink-subtle)" }}>
        {label}
      </span>
      {children}
    </div>
  );
}

function Chip({ children, tone = "default" }: { children: React.ReactNode; tone?: "default" | "source" | "accent" | "muted" }) {
  const styles: Record<string, CSSProperties> = {
    default: { backgroundColor: "var(--surface-2)", border: "0.5px solid var(--border)", color: "var(--ink-subtle)" },
    source: { backgroundColor: "transparent", border: "0.5px solid var(--border-strong)", color: "var(--ink-muted)" },
    accent: { backgroundColor: "var(--blue-muted)", border: "0.5px solid var(--blue-border)", color: "var(--blue)" },
    muted: { backgroundColor: "var(--surface-3)", border: "0.5px solid var(--border)", color: "var(--ink-muted)" },
  };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", height: "20px", padding: "0 7px", borderRadius: "6px", fontFamily: "var(--font-geist-mono)", fontSize: "11px", ...styles[tone] }}>
      {children}
    </span>
  );
}

const closeBtn: CSSProperties = {
  width: "30px", height: "30px", flexShrink: 0, borderRadius: "8px",
  border: "0.5px solid var(--border)", backgroundColor: "transparent",
  color: "var(--ink-subtle)", fontFamily: "var(--font-geist-mono)", fontSize: "18px",
  cursor: "pointer", lineHeight: 1, display: "flex", alignItems: "center", justifyContent: "center",
};
