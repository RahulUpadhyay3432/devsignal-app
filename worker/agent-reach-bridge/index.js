#!/usr/bin/env node
// agent-reach bridge worker.
//
// Runs on a box that has agent-reach installed + the platform cookies (Twitter / Reddit
// / LinkedIn). DevSignal itself is Vercel serverless and cannot run these local CLIs, so
// this worker is the bridge: it asks DevSignal what to search (GET /ingest/targets), runs
// agent-reach for those terms, normalises the results to pointer-only social mentions,
// and POSTs them back (POST /ingest). The app applies all the honesty gates server-side;
// the worker just gathers and forwards.
//
// Standalone: no app imports, plain Node 18+ (global fetch), ESM. Best-effort per term
// (one CLI failure never aborts the batch). Cookies + secrets stay on this box.
//
// Usage:
//   DEVSIGNAL_URL=https://your-app  INGEST_SECRET=...  node index.js            # real run
//   node index.js --dry-run    # gather + print, never POST
//   node index.js --mock       # synthesize items instead of calling CLIs (round-trip test)
//   node index.js --mock --dry-run
//
// Schedule it with cron, e.g.  */30 * * * *  cd .../agent-reach-bridge && node index.js

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileP = promisify(execFile);

// ── Config ──────────────────────────────────────────────────────────────────
const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has("--dry-run") || args.has("--safe");
const MOCK = args.has("--mock");

const DEVSIGNAL_URL = (process.env.DEVSIGNAL_URL || "http://localhost:3000").replace(/\/$/, "");
const INGEST_SECRET = process.env.INGEST_SECRET || "";

const TWITTER_BIN = process.env.TWITTER_BIN || "twitter";   // `twitter search "<q>"`
const REDDIT_BIN = process.env.REDDIT_BIN || "opencli";     // `opencli reddit search "<q>"`
const LINKEDIN_BIN = process.env.LINKEDIN_BIN || "";        // optional; see README. unset -> skip LinkedIn

const MAX_TERMS = Number(process.env.MAX_TERMS_PER_USER || 4);   // competitors + phrases each capped here
const PER_TERM_DELAY_MS = Number(process.env.PER_TERM_DELAY_MS || 1500); // stay under platform rate limits
const SOCIAL_CAP_PER_USER = Number(process.env.SOCIAL_CAP_PER_USER || 40);
const CLI_TIMEOUT_MS = Number(process.env.CLI_TIMEOUT_MS || 25_000);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

