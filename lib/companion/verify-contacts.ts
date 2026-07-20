// CONTACT RE-VERIFY (the accuracy wedge, all-GTM). Bring the contact columns of an
// Apollo / ZoomInfo / CRM export and re-verify what you already have: is the company
// real + operating, does it fit your ICP, is the title a real buyer (not a board seat),
// and can the email even be delivered. Lead with WHAT WE FLAGGED. Every flag is grounded
// or absent, never a fabricated field. This is the honesty engine applied to contacts,
// the thing Claude+Apollo cannot do (verify + stay honest). No em-dashes.

import "server-only";
import { judgeCompanies, type Verdict } from "./validate";
import { qualifyAccounts, type FitVerdict } from "./fit";
import { formatIcpProfile } from "./icp-profile";
import { checkEmail, isReachable, type EmailCheck } from "./email-verify";
import { NON_IC_ROLES } from "@/lib/read/hiring";
import { companyId, resolveCompanyName, looksLikeJunkCompany, isAcademicOrInstitution } from "@/lib/signal/util";
import { classifyEmail } from "./contacts";
import type { IcpProfile, FitBand } from "@/lib/signal/types";

const MAX_LIST = 60;   // hard cap on contacts per run (cost + latency bound)
const FIT_CAP = 24;    // deep, grounded fit-grade this many unique companies

// ─── Shapes ──────────────────────────────────────────────────────────────────────

export interface ContactInput {
  name: string;     // person name (may be empty)
  title: string;    // job title (may be empty)
  email: string;    // raw email (may be empty)
  company: string;  // company name or domain (may be empty; derived from the email when absent)
}

export type ContactFlagKind =
  | "junk-company" | "academic" | "not-a-company"
  | "no-fit" | "non-buyer-title"
  | "no-mx" | "bad-email" | "role-address" | "personal-email" | "no-email";

export interface ContactFlag { kind: ContactFlagKind; reason: string }

export interface ContactRowResult {
  name: string;
  title: string;
  company: string;
  email: EmailCheck;
  companyStatus: "valid" | "invalid" | "unknown" | "junk";
  fitBand: FitBand | null;   // null = not graded (no ICP set) or company not verified
  companyType: string;
  titleOk: boolean;          // true when the title is a real buyer/IC role (or unknown)
  reachable: boolean;        // all green: work-deliverable email + real fitting company + buyer title
  flags: ContactFlag[];      // what is wrong (leads the receipt)
}

export interface ContactVerifySummary {
  total: number; reachable: number; flagged: number; unverified: number; wastePct: number;
}

export interface ContactVerifyResult {
  reachable: ContactRowResult[];
  flagged: ContactRowResult[];
  unverified: ContactRowResult[];
  summary: ContactVerifySummary;
  notes: string[];
}

export interface ContactVerifyProgress {
  stage: "read" | "email" | "company" | "fit" | "title";
  status: "running" | "done";
  detail?: string;
}

// ─── Pure parser (paste / CSV / Apollo-ZoomInfo export) — unit-testable ────────────

// Split one CSV line into fields, respecting double-quoted cells (so "Acme, Inc" stays
// one field). Hand-rolled (no CSV dep, house style).
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') {
        if (line[i + 1] === '"') { cur += '"'; i++; } else inQ = false;
      } else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ",") { out.push(cur); cur = ""; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Map a normalised header cell to a field. Tolerant to Apollo / ZoomInfo variants.
function headerField(h: string): keyof ContactInput | "first" | "last" | "domain" | null {
  const n = norm(h);
  if (/^e?mail(address)?$/.test(n) || n === "workemail" || n === "emailaddress") return "email";
  if (n === "firstname" || n === "fname" || n === "givenname") return "first";
  if (n === "lastname" || n === "lname" || n === "surname" || n === "familyname") return "last";
  if (n === "name" || n === "fullname" || n === "contactname" || n === "contact" || n === "person") return "name";
  if (n === "title" || n === "jobtitle" || n === "position" || n === "designation" || n === "role") return "title";
  if (n === "company" || n === "companyname" || n === "organization" || n === "organisation" || n === "account" || n === "accountname" || n === "employer") return "company";
  if (n === "domain" || n === "website" || n === "companydomain" || n === "url" || n === "companywebsite") return "domain";
  return null;
}

function looksLikeHeader(cells: string[]): boolean {
  const fields = cells.map(headerField).filter(Boolean);
  return fields.length >= 2 && !cells.some((c) => EMAIL_RE.test(c)); // a header row names columns, never holds an email
}

// Registrable company name from an email domain (personal inboxes -> no company).
function companyFromEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 0) return "";
  const domain = email.slice(at + 1).toLowerCase();
  if (classifyEmail(email) === "personal") return "";
  const root = domain.split(".")[0];
  if (!root || root.length < 2) return "";
  return root.charAt(0).toUpperCase() + root.slice(1);
}

