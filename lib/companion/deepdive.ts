// Account deep-dive — deterministic, honest derivations from real evidence.
// NO LLM here (zero fabrication risk). Everything below is computed from the
// account's stored evidence: who engaged, what they did (fork vs star), when,
// and the keyword fit. Fork is dependency-level interest; a star is interest
// only. When there is nothing real to anchor on, the move is "investigate /
// hold", never a forced draft. No em-dashes in any returned copy.

import type { Evidence } from "@/lib/signal/types";

// Minimal shape the helpers need — satisfied by StoredAccount and the GET payload.
export interface DeepAccount {
  name: string;
  matchedKeywords: string[];
  evidence: Evidence[];
}

export interface Person {
  handle: string;   // "octocat" (may be empty if only a name was given)
  name: string;     // display name: the "(Name)" part, else the handle
  label: "forked" | "starred";
  at?: string;      // ISO time, when known
}

// "@octocat (Mona)" -> { handle: "octocat", name: "Mona" }. A role line with no
// "@handle" returns null (it is not a person we can name).
export function parsePerson(detail: string): { handle: string; name: string } | null {
  if (!detail) return null;
  const handle = detail.match(/@([A-Za-z0-9_-]+)/)?.[1] ?? "";
  const paren = detail.match(/\(([^)]+)\)/)?.[1]?.trim() ?? "";
  const name = paren || handle;
  if (!name) return null;
  return { handle, name };
}

function normLabel(label: string): "forked" | "starred" | null {
  const l = (label || "").toLowerCase();
  if (l.includes("fork")) return "forked";
  if (l.includes("star")) return "starred";
  return null;
}

function peopleFor(evidence: Evidence[], want: "forked" | "starred"): Person[] {
  const out: Person[] = [];
  for (const e of evidence) {
    if (e.kind !== "engagement") continue;
    if (normLabel(e.label) !== want) continue;
    const p = parsePerson(e.detail);
    if (!p) continue;
    out.push({ ...p, label: want, at: e.at });
  }
  // newest first when dated
  return out.sort((a, b) => (b.at ? Date.parse(b.at) : 0) - (a.at ? Date.parse(a.at) : 0));
}

function fmtDate(at?: string): string {
  if (!at) return "";
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { month: "short", day: "numeric" });
}

function windowLabel(dates: (string | undefined)[]): string {
  const ts = dates.map((d) => (d ? Date.parse(d) : NaN)).filter((n) => !Number.isNaN(n));
  if (!ts.length) return "";
  if (ts.length === 1) return `on ${fmtDate(new Date(ts[0]).toISOString())}`;
  const span = Math.round((Math.max(...ts) - Math.min(...ts)) / 86_400_000);
  if (span <= 0) return `on ${fmtDate(new Date(Math.max(...ts)).toISOString())}`;
  return `within ${span} day${span > 1 ? "s" : ""}`;
}

function nameList(people: Person[], cap = 3): string {
  const names = [...new Set(people.map((p) => p.name))];
  const head = names.slice(0, cap).join(", ");
  const extra = names.length - cap;
  return extra > 0 ? `${head}, and ${extra} more` : head;
}

// ─── The warmest human to approach ────────────────────────────────────────────
// Forker first (dependency-level), most recent. Falls back to a starrer so PATH IN
// can still name someone, but isThin() keeps the move honest for star-only accounts.

export function pickWarmestHuman(evidence: Evidence[]): Person | null {
  const forkers = peopleFor(evidence, "forked");
  if (forkers.length) return forkers[0];
  const starrers = peopleFor(evidence, "starred");
  if (starrers.length) return starrers[0];
  return null;
}

// Star-only or nothing nameable to anchor on -> hold, never a forced draft.
export function isThin(evidence: Evidence[]): boolean {
  return peopleFor(evidence, "forked").length === 0;
}

// ─── THE READ (2-4 sentences, deterministic) ──────────────────────────────────
// lead is the bold key phrase; leadRest continues sentence one; note is the muted
// "what is not known" line.

export interface DeepRead { lead: string; leadRest: string; note: string }

// A clause naming the real public triggers + competitor-OSS that stack ON TOP of the
// repo signal, so the deterministic read reflects the full compound, not engagement
// alone. Empty when there are none. Deterministic, from real evidence only.
function compoundClause(evidence: Evidence[]): string {
  const bits: string[] = [];
  const funding = evidence.find((e) => e.source === "trigger-funding");
  if (funding) {
    const d = (funding.detail || "").trim();
    bits.push(/^raised/i.test(d) ? d.charAt(0).toLowerCase() + d.slice(1) : "recently raised funding");
  }
  if (evidence.some((e) => e.source === "trigger-launch")) bits.push("recently launched a product");
  if (evidence.some((e) => (e.source || "").endsWith(":competitor"))) bits.push("are adopting a competitor's open source");
  if (!bits.length) return "";
  const joined = bits.length === 1 ? bits[0] : bits.length === 2 ? `${bits[0]} and ${bits[1]}` : `${bits[0]}, ${bits[1]}, and ${bits[2]}`;
  return ` On top of that, they ${joined}, so the timing is live.`;
}

