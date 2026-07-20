"use client";

// Signal Scorer workspace. Define an ICP, run a scan against a public signal
// source (HN "Who is hiring"), and work the scored accounts. The differentiator
// is memory: a repeat scan hides what you've actioned and leads with what
// changed. Light / Attio register, matching the rest of the product.

import { useState, useEffect, type CSSProperties } from "react";
import type { ScanResult, AccountStatus, StoredAccount, OutreachChannel } from "@/lib/signal/types";
import type { ReadResult, ReadEnrichment } from "@/lib/read/types";
import { EnrichmentPrompt } from "./EnrichmentPrompt";

type Account = StoredAccount & { isNew?: boolean; benchmarkTop?: number | null };

const DEFAULT_KEYWORDS = ["react", "typescript", "python", "postgres", "kubernetes", "rust", "golang"];
const DEFAULT_DESC = "Series A–B devtools and data-infra companies building developer-facing products.";

// Derive ICP signal keywords from the baseline read — the category line, the
// language, and any competitors the user named. Beats the generic defaults
// (no "react" for a CDC tool). The user can still edit every chip.
const KW_STOP = new Set([
  "a", "an", "the", "for", "to", "of", "and", "or", "in", "on", "at", "with", "into", "from", "your", "via",
  "open", "source", "open-source", "tool", "tools", "tooling", "platform", "framework", "library", "libraries",
  "developer", "developers", "dev", "devs", "engine", "based", "modern", "fast", "simple", "easy",
]);