// ── Field pickers (agent-reach CLIs vary; be tolerant) ───────────────────────
function pick(obj, keys) {
  for (const k of keys) {
    const v = obj?.[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}
function firstLine(s, max = 280) {
  return (s || "").replace(/\s+/g, " ").trim().slice(0, max);
}

// Parse a CLI's stdout into an array of raw item objects. Handles a JSON array, a wrapped
// object ({data|results|tweets|posts|items:[...]}), or NDJSON. Anything else -> [].
function parseItems(stdout) {
  const text = (stdout || "").trim();
  if (!text) return [];
  try {
    const j = JSON.parse(text);
    if (Array.isArray(j)) return j;
    for (const k of ["data", "results", "tweets", "posts", "items", "threads"]) {
      if (Array.isArray(j?.[k])) return j[k];
    }
    if (j && typeof j === "object") return [j];
  } catch {
    // NDJSON fallback
    const rows = [];
    for (const line of text.split("\n")) {
      const t = line.trim();
      if (!t) continue;
      try { rows.push(JSON.parse(t)); } catch { /* skip */ }
    }
    return rows;
  }
  return [];
}

// One raw item -> a pointer-only social mention (or null when it lacks a title/url/date).
function toSocial(raw, { kind, source, competitor, mustContain }) {
  const title = firstLine(pick(raw, ["title", "text", "content", "body", "selftext"]));
  const url = pick(raw, ["url", "link", "permalink", "href", "tweetUrl", "post_url"]);
  const at = pick(raw, ["at", "date", "created_at", "createdAt", "created", "time", "timestamp"]);
  const author = pick(raw, ["author", "user", "username", "handle", "screen_name", "by"]);
  if (!title || !url || !at) return null;

  // Local relevance gate (the server gates again; this keeps the batch tight + cheap).
  const hay = title.toLowerCase();
  if (competitor && !hay.includes(competitor.toLowerCase())) return null;
  if (mustContain && !mustContain.some((p) => hay.includes(p.toLowerCase()))) return null;

  const iso = new Date(at).toISOString?.() && !Number.isNaN(Date.parse(at)) ? new Date(at).toISOString() : null;
  if (!iso) return null; // undated -> dropped (never invent a date)

  return { kind, title, source, url, at: iso, author: author || undefined, competitor };
}

// ── Platform adapters ────────────────────────────────────────────────────────
async function runCli(bin, cliArgs, label) {
  try {
    const { stdout } = await execFileP(bin, cliArgs, { timeout: CLI_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024 });
    return parseItems(stdout);
  } catch (e) {
    log(`  ! ${label} failed: ${e.shortMessage || e.message}`);
    return [];
  }
}

async function searchTwitter(query) {
  if (MOCK) return mockItems("Twitter", query);
  return runCli(TWITTER_BIN, ["search", query], `twitter "${query}"`);
}
async function searchReddit(query) {
  if (MOCK) return mockItems("Reddit", query);
  return runCli(REDDIT_BIN, ["reddit", "search", query], `reddit "${query}"`);
}

// Best-effort LinkedIn lookup for one person at a company. Returns a confirmed contact or
// null. agent-reach's LinkedIn surface varies, so the command is configured by you
// (LINKEDIN_BIN) and must print JSON with name/title/company/url. We only KEEP it when the
// name AND company match the account (the confirmed-profile rule).
async function lookupLinkedIn(person, companyName) {
  if (MOCK) {
    return { name: person, title: "Head of Data", company: companyName, linkedinUrl: `https://www.linkedin.com/in/${person.toLowerCase().replace(/\s+/g, "-")}` };
  }
  if (!LINKEDIN_BIN) return null;
  const rows = await runCli(LINKEDIN_BIN, ["search", `${person} ${companyName}`], `linkedin "${person} @ ${companyName}"`);
  const r = rows[0];
  if (!r) return null;
  const name = pick(r, ["name", "fullName", "full_name"]);
  const company = pick(r, ["company", "companyName", "organisation", "organization"]);
  const url = pick(r, ["url", "link", "profileUrl", "profile_url"]);
  const title = pick(r, ["title", "headline", "role", "position"]);
  if (!name || !company || !url) return null;
  // Confirm: names/companies must overlap (cheap, conservative).
  const nameOk = name.toLowerCase().includes(person.toLowerCase().split(" ")[0]);
  const compOk = company.toLowerCase().includes(companyName.toLowerCase()) || companyName.toLowerCase().includes(company.toLowerCase());
  if (!nameOk || !compOk) return null;
  return { name, title: title || undefined, company, linkedinUrl: url };
}

// ── Mock fixtures (for --mock: synthesize one item per platform per term) ─────
function mockItems(source, query) {
  const slug = query.replace(/[^a-z0-9]+/gi, "-").toLowerCase().slice(0, 40);
  const host = source === "Twitter" ? "https://twitter.com/devperson/status" : "https://reddit.com/r/dataengineering/comments";
  return [{
    title: `Discussion mentioning ${query} and what people are switching to`,
    url: `${host}/${slug}-${Math.abs(hashStr(source + query))}`,
    created_at: new Date(Date.now() - Math.floor(Math.random() * 5 + 1) * 86_400_000).toISOString(),
    author: "devperson",
  }];
}
function hashStr(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }

// ── Gather per user ──────────────────────────────────────────────────────────
function dedupeByUrl(items) {
  const seen = new Set();
  const out = [];
  for (const it of items) {
    const k = it.url.toLowerCase().replace(/\/$/, "");
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(it);
  }
  return out;
}

async function gatherForUser(u) {
  const social = [];
  const competitors = (u.competitors || []).slice(0, MAX_TERMS);
  const phrases = (u.categoryKeywords || []).slice(0, MAX_TERMS);

  for (const comp of competitors) {
    const q = `"${comp}" (alternative OR vs OR review OR migrate OR "switch from")`;
    const [tw, rd] = await Promise.all([searchTwitter(q), searchReddit(q)]);
    for (const r of tw) { const s = toSocial(r, { kind: "competitor", source: "Twitter", competitor: comp }); if (s) social.push(s); }
    for (const r of rd) { const s = toSocial(r, { kind: "competitor", source: "Reddit", competitor: comp }); if (s) social.push(s); }
    await sleep(PER_TERM_DELAY_MS);
  }

  for (const phrase of phrases) {
    const q = `"${phrase}"`;
    const [tw, rd] = await Promise.all([searchTwitter(q), searchReddit(q)]);
    for (const r of tw) { const s = toSocial(r, { kind: "category", source: "Twitter", mustContain: [phrase] }); if (s) social.push(s); }
    for (const r of rd) { const s = toSocial(r, { kind: "category", source: "Reddit", mustContain: [phrase] }); if (s) social.push(s); }
    await sleep(PER_TERM_DELAY_MS);
  }

  // LinkedIn buyer lookup for the warmest human on each account (best-effort, confirmed).
  const contacts = [];
  if (MOCK || LINKEDIN_BIN) {
    for (const a of (u.accounts || [])) {
      if (!a.warmestHuman) continue;
      const c = await lookupLinkedIn(a.warmestHuman, a.name).catch(() => null);
      if (c) contacts.push({ companyId: a.companyId, contact: { ...c, handle: undefined } });
      await sleep(PER_TERM_DELAY_MS);
    }
  }

  return { social: dedupeByUrl(social).slice(0, SOCIAL_CAP_PER_USER), contacts };
}

// ── Bridge calls ──────────────────────────────────────────────────────────────
async function getTargets() {
  const res = await fetch(`${DEVSIGNAL_URL}/api/signal/ingest/targets`, {
    headers: { Authorization: `Bearer ${INGEST_SECRET}` },
  });
  if (!res.ok) throw new Error(`targets ${res.status}: ${await res.text()}`);
  const j = await res.json();
  return j.users || [];
}

async function postIngest(userId, social, contacts) {
  const res = await fetch(`${DEVSIGNAL_URL}/api/signal/ingest`, {
    method: "POST",
    headers: { Authorization: `Bearer ${INGEST_SECRET}`, "Content-Type": "application/json" },
    body: JSON.stringify({ userId, social, contacts }),
  });
  if (!res.ok) throw new Error(`ingest ${res.status}: ${await res.text()}`);
  return res.json();
}

// ── Main ───────────────────────────────────────────────────────────────────
async function main() {
  if (!INGEST_SECRET) { console.error("INGEST_SECRET is required."); process.exit(1); }
  log(`agent-reach bridge -> ${DEVSIGNAL_URL}${MOCK ? "  [mock]" : ""}${DRY_RUN ? "  [dry-run]" : ""}`);

  const users = await getTargets();
  log(`targets: ${users.length} user(s)`);

  let totalSocial = 0, totalContacts = 0;
  for (const u of users) {
    const { social, contacts } = await gatherForUser(u);
    totalSocial += social.length; totalContacts += contacts.length;
    log(`\n${u.displayName} (${u.userId.slice(0, 8)}): ${social.length} social, ${contacts.length} contacts`);
    if (DRY_RUN) {
      for (const s of social.slice(0, 8)) log(`  [${s.source}/${s.kind}] ${s.title}  <${s.url}>`);
      for (const c of contacts.slice(0, 8)) log(`  [LinkedIn] ${c.contact.name} (${c.contact.title || "?"}) ${c.contact.linkedinUrl || ""}`);
      continue;
    }
    if (!social.length && !contacts.length) continue;
    try {
      const r = await postIngest(u.userId, social, contacts);
      log(`  ingested: social stored ${r.social.stored}/${r.social.accepted}, contacts ${r.contacts.accepted}`);
    } catch (e) {
      log(`  ! ingest failed: ${e.message}`);
    }
  }

  log(`\nDone. gathered ${totalSocial} social + ${totalContacts} contacts across ${users.length} user(s).`);
}

main().catch((e) => { console.error(e); process.exit(1); });