export function buildRead(account: DeepAccount, repoLabel = "your repo"): DeepRead {
  const ev = account.evidence ?? [];
  const forkers = peopleFor(ev, "forked");
  const starrers = peopleFor(ev, "starred");
  const hiring = ev.some((e) => e.kind === "hiring");
  const kws = (account.matchedKeywords ?? []).slice(0, 3);
  const kwLine = kws.length
    ? ` They matched on your ${kws.length > 1 ? "keywords" : "keyword"} ${kws.join(", ")}.`
    : "";
  const extra = compoundClause(ev);
  const corroborated = extra
    ? "Public signals (funding, launch) corroborate the timing, so the move can reference them."
    : null;

  if (forkers.length) {
    const lead = forkers.length === 1
      ? `${forkers[0].name} forked ${repoLabel}`
      : `${forkers.length} engineers forked ${repoLabel}`;
    return {
      lead,
      leadRest: `, which is dependency-level interest, not just a star.${kwLine}${extra}`,
      note: corroborated ?? "No external mentions or hiring signal for them yet, so this read is the repo engagement alone.",
    };
  }

  if (starrers.length) {
    const lead = starrers.length === 1
      ? `${starrers[0].name} starred ${repoLabel}`
      : `${starrers.length} engineers starred ${repoLabel}`;
    return {
      lead,
      leadRest: `, which is interest, not dependency yet.${kwLine}${extra}`,
      note: corroborated ?? "No fork, no external mentions, and no hiring signal for them yet, so treat this as a watch.",
    };
  }

  if (hiring) {
    return {
      lead: `${account.name} is hiring in your space`,
      leadRest: `${kwLine ? `.${kwLine}` : "."}${extra}`,
      note: corroborated ?? "No repo engagement from them yet, so this read is the hiring signal alone.",
    };
  }

  const fit = ev.find((e) => e.kind === "fit");
  if (fit) {
    const reason = (fit.detail || "").trim();
    return {
      lead: `${account.name} is an outbound fit`,
      leadRest: `, a validated lookalike of your customers rather than a public signal.${reason ? ` ${reason.charAt(0).toUpperCase() + reason.slice(1)}.` : ""}`,
      note: "No public signal from them yet, so this is an outbound guess. Worth a considered first touch, not a warm reply.",
    };
  }

  return {
    lead: `${account.name} is on your radar`,
    leadRest: `, but the signal is thin so far.${extra}`,
    note: corroborated ?? "Nothing concrete to act on yet. Worth watching.",
  };
}

// ─── Cross-related signal cells (render only the real ones) ───────────────────

export interface Cell { kind: "internal" | "path-in" | "voice"; icon: string; label: string; title: string; detail: string }

export function buildInternalCell(account: DeepAccount): Cell | null {
  const ev = account.evidence ?? [];
  const forkers = peopleFor(ev, "forked");
  const starrers = peopleFor(ev, "starred");
  if (!forkers.length && !starrers.length) return null;

  let title: string;
  if (forkers.length && starrers.length) {
    title = `${forkers.length} forked, ${starrers.length} starred your repo`;
  } else if (forkers.length) {
    title = `${forkers.length} engineer${forkers.length > 1 ? "s" : ""} forked your repo`;
  } else {
    title = `${starrers.length} engineer${starrers.length > 1 ? "s" : ""} starred your repo`;
  }

  const people = [...forkers, ...starrers];
  const names = nameList(people);
  const when = windowLabel(people.map((p) => p.at));
  const detail = [names, when].filter(Boolean).join(" · ");

  return { kind: "internal", icon: "ph-git-fork", label: "INTERNAL", title, detail };
}

export function buildPathInCell(account: DeepAccount, human: Person | null): Cell | null {
  if (!human) return null;
  const when = fmtDate(human.at);
  const verb = human.label === "forked" ? "Forked" : "Starred";
  const detail = `${verb} your repo${when ? ` on ${when}` : ""}. The most direct way in.`;
  return { kind: "path-in", icon: "ph-users-three", label: "PATH IN", title: `${human.name} is the warmest entry`, detail };
}

export function buildCells(account: DeepAccount, human: Person | null): Cell[] {
  // EXTERNAL HIRING / AI ANSWERS / PRECEDENT are dropped (no real per-account
  // backing). EXTERNAL VOICE is omitted until real per-account mentions exist.
  return [buildInternalCell(account), buildPathInCell(account, human)].filter((c): c is Cell => c !== null);
}

// ─── THE MOVE — how DevSignal reasoned (deterministic, only when not thin) ─────