function deriveBaselineKeywords(r: ReadResult, enrichment?: ReadEnrichment): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (k: string) => {
    const v = k.trim().toLowerCase();
    if (v.length > 1 && !KW_STOP.has(v) && !seen.has(v)) { seen.add(v); out.push(v); }
  };

  const cat = r.repo.category ?? "";
  // Compact category terms keep their hyphenated form ("change-data-capture");
  // longer one-liners contribute their significant tokens instead.
  const slug = cat.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (slug && slug.includes("-") && slug.length <= 28) add(slug);
  for (const tok of cat.toLowerCase().split(/[^a-z0-9+#.]+/)) add(tok);

  if (r.repo.language) add(r.repo.language);
  for (const c of enrichment?.competitors ?? []) add(c);
  return out.slice(0, 8);
}

const STATUS_OPTS: { value: AccountStatus; label: string }[] = [
  { value: "pursued", label: "Pursued" },
  { value: "contacted", label: "Contacted" },
  { value: "dismissed", label: "Dismissed" },
  { value: "won", label: "Won" },
];

const CHANNELS: OutreachChannel[] = ["email", "linkedin", "twitter", "github", "other"];

// Where an account came from — shown as a provenance tag on each card.
const SOURCE_TAG: Record<string, string> = {
  "github-stars": "via repo stars",
  "github-forks": "via repo forks",
  "hn-hiring": "via HN hiring",
};

export function SignalWorkspace({ accessToken }: { accessToken: string }) {
  const [desc, setDesc] = useState(DEFAULT_DESC);
  const [keywords, setKeywords] = useState<string[]>(DEFAULT_KEYWORDS);
  const [kwDraft, setKwDraft] = useState("");
  const [repo, setRepo] = useState("");

  const [phase, setPhase] = useState<"setup" | "scanning" | "results">("setup");
  const [result, setResult] = useState<ScanResult | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [editingIcp, setEditingIcp] = useState(false);

  const authHeaders = (): Record<string, string> => ({
    "Content-Type": "application/json",
    Authorization: `Bearer ${accessToken}`,
  });

  // Pre-fill the form on login so setup is never re-asked (spec §4):
  // a saved ICP wins; otherwise the baseline read fills repo + keywords +
  // targeting — "DevSignal remembers you" means never re-asking for the repo.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let hasIcp = false;
      try {
        const res = await fetch("/api/signal/icp", { headers: authHeaders() });
        if (res.ok) {
          const data = await res.json();
          const icp = data.icp;
          if (cancelled) return;
          if (icp) {
            hasIcp = true;
            if (Array.isArray(icp.keywords) && icp.keywords.length) setKeywords(icp.keywords);
            if (typeof icp.description === "string" && icp.description) setDesc(icp.description);
            if (typeof icp.repo === "string") setRepo(icp.repo);
          }
        }
      } catch { /* keep defaults */ }
      if (cancelled || hasIcp) return;

      // No saved ICP — derive everything we can from the baseline read.
      try {
        const bres = await fetch("/api/signal/baseline", { headers: authHeaders() });
        if (!bres.ok) return;
        const bd = await bres.json() as { baseline?: { readResult?: ReadResult; enrichment?: ReadEnrichment } };
        if (cancelled || !bd.baseline?.readResult) return;
        const r = bd.baseline.readResult;
        setRepo(r.repo.fullName);
        const derived = deriveBaselineKeywords(r, bd.baseline.enrichment);
        if (derived.length) setKeywords(derived);
        const icpText = bd.baseline.enrichment?.icp?.trim();
        if (icpText) setDesc(icpText);
      } catch { /* keep defaults */ }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  async function runScan() {
    if (keywords.length === 0) { setError("Add at least one ICP keyword."); return; }
    setError(null);
    setPhase("scanning");
    setEditingIcp(false);
    try {
      const res = await fetch("/api/signal/scan", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ icp: { description: desc, keywords, repo: repo.trim() } }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Scan failed.");
      const r = data as ScanResult;
      setResult(r);
      setAccounts(r.accounts);
      setPhase("results");
      if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Scan failed.");
      setPhase(result ? "results" : "setup");
    }
  }

  async function mutate(accountId: string, patch: Partial<Account>, body: Record<string, unknown>) {
    setAccounts((prev) => prev.map((a) => (a.id === accountId ? { ...a, ...patch } : a)));
    try {
      await fetch("/api/signal/account", {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ accountId, ...body }),
      });
    } catch { /* optimistic — a failed write just isn't remembered */ }
  }

  function setStatus(a: Account, status: AccountStatus) {
    const next = a.status === status ? "new" : status;
    mutate(a.id, { status: next }, { action: "status", status: next });
  }

  // ── Setup view ────────────────────────────────────────────────────────────
  if (phase === "setup" || (phase === "results" && editingIcp)) {
    return (
      <div style={{ maxWidth: "680px", margin: "0 auto", width: "100%" }}>
        <IcpForm
          desc={desc} setDesc={setDesc}
          keywords={keywords} setKeywords={setKeywords}
          kwDraft={kwDraft} setKwDraft={setKwDraft}
          repo={repo} setRepo={setRepo}
          onRun={runScan}
          scanning={false}
          error={error}
          editing={editingIcp}
          onCancel={editingIcp ? () => setEditingIcp(false) : undefined}
        />
      </div>
    );
  }

  // ── Scanning ──────────────────────────────────────────────────────────────
  if (phase === "scanning" && !result) {
    return (
      <div style={{ maxWidth: "720px", margin: "0 auto", width: "100%" }}>
        <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "28px 24px", display: "flex", alignItems: "center", gap: "12px" }}>
          <Pulse />
          <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-muted)" }}>
            Reading the latest public hiring signals and matching your ICP…
          </span>
        </div>
      </div>
    );
  }

  // ── Results view ──────────────────────────────────────────────────────────
  const r = result!;
  const sorted = [...accounts].sort((a, b) => {
    const ai = a.status === "dismissed" ? 1 : 0;
    const bi = b.status === "dismissed" ? 1 : 0;
    if (ai !== bi) return ai - bi;
    return b.score - a.score;
  });
  // Tiers (spec §5): warm (engaging with you) on top, new (outbound) below.
  const warm = sorted.filter((a) => a.tier === "warm");
  const cold = sorted.filter((a) => a.tier !== "warm");

  return (
    <div style={{ maxWidth: "820px", margin: "0 auto", width: "100%", display: "flex", flexDirection: "column", gap: "18px" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "16px", flexWrap: "wrap" }}>
        <div>
          <p style={{ margin: 0, fontSize: "11px", color: "var(--ink-subtle)" }}>
            {r.sourceLabel} · pass {r.pass}
          </p>
          <h2 style={{ margin: "6px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "20px", fontWeight: 600, letterSpacing: "-0.02em", color: "var(--ink)" }}>
            {sorted.length} account{sorted.length === 1 ? "" : "s"} matched your ICP
          </h2>
          <p style={{ margin: "6px 0 0", fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)" }}>
            {r.benchmark.enough
              ? `Ranked against ${r.benchmark.n} accounts you've scanned`
              : `Benchmark forming — ${r.benchmark.n} scored so far`}
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <SecondaryButton onClick={() => setEditingIcp(true)}>Edit ICP</SecondaryButton>
          <PrimaryButton onClick={runScan} disabled={phase === "scanning"}>
            {phase === "scanning" ? "Scanning…" : "Run signal again →"}
          </PrimaryButton>
        </div>
      </div>

      {/* Memory banner — the differentiator */}
      {r.remembering && (r.digest || r.hiddenNote || r.adaptiveNote || r.driftNote || r.benchmarkNote) && (
        <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "18px 20px", display: "flex", flexDirection: "column", gap: "12px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <MemoryGlyph />
            <span style={{ fontSize: "10px", color: "var(--ink-subtle)" }}>
              Since last time
            </span>
          </div>
          {r.digest && (
            <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "16px", fontWeight: 400, lineHeight: 1.45, letterSpacing: "-0.01em", color: "var(--ink)" }}>
              {r.digest}
            </p>
          )}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            {r.benchmarkNote && <MemoryChip>{r.benchmarkNote}</MemoryChip>}
            {r.hiddenNote && <MemoryChip>{r.hiddenNote}</MemoryChip>}
            {r.adaptiveNote && <MemoryChip>{r.adaptiveNote}</MemoryChip>}
            {r.driftNote && <MemoryChip>{r.driftNote}</MemoryChip>}
          </div>
        </div>
      )}

      {error && (
        <div style={{ padding: "10px 14px", borderRadius: "8px", backgroundColor: "var(--danger-muted)", border: "1px solid rgba(220,38,38,0.18)", fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--danger)" }}>
          {error}
        </div>
      )}

      {/* Account list — warm tier (engaging) first, then new (outbound) */}
      <div style={{ display: "flex", flexDirection: "column", gap: "22px" }}>
        {[
          { key: "warm", title: "Warm", caption: "Engaging with your repo", rows: warm },
          { key: "new", title: "New", caption: "Outbound — hiring in your space", rows: cold },
        ].filter((t) => t.rows.length > 0).map((t) => (
          <div key={t.key} style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: "8px", padding: "0 2px" }}>
              <span style={{ fontSize: "11px", color: "var(--ink-subtle)" }}>{t.title}</span>
              <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "12px", color: "var(--ink-subtle)" }}>· {t.caption}</span>
              <span style={{ marginLeft: "auto", fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)", fontVariantNumeric: "tabular-nums" }}>{t.rows.length}</span>
            </div>
            {t.rows.map((a) => (
              <AccountRow key={a.id} account={a} onStatus={setStatus} onOutreach={(channel, outcome) =>
                mutate(a.id, { status: a.status === "new" || a.status === "pursued" ? "contacted" : a.status }, { action: "outreach", channel, outcome })
              } />
            ))}
          </div>
        ))}
        {sorted.length === 0 && (
          <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "28px 24px", textAlign: "center", fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-muted)" }}>
            Every matched account is already in your pipeline. Widen the ICP, or check back when the next hiring thread posts.
          </div>
        )}
      </div>

      {/* Enrichment prompt — shown after results, always skippable */}
      <EnrichmentPrompt accessToken={accessToken} />
    </div>
  );
}