function cleanCompany(raw: string): string {
  const s = (raw || "").trim().replace(/^["']|["']$/g, "").trim();
  if (!s) return "";
  // A domain/URL -> the registrable name.
  const m = s.match(/^(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+)\.[a-z.]{2,}(?:\/.*)?$/i);
  if (m && !/\s/.test(s)) return m[1].charAt(0).toUpperCase() + m[1].slice(1);
  return resolveCompanyName(s) ?? s;
}

/**
 * Parse a pasted/CSV/exported contact list into structured contacts. Pure, deterministic.
 * Detects a header row and maps known columns (email, name/first+last, title, company,
 * domain). Falls back to one-email-per-line or "Name <email>" when there is no header.
 * Deduped (by email, else name+company), capped.
 */
export function parseContacts(raw: string): ContactInput[] {
  if (!raw || !raw.trim()) return [];
  const rows = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!rows.length) return [];

  const first = splitCsvLine(rows[0]);
  let out: ContactInput[] = [];

  if (looksLikeHeader(first)) {
    const cols = first.map(headerField);
    for (const line of rows.slice(1)) {
      const cells = splitCsvLine(line);
      const rec: Record<string, string> = {};
      cells.forEach((val, i) => { const f = cols[i]; if (f) rec[f] = val; });
      const name = rec.name || [rec.first, rec.last].filter(Boolean).join(" ").trim();
      const company = cleanCompany(rec.company || rec.domain || "");
      out.push({ name, title: (rec.title || "").trim(), email: (rec.email || "").trim().toLowerCase(), company });
    }
  } else {
    // No header. Each line is an email, a "Name <email>", or (degenerate) a company name.
    for (const line of rows) {
      const angle = line.match(/^(.*?)<\s*([^>]+@[^>]+)\s*>$/);
      if (angle) { out.push({ name: angle[1].trim(), title: "", email: angle[2].trim().toLowerCase(), company: "" }); continue; }
      const cells = splitCsvLine(line);
      const emailCell = cells.find((c) => EMAIL_RE.test(c));
      if (emailCell) {
        const rest = cells.filter((c) => c !== emailCell);
        out.push({ name: rest[0] ?? "", title: "", email: emailCell.toLowerCase(), company: cleanCompany(rest[1] ?? "") });
      } else {
        out.push({ name: "", title: "", email: "", company: cleanCompany(cells[0]) });
      }
    }
  }

  // Derive company from the email domain when the row has none.
  out = out.map((c) => (c.company || !c.email ? c : { ...c, company: companyFromEmail(c.email) }));
  // Drop empty rows (no email AND no company).
  out = out.filter((c) => c.email || c.company);

  // Dedupe (by email, else name+company) + cap.
  const seen = new Set<string>();
  const deduped: ContactInput[] = [];
  for (const c of out) {
    const key = c.email || `${c.name}|${companyId(c.company)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(c);
    if (deduped.length >= MAX_LIST) break;
  }
  return deduped;
}

// ─── The pipeline ─────────────────────────────────────────────────────────────────

const emailFlag = (e: EmailCheck): ContactFlag | null => {
  switch (e.verdict) {
    case "no-mx": return { kind: "no-mx", reason: e.reason };
    case "malformed": return { kind: "bad-email", reason: e.reason };
    case "no-email": return { kind: "no-email", reason: e.reason };
    case "role-address": return { kind: "role-address", reason: e.reason };
    case "personal-inbox": return { kind: "personal-email", reason: e.reason };
    default: return null; // deliverable-work
  }
};

export async function runContactVerify(opts: {
  contacts: ContactInput[];
  icpProfile: IcpProfile | null;
  userTool: string;
  icpDescription: string;
  serperKey?: string;
  onProgress?: (ev: ContactVerifyProgress) => void;
}): Promise<ContactVerifyResult> {
  const report = opts.onProgress ?? (() => {});
  const contacts = opts.contacts.slice(0, MAX_LIST);
  const total = contacts.length;
  const notes: string[] = [];
  if (!total) {
    return { reachable: [], flagged: [], unverified: [], summary: { total: 0, reachable: 0, flagged: 0, unverified: 0, wastePct: 0 }, notes };
  }
  report({ stage: "read", status: "done", detail: `${total} ${total === 1 ? "contact" : "contacts"}` });

  // ── STEP 1: EMAIL DELIVERABILITY (deterministic + MX, cached per domain) ──
  report({ stage: "email", status: "running" });
  const emailChecks = await Promise.all(contacts.map((c) => checkEmail(c.email)));
  const deliverableN = emailChecks.filter((e) => isReachable(e.verdict)).length;
  report({ stage: "email", status: "done", detail: `${deliverableN} work-deliverable, ${total - deliverableN} flagged` });

  // ── STEP 2: COMPANY REAL + OPERATING (one batched LLM call over unique companies) ──
  report({ stage: "company", status: "running" });
  const companies = [...new Set(contacts.map((c) => c.company).filter(Boolean))];
  const verdictByCo = new Map<string, Verdict>();
  if (companies.length) {
    try {
      const verdicts = await judgeCompanies(
        companies.map((name) => ({ name })),
        { userTool: opts.userTool, icp: opts.icpDescription, requireFit: false, profile: formatIcpProfile(opts.icpProfile) },
      );
      verdicts.forEach((v) => verdictByCo.set(companyId(v.name), v));
    } catch {
      notes.push("The company verifier was unavailable this run, so company checks are marked unverified. Try again shortly.");
    }
  }
  const realCos = companies.filter((n) => verdictByCo.get(companyId(n))?.status === "valid");
  const invalidN = companies.filter((n) => verdictByCo.get(companyId(n))?.status === "invalid").length;
  report({ stage: "company", status: "done", detail: `${realCos.length} real, ${invalidN} not a company` });

  // ── STEP 3: FIT (deep, grounded; only when an ICP is known) ──
  report({ stage: "fit", status: "running" });
  const fitByCo = new Map<string, FitVerdict>();
  if (opts.icpProfile && realCos.length) {
    if (realCos.length > FIT_CAP) notes.push(`Fit-graded the first ${FIT_CAP} of ${realCos.length} verified companies this run (cost bound).`);
    try {
      const byId = await qualifyAccounts(realCos.map((name) => ({ id: companyId(name), name })), opts.icpProfile, opts.serperKey, FIT_CAP);
      Object.entries(byId).forEach(([id, v]) => fitByCo.set(id, v));
    } catch {
      notes.push("Fit grading degraded this run; companies are verified real but not fit-graded.");
    }
  } else if (!opts.icpProfile) {
    notes.push("No ICP is set yet, so fit was not graded. Set up your product to grade whether each company needs it.");
  }
  const noFitN = [...fitByCo.values()].filter((v) => v.band === "none").length;
  report({ stage: "fit", status: "done", detail: opts.icpProfile ? `${fitByCo.size - noFitN} fit, ${noFitN} no fit` : "skipped, no ICP" });

  // ── STEP 4: TITLE (deterministic buyer/IC gate) + ASSEMBLE ──
  report({ stage: "title", status: "running" });
  const reachable: ContactRowResult[] = [];
  const flagged: ContactRowResult[] = [];
  const unverified: ContactRowResult[] = [];

  contacts.forEach((c, i) => {
    const email = emailChecks[i];
    const flags: ContactFlag[] = [];
    const id = companyId(c.company);
    const junk = c.company && (looksLikeJunkCompany(c.company) || isAcademicOrInstitution(c.company));
    const verdict = verdictByCo.get(id);
    const fit = fitByCo.get(id);

    let companyStatus: ContactRowResult["companyStatus"];
    if (junk) {
      companyStatus = "junk";
      flags.push({ kind: isAcademicOrInstitution(c.company) ? "academic" : "junk-company", reason: "Not a real operating company to sell to." });
    } else if (verdict?.status === "invalid") {
      companyStatus = "invalid";
      flags.push({ kind: "not-a-company", reason: verdict.reason });
    } else if (verdict?.status === "valid") {
      companyStatus = "valid";
    } else {
      companyStatus = "unknown"; // no company, or verifier unavailable
    }

    if (fit?.band === "none") flags.push({ kind: "no-fit", reason: fit.reasons[0] || "No real need for the product." });

    const titleOk = c.title ? !NON_IC_ROLES.test(c.title) : true;
    if (!titleOk) flags.push({ kind: "non-buyer-title", reason: "A board / advisory / non-buyer title, not an operator." });

    const ef = emailFlag(email);
    if (ef) flags.push(ef);

    const reachableRow =
      companyStatus === "valid" &&
      fit?.band !== "none" &&
      titleOk &&
      isReachable(email.verdict);

    const row: ContactRowResult = {
      name: c.name, title: c.title, company: c.company,
      email, companyStatus, fitBand: fit?.band ?? null, companyType: fit?.companyType ?? "",
      titleOk, reachable: reachableRow, flags,
    };

    if (reachableRow) reachable.push(row);
    else if (flags.length) flagged.push(row);       // a definite problem
    else unverified.push(row);                       // only unknowns (couldn't verify), nothing wrong
  });
  report({ stage: "title", status: "done", detail: `${reachable.length} reachable, ${flagged.length} flagged` });

  const flaggedN = flagged.length;
  return {
    reachable, flagged, unverified,
    summary: {
      total, reachable: reachable.length, flagged: flaggedN, unverified: unverified.length,
      wastePct: total ? Math.round((flaggedN / total) * 100) : 0,
    },
    notes,
  };
}