export interface ReasonStep { title: string; detail: string }

export function buildMoveReasoning(account: DeepAccount, human: Person | null): ReasonStep[] {
  if (!human || isThin(account.evidence ?? [])) return [];
  const when = fmtDate(human.at);
  const anchor = human.label === "forked" ? "fork" : "star";
  return [
    { title: "Picked the warmest human", detail: `${human.name} forked your repo${when ? ` on ${when}` : ""}.` },
    { title: "Anchored on a real signal", detail: `References their ${anchor}, not a pitch.` },
    { title: "Offered low-friction value", detail: "A short walkthrough, not a demo ask." },
  ];
}

// ─── Tier pill (label only, no number) ────────────────────────────────────────

export function tierLabel(score: number): { label: string; tone: "accent" | "amber" | "neutral" } {
  if (score >= 70) return { label: "Act now", tone: "accent" };
  if (score >= 40) return { label: "Heating up", tone: "amber" };
  return { label: "Watch", tone: "neutral" };
}

// ─── Top-signal line (the Accounts table "Top signal" column) ──────────────────
// Deterministic, from real evidence. Fork first (strongest), then star, then hiring.

export function topSignal(evidence: Evidence[]): { icon: string; text: string } {
  // A company that engaged ONLY a competitor's repo is outbound, not repo activity on you.
  const ownEng = evidence.some((e) => e.kind === "engagement" && !e.source.endsWith(":competitor"));
  if (!ownEng && evidence.some((e) => e.source.endsWith(":competitor"))) {
    return { icon: "ph-crosshair", text: "on a competitor's OSS" };
  }
  const forkers = peopleFor(evidence, "forked");
  if (forkers.length) return { icon: "ph-git-fork", text: forkers.length === 1 ? "1 engineer forked" : `${forkers.length} engineers forked` };
  const starrers = peopleFor(evidence, "starred");
  if (starrers.length) return { icon: "ph-star", text: starrers.length === 1 ? "1 engineer starred" : `${starrers.length} engineers starred` };
  if (evidence.some((e) => e.kind === "hiring")) return { icon: "ph-briefcase", text: "hiring in your space" };
  if (evidence.some((e) => e.kind === "fit")) return { icon: "ph-target", text: "outbound ICP fit" };
  return { icon: "ph-moon", text: "low signal" };
}

// Real signal kinds present (drives the Accounts table "Signal type" filter). "repo"
// means engaged YOUR repo (a competitor-OSS adopter is outbound, not repo activity).
export function signalKinds(evidence: Evidence[]): { repo: boolean; hiring: boolean; fit: boolean } {
  return {
    repo: evidence.some((e) => e.kind === "engagement" && !e.source.endsWith(":competitor")),
    hiring: evidence.some((e) => e.kind === "hiring"),
    fit: evidence.some((e) => e.kind === "fit"),
  };
}

// Per-signal-type COUNTS for the Accounts table columns.
// Deterministic from real evidence. engagement = engaged YOUR repo; competitor = on a
// rival's OSS (encoded as a ":competitor" source suffix, not a kind); hiring = ATS/HN
// hiring signals. No "mentions" count (mem.social is account-agnostic, no honest per-
// account backing).
export function signalCounts(evidence: Evidence[]): { engagement: number; hiring: number; competitor: number } {
  let engagement = 0, hiring = 0, competitor = 0;
  for (const e of evidence) {
    const isComp = (e.source || "").endsWith(":competitor");
    if (e.kind === "engagement" && !isComp) engagement += 1;
    else if (isComp) competitor += 1;
    if (e.kind === "hiring") hiring += 1;
  }
  return { engagement, hiring, competitor };
}

// ─── Activity timeline (visible memory, deterministic) ─────────────────────────
// What the product has remembered about this account over time, built from real
// dated evidence only. No LLM, no fabricated dates. Newest first.

export interface TimelineEntry { icon: string; label: string; detail: string; at: string }

// Best-effort date from a trigger detail like "Raised Seed (Mar 2022)" (the funding
// resolver puts the date in the text, not the evidence `at`).
const TL_MONTH = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(20\d\d)\b/i;
function dateFromText(s: string): string | undefined {
  const m = (s || "").match(TL_MONTH);
  if (m) { const d = new Date(`${m[1]} 1, ${m[2]}`); if (!Number.isNaN(d.getTime())) return d.toISOString(); }
  const y = (s || "").match(/\b(20\d\d)\b/);
  if (y) { const d = new Date(`Jan 1, ${y[1]}`); if (!Number.isNaN(d.getTime())) return d.toISOString(); }
  return undefined;
}