// ─── ICP form ──────────────────────────────────────────────────────────────

function IcpForm({
  desc, setDesc, keywords, setKeywords, kwDraft, setKwDraft, repo, setRepo, onRun, scanning, error, editing, onCancel,
}: {
  desc: string; setDesc: (v: string) => void;
  keywords: string[]; setKeywords: (v: string[]) => void;
  kwDraft: string; setKwDraft: (v: string) => void;
  repo: string; setRepo: (v: string) => void;
  onRun: () => void; scanning: boolean; error: string | null; editing: boolean; onCancel?: () => void;
}) {
  function addKw() {
    const v = kwDraft.trim().toLowerCase();
    if (v && !keywords.map((k) => k.toLowerCase()).includes(v)) setKeywords([...keywords, v]);
    setKwDraft("");
  }
  return (
    <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "24px", display: "flex", flexDirection: "column", gap: "20px" }}>
      <div>
        <p style={{ margin: 0, fontSize: "11px", color: "var(--ink-subtle)" }}>
          {editing ? "Refine your ICP" : "Define your ICP"}
        </p>
        <p style={{ margin: "8px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "14px", lineHeight: 1.5, color: "var(--ink-muted)" }}>
          Add your repo to surface the companies whose engineers star or fork it — your highest-intent prospects. The latest Hacker News &ldquo;Who is hiring&rdquo; thread fills in outbound leads. It remembers every account, so the next scan is sharper.
        </p>
      </div>

      <Field label="Your GitHub repo">
        <input
          value={repo} onChange={(e) => setRepo(e.target.value)}
          placeholder="owner/name — e.g. vercel/next.js"
          style={{ ...inputStyle, fontFamily: "var(--font-geist-mono)", fontSize: "13px" }}
        />
        <p style={{ margin: "6px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "12px", color: "var(--ink-subtle)" }}>
          Optional. Without it the scan runs on HN hiring only.
        </p>
      </Field>

      <Field label="Who are you targeting?">
        <textarea
          value={desc} onChange={(e) => setDesc(e.target.value)} rows={2}
          placeholder="e.g. Series A devtools companies adopting modern data infra"
          style={{ ...inputStyle, resize: "none", lineHeight: 1.5, padding: "10px 12px" }}
        />
      </Field>

      <Field label="Signal keywords">
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginBottom: "8px" }}>
          {keywords.map((k) => (
            <span key={k} style={chipStyle}>
              {k}
              <button onClick={() => setKeywords(keywords.filter((x) => x !== k))} style={chipX} aria-label={`Remove ${k}`}>×</button>
            </span>
          ))}
          {keywords.length === 0 && <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-subtle)" }}>Add a keyword to begin</span>}
        </div>
        <input
          value={kwDraft} onChange={(e) => setKwDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addKw(); } }}
          onBlur={addKw}
          placeholder="Type a keyword, press Enter"
          style={inputStyle}
        />
      </Field>

      {error && <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--danger)" }}>{error}</p>}

      <div style={{ display: "flex", gap: "10px" }}>
        <PrimaryButton onClick={onRun} disabled={scanning} grow>
          {scanning ? "Scanning…" : "Run signal →"}
        </PrimaryButton>
        {onCancel && <SecondaryButton onClick={onCancel}>Cancel</SecondaryButton>}
      </div>
    </div>
  );
}

