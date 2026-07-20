// Honest, provider-free email deliverability read. It confirms the domain can receive
// mail (an MX record exists) and flags risky patterns (free inbox, shared role address,
// malformed). It NEVER claims a specific mailbox is deliverable, that needs an SMTP
// RCPT probe on port 25 (blocked on serverless egress) or a paid provider. So the
// verdict is "the domain accepts mail" + a heuristic flag, never "confirmed deliverable".
// Node runtime only (uses node:dns); imported by the server engine, never the client.

import { Resolver } from "node:dns/promises";
import { withCache, cacheKey, TTL } from "@/lib/cache";
import { classifyEmail } from "@/lib/companion/contacts";

// A dedicated resolver on public DNS, so MX lookups work in every environment (some
// hosts have no reachable local resolver for the default c-ares path, which fails with
// ECONNREFUSED). Isolated instance, so it never changes DNS for the rest of the app.
const resolver = new Resolver({ timeout: 4000, tries: 2 });
resolver.setServers(["1.1.1.1", "8.8.8.8"]);

export type EmailVerdict =
  | "deliverable-work"  // MX exists + a work (company) domain, the strongest
  | "personal-inbox"    // MX exists but a free inbox (gmail/outlook/...), weaker signal
  | "role-address"      // MX exists but a shared mailbox (info@/sales@/...), not a person
  | "no-mx"             // the domain has no mail server, cannot receive email
  | "malformed"         // not a valid address
  | "no-email";         // the row carried no email at all (the ZoomInfo-no-email case)

// Shared / role local-parts: a mailbox, not a person. Tight + lowercase.
const ROLE_LOCALPARTS = new Set([
  "info", "sales", "support", "admin", "hello", "contact", "help", "team",
  "noreply", "no-reply", "donotreply", "do-not-reply", "billing", "careers", "jobs",
  "hr", "press", "media", "marketing", "office", "enquiries", "inquiries", "mail",
  "accounts", "finance", "legal", "privacy", "security", "webmaster", "postmaster",
]);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DELIVERABLE: EmailVerdict[] = ["deliverable-work"]; // the only "reachable" verdict

export interface EmailCheck {
  email: string;
  verdict: EmailVerdict;
  domain: string;
  mxOk: boolean;
  kind: "work" | "personal" | null;
  reason: string;
}

export function isReachable(v: EmailVerdict): boolean {
  return DELIVERABLE.includes(v);
}

export async function checkEmail(rawEmail: string | undefined | null): Promise<EmailCheck> {
  const email = (rawEmail ?? "").trim().toLowerCase();
  if (!email) return { email: "", verdict: "no-email", domain: "", mxOk: false, kind: null, reason: "No email on this row." };
  if (!EMAIL_RE.test(email)) return { email, verdict: "malformed", domain: "", mxOk: false, kind: null, reason: "Not a valid email address." };

  const at = email.lastIndexOf("@");
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const kind = classifyEmail(email) ?? null;

  const mxOk = await domainAcceptsMail(domain);
  if (!mxOk) return { email, verdict: "no-mx", domain, mxOk: false, kind, reason: "The domain has no mail server (MX), so it cannot receive email." };

  if (ROLE_LOCALPARTS.has(local)) return { email, verdict: "role-address", domain, mxOk: true, kind, reason: "A shared role address, not a specific person." };
  if (kind === "personal") return { email, verdict: "personal-inbox", domain, mxOk: true, kind, reason: "A personal inbox, a weaker buying signal than a work address." };
  return { email, verdict: "deliverable-work", domain, mxOk: true, kind: "work", reason: "Work domain that accepts mail." };
}

// Does the domain have an MX record (or an A-record fallback per RFC 5321)? Cached per
// domain (many contacts share a domain), with a short timeout so one slow lookup never
// stalls the batch.
async function domainAcceptsMail(domain: string): Promise<boolean> {
  const res = await withCache(cacheKey("emailmx", "v2", domain), TTL.LLM, async () => {
    try {
      const mx = await resolver.resolveMx(domain);
      if (mx && mx.length > 0) return { ok: true };
    } catch { /* no MX record; fall through to the A-record fallback */ }
    try {
      const a = await resolver.resolve(domain); // RFC 5321: an A record can accept mail with no MX
      return { ok: a.length > 0 };
    } catch {
      return { ok: false };
    }
  });
  return res.ok;
}