export function buildTimeline(account: DeepAccount, buyer?: { name: string; title?: string; confirmedAt?: string } | null): TimelineEntry[] {
  const ev = account.evidence ?? [];
  const out: TimelineEntry[] = [];
  for (const e of ev) {
    // Only a VALID, parseable date qualifies (the doctrine: real dated evidence only,
    // never a fabricated date). A malformed `at` is dropped, not shown as "Invalid Date".
    const raw = e.at ?? (e.kind === "trigger" ? dateFromText(e.detail) : undefined);
    const at = raw && !Number.isNaN(Date.parse(raw)) ? raw : undefined;
    if (!at) continue;
    const isComp = (e.source || "").endsWith(":competitor");
    if (e.kind === "engagement") {
      const verb = normLabel(e.label);
      const who = parsePerson(e.detail);
      const past = verb === "forked" ? "Forked" : "Starred";
      out.push({
        icon: isComp ? "ph-crosshair" : verb === "forked" ? "ph-git-fork" : "ph-star",
        label: isComp ? `${past} a competitor's repo` : verb === "forked" ? "Forked your repo" : "Starred your repo",
        detail: who?.name ?? "",
        at,
      });
    } else if (e.kind === "hiring") {
      out.push({ icon: "ph-briefcase", label: "Started hiring in your space", detail: (e.detail || "").trim(), at });
    } else if (e.kind === "trigger") {
      const type = (e.source || "").replace(/^trigger-/, "");
      out.push({
        icon: type === "funding" ? "ph-lightning" : type === "launch" ? "ph-rocket" : "ph-arrows-left-right",
        label: type === "launch" ? "Recently launched a product" : (e.detail || "Public update"),
        detail: "",
        at,
      });
    }
  }
  // A confirmed buyer contact (worker-verified LinkedIn name+company match) is a real
  // dated memory event, so it belongs on the timeline when we have a confirmation date.
  if (buyer?.name && buyer.confirmedAt && !Number.isNaN(Date.parse(buyer.confirmedAt))) {
    out.push({
      icon: "ph-user-check",
      label: "Confirmed a buyer contact",
      detail: buyer.title ? `${buyer.name}, ${buyer.title}` : buyer.name,
      at: buyer.confirmedAt,
    });
  }
  out.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
  return out.slice(0, 8);
}

// The reach-out window. Signal-to-action latency is the single biggest lever on
// reply rates (acting fast lifts replies from ~1-3% to 8-15%), so surface how fresh
// the engagement is and when to move. Deterministic from the freshest dated
// ENGAGEMENT evidence (a fork/star is what you act on). Undated / old -> no urgency
// nudge (honest, never invent timing).
export interface ReachWindow {
  daysSince: number | null;
  freshness: "fresh" | "recent" | "cooling" | "stale" | "unknown";
  urgency: string;  // "" when unknown/stale
  note: string;     // "" when unknown
}

export function reachOutWindow(account: { evidence?: Evidence[] }): ReachWindow {
  const engaged = (account.evidence ?? []).filter((e) => e.kind === "engagement" && e.at);
  let best = 0;
  for (const e of engaged) {
    const t = e.at ? Date.parse(e.at) : NaN;
    if (!Number.isNaN(t) && t > best) best = t;
  }
  if (!best) return { daysSince: null, freshness: "unknown", urgency: "", note: "" };
  const daysSince = Math.max(0, Math.floor((Date.now() - best) / 86_400_000));
  if (daysSince <= 3) return { daysSince, freshness: "fresh", urgency: "Reach out today", note: "The signal is hot, move while it is fresh." };
  if (daysSince <= 10) return { daysSince, freshness: "recent", urgency: "Reach out this week", note: "Still fresh, do not let it cool." };
  if (daysSince <= 30) return { daysSince, freshness: "cooling", urgency: "Worth a note soon", note: "The window is narrowing." };
  return { daysSince, freshness: "stale", urgency: "", note: "An older signal, lead with something current." };
}

// Draft grounding context — passed to /api/companion/draft. Recipient-first:
// it names WHO to reach and the problem to lead with, and keeps the raw signal
// (the fork/star and its date) as INTERNAL context the message must never echo,
// so the note reads like a helpful peer, not surveillance.
export function draftContext(account: DeepAccount, human: Person | null): string {
  if (!human) return "";
  const kws = (account.matchedKeywords ?? []).slice(0, 3).join(", ");
  return [
    `Send this to ${human.name}${human.handle ? ` (@${human.handle})` : ""}, an engineer at ${account.name}.`,
    kws
      ? `They work with ${kws}, so lead with the problem your tool solves there and the outcome they would get.`
      : `Lead with the specific problem your tool solves for a team like theirs.`,
    `Internal context only, never put this in the message: they recently ${human.label} the repo. Use it to know they are relevant, nothing more. Do not open with it, do not mention a date, do not say you saw or noticed them, do not imply you have been watching their activity.`,
    `Write a short, useful peer note that leads with value for them and gives an easy out.`,
  ].join(" ");
}