// ─── Account row ───────────────────────────────────────────────────────────

function AccountRow({
  account, onStatus, onOutreach,
}: {
  account: Account;
  onStatus: (a: Account, s: AccountStatus) => void;
  onOutreach: (channel: OutreachChannel, outcome?: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<OutreachChannel>("email");
  const [outcome, setOutcome] = useState("");
  const dismissed = account.status === "dismissed";
  const won = account.status === "won";
  // "Working" = an account you're actively on (pursued or contacted/outreach-logged)
  // that's still surfacing in the scan — makes per-account memory visible on the card.
  const working = account.status === "pursued" || account.status === "contacted";
  const isEngagement = account.source.startsWith("github") || account.families.includes("engagement");

  // Evidence trail (spec §2): group by source, count volume, flag triangulation.
  const evidence = account.evidence ?? [];
  const triangulated = evidence.some((e) => e.kind === "engagement") && evidence.some((e) => e.kind === "hiring");
  const evGroups = (() => {
    const m = new Map<string, { label: string; count: number; details: string[] }>();
    const src: { source: string; detail: string }[] = evidence.length ? evidence : [{ source: account.source, detail: "" }];
    for (const e of src) {
      const g = m.get(e.source) ?? { label: SOURCE_TAG[e.source] ?? "via HN hiring", count: 0, details: [] };
      g.count += 1;
      if (e.detail) g.details.push(e.detail);
      m.set(e.source, g);
    }
    return [...m.values()];
  })();

  return (
    <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "16px 18px", opacity: dismissed ? 0.55 : 1, transition: "opacity 150ms ease-out" }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: "16px" }}>
        {/* Score + benchmark band */}
        <div style={{ flexShrink: 0, width: "52px", textAlign: "center" }}>
          <div style={{ fontFamily: "var(--font-geist-mono)", fontSize: "20px", fontWeight: 500, lineHeight: 1, letterSpacing: "-0.03em", color: "var(--ink)", fontVariantNumeric: "tabular-nums" }}>
            {account.score}
          </div>
          {account.benchmarkTop != null ? (
            <div
              title={`Scores higher than ${100 - account.benchmarkTop}% of accounts you've scanned`}
              style={{ fontFamily: "var(--font-geist-mono)", fontSize: "10px", color: "var(--ink-subtle)", marginTop: "3px", whiteSpace: "nowrap" }}
            >
              top {account.benchmarkTop}%
            </div>
          ) : (
            <div style={{ fontFamily: "var(--font-geist-mono)", fontSize: "9px", color: "var(--ink-subtle)", marginTop: "3px" }}>score</div>
          )}
        </div>

        {/* Body */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "15px", fontWeight: 500, color: "var(--ink)" }}>
              {account.url ? <a href={account.url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--ink)", textDecoration: "none" }}>{account.name}</a> : account.name}
            </span>
            {won ? <Tag tone="won">won</Tag>
              : working ? <Tag tone="working">Working · {isEngagement ? "engaging" : "hiring"}</Tag>
              : account.isNew ? <Tag tone="new">new</Tag>
              : null}
          </div>
          {account.role && (
            <p style={{ margin: "3px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "440px" }}>
              {account.role}
            </p>
          )}
          <div style={{ display: "flex", flexWrap: "wrap", gap: "5px", marginTop: "9px" }}>
            {triangulated && <Tag tone="triangulated">engaging + hiring</Tag>}
            {evGroups.map((g) => (
              <Tag key={g.label} tone="source" title={g.details.join(" · ") || undefined}>
                {g.label}{g.count > 1 ? ` · ${g.count}` : ""}
              </Tag>
            ))}
            {account.signals.includes("remote") && <Tag>remote</Tag>}
            {account.signals.includes("senior-role") && <Tag>senior</Tag>}
            {account.matchedKeywords.slice(0, 4).map((k) => <Tag key={k}>{k}</Tag>)}
          </div>
        </div>

        {/* Status control + outreach — the two controls to click on camera */}
        <div style={{ flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "8px" }}>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "4px" }}>
            <span style={controlCaption}>Set status</span>
            <div style={{ display: "flex", gap: "5px" }}>
              {STATUS_OPTS.map((s) => {
                const active = account.status === s.value;
                return (
                  <button
                    key={s.value}
                    onClick={() => onStatus(account, s.value)}
                    className="ws-row"
                    title={`Mark ${account.name} as ${s.label.toLowerCase()}`}
                    style={{
                      height: "30px", padding: "0 11px", borderRadius: "8px",
                      border: `1px solid ${active ? "var(--ink)" : "var(--border-strong)"}`,
                      backgroundColor: active ? "var(--ink)" : "transparent",
                      color: active ? "var(--surface-1)" : "var(--ink-muted)",
                      fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer",
                      transition: "color 150ms ease-out, border-color 150ms ease-out, background-color 150ms ease-out",
                    }}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>
          <button
            onClick={() => setOpen((v) => !v)}
            className="ws-row"
            title={`Log an outreach against ${account.name}`}
            style={{
              display: "inline-flex", alignItems: "center", gap: "6px",
              height: "30px", padding: "0 12px", borderRadius: "8px",
              border: `1px solid ${open ? "var(--ink)" : "var(--border-strong)"}`,
              backgroundColor: "transparent", color: open ? "var(--ink)" : "var(--ink-muted)",
              fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", fontWeight: 500, cursor: "pointer",
              transition: "color 150ms ease-out, border-color 150ms ease-out",
            }}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path d="M2.5 8.8 8 3.3l1.2 1.2-5.5 5.5-1.5.3.3-1.5Z" stroke="currentColor" strokeWidth="1.1" strokeLinejoin="round" />
            </svg>
            {open ? "Close" : "Log outreach"}
          </button>
        </div>
      </div>

      {/* Outreach form */}
      {open && (
        <div style={{ marginTop: "14px", paddingTop: "14px", borderTop: "0.5px solid var(--border)", display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <select value={channel} onChange={(e) => setChannel(e.target.value as OutreachChannel)} style={{ ...inputStyle, width: "auto", height: "34px", padding: "0 10px", cursor: "pointer" }}>
            {CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <input value={outcome} onChange={(e) => setOutcome(e.target.value)} placeholder="Outcome (optional) — e.g. replied, booked call" style={{ ...inputStyle, flex: 1, minWidth: "200px", height: "34px" }} />
          <PrimaryButton onClick={() => { onOutreach(channel, outcome || undefined); setOpen(false); setOutcome(""); }}>Log</PrimaryButton>
        </div>
      )}
    </div>
  );
}

// ─── Small UI atoms ────────────────────────────────────────────────────────

const inputStyle: CSSProperties = {
  width: "100%", height: "40px", padding: "0 12px", borderRadius: "8px",
  border: "0.5px solid var(--border-strong)", backgroundColor: "var(--surface-1)",
  color: "var(--ink)", fontFamily: "var(--font-geist-sans)", fontSize: "14px", outline: "none", boxSizing: "border-box",
};
const chipStyle: CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: "5px", height: "26px", padding: "0 6px 0 10px",
  borderRadius: "7px", backgroundColor: "var(--surface-2)", border: "0.5px solid var(--border)",
  fontFamily: "var(--font-geist-mono)", fontSize: "12px", color: "var(--ink-muted)",
};
const chipX: CSSProperties = { background: "none", border: "none", cursor: "pointer", color: "var(--ink-subtle)", fontSize: "15px", lineHeight: 1, padding: "0 2px" };
const controlCaption: CSSProperties = { fontSize: "9px", color: "var(--ink-subtle)" };

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label style={{ display: "block", marginBottom: "8px", fontFamily: "var(--font-geist-sans)", fontSize: "12px", fontWeight: 500, color: "var(--ink-subtle)" }}>{label}</label>
      {children}
    </div>
  );
}

function Tag({ children, tone = "default", title }: { children: React.ReactNode; tone?: "default" | "new" | "won" | "working" | "source" | "triangulated"; title?: string }) {
  const styles: Record<string, CSSProperties> = {
    default: { backgroundColor: "var(--surface-2)", border: "0.5px solid var(--border)", color: "var(--ink-subtle)" },
    source: { backgroundColor: "transparent", border: "0.5px solid var(--border-strong)", color: "var(--ink-muted)" },
    new: { backgroundColor: "var(--blue-muted)", border: "0.5px solid var(--blue-border)", color: "var(--blue)" },
    working: { backgroundColor: "var(--blue-muted)", border: "0.5px solid var(--blue-border)", color: "var(--blue)" },
    triangulated: { backgroundColor: "var(--blue-muted)", border: "0.5px solid var(--blue-border)", color: "var(--blue)" },
    won: { backgroundColor: "var(--success-muted)", border: "0.5px solid rgba(22,163,74,0.3)", color: "var(--success)" },
  };
  return (
    <span title={title} style={{ display: "inline-flex", alignItems: "center", height: "20px", padding: "0 7px", borderRadius: "6px", fontFamily: "var(--font-geist-mono)", fontSize: "11px", ...styles[tone] }}>
      {children}
    </span>
  );
}

function MemoryChip({ children }: { children: React.ReactNode }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", height: "26px", padding: "0 11px", borderRadius: "7px", backgroundColor: "var(--surface-2)", border: "0.5px solid var(--border)", fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-muted)" }}>
      {children}
    </span>
  );
}

function PrimaryButton({ children, onClick, disabled, grow }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; grow?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled} style={{
      flex: grow ? 1 : undefined, height: "40px", padding: "0 18px", borderRadius: "8px", border: "none",
      backgroundColor: disabled ? "var(--surface-4)" : "var(--blue)", color: disabled ? "var(--ink-subtle)" : "#fff",
      fontFamily: "var(--font-geist-sans)", fontSize: "14px", fontWeight: 500, cursor: disabled ? "not-allowed" : "pointer",
      transition: "background-color 150ms ease-out", whiteSpace: "nowrap",
    }}>
      {children}
    </button>
  );
}

function SecondaryButton({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className="ws-row" style={{
      height: "40px", padding: "0 14px", borderRadius: "8px", border: "0.5px solid var(--border-strong)",
      backgroundColor: "transparent", color: "var(--ink-muted)", fontFamily: "var(--font-geist-sans)", fontSize: "14px", fontWeight: 500,
      cursor: "pointer", transition: "color 150ms ease-out, border-color 150ms ease-out", whiteSpace: "nowrap",
    }}>
      {children}
    </button>
  );
}

function Pulse() {
  return (
    <span style={{ position: "relative", width: "22px", height: "22px", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <span style={{ position: "absolute", width: "9px", height: "9px", borderRadius: "50%", backgroundColor: "var(--blue)", animation: "ds-ping 1.5s ease-out infinite" }} />
      <span style={{ position: "relative", width: "8px", height: "8px", borderRadius: "50%", backgroundColor: "var(--blue)" }} />
    </span>
  );
}

function MemoryGlyph() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 1.5c-1.7 0-3 1-3 2.4 0 .3 0 .5.1.8C4 5.3 3.2 6.3 3.2 7.5c0 .9.4 1.6 1.1 2.1-.1.3-.2.6-.2 1 0 1.5 1.3 2.6 3 2.6m.9-11.8c1.7 0 3 1 3 2.4 0 .3 0 .5-.1.8.9.6 1.7 1.6 1.7 2.8 0 .9-.4 1.6-1.1 2.1.1.3.2.6.2 1 0 1.5-1.3 2.6-3 2.6M8 1.6v12.2" stroke="var(--ink-muted)" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
