// Contact enrichment — make the warmest human on an account reachable, honestly.
//
// GitHub deliberately hides most emails (the stargazer/fork APIs carry none, and the
// public user endpoint returns null for the large majority), so we do NOT harvest
// inboxes. We surface what is real and useful: their name, company, location, GitHub
// profile, and a PUBLIC email only when they chose to publish one. We deliberately do
// NOT link to LinkedIn: GitHub never gives us a confirmed LinkedIn profile, and a name
// search opens a list of strangers, which is worse than no link. Real-or-absent: a
// field we cannot confirm is simply omitted, never invented. Cached, no LLM.

import "server-only";
import { fetchWithRetry } from "@/lib/fetch-retry";
import { withCache } from "@/lib/cache";

const GITHUB_API = "https://api.github.com";
const TTL_PROFILE = 7 * 24 * 60 * 60 * 1_000; // a week — profiles are stable

export interface Contact {
  handle: string;
  name: string;
  company?: string;
  location?: string;
  profileUrl?: string;
  email?: string; // only when the user published a public email
  emailKind?: "work" | "personal"; // work (custom domain) is the more valuable signal
}

// Free/consumer inbox providers. A published email NOT on one of these is a work
// (company-domain) email, which means they use their name at the company, a stronger
// buying signal than a personal gmail. Kept tight and lowercase.
const PERSONAL_EMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "hotmail.co.uk", "live.com",
  "msn.com", "yahoo.com", "yahoo.co.uk", "yahoo.co.in", "ymail.com", "rocketmail.com",
  "icloud.com", "me.com", "mac.com", "aol.com", "protonmail.com", "proton.me", "pm.me",
  "gmx.com", "gmx.de", "mail.com", "yandex.com", "yandex.ru", "zoho.com", "hey.com",
  "fastmail.com", "tutanota.com", "hushmail.com", "qq.com", "163.com", "126.com", "naver.com",
]);

/**
 * Classify a public email as a work (custom company domain) or personal (free inbox)
 * address. Returns undefined when the email is malformed. Deterministic, no network.
 */
export function classifyEmail(email: string): "work" | "personal" | undefined {
  const at = email.lastIndexOf("@");
  if (at < 1 || at === email.length - 1) return undefined;
  const domain = email.slice(at + 1).trim().toLowerCase();
  if (!domain.includes(".")) return undefined;
  return PERSONAL_EMAIL_DOMAINS.has(domain) ? "personal" : "work";
}

function ghHeaders(pat?: string): HeadersInit {
  const h: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "DevSignal/1.0",
  };
  if (pat) h.Authorization = `Bearer ${pat}`;
  return h;
}

// GitHub's company field is freeform, often "@org". Strip a leading @ and trim.
function cleanCompany(c: unknown): string | undefined {
  if (typeof c !== "string") return undefined;
  const v = c.replace(/^@/, "").trim();
  return v && v.length <= 60 ? v : undefined;
}

interface GhUser { name?: string; company?: string; location?: string; email?: string }

/**
 * Enrich one person (the warmest human on an account) with their public GitHub
 * profile. Never fabricates a field. Always returns at least the name, even when the
 * handle is unknown or the API is down.
 */
export async function enrichPerson(opts: { handle: string; name: string; company?: string }): Promise<Contact> {
  const handle = (opts.handle || "").trim();
  const fallbackCompany = opts.company?.trim() || undefined;
  const base: Contact = {
    handle,
    name: opts.name,
    company: fallbackCompany,
    profileUrl: handle ? `https://github.com/${handle}` : undefined,
  };
  if (!handle) return base;

  const pat = process.env.GITHUB_PAT || undefined;
  const u = await withCache<GhUser | null>(`ghuser:${handle.toLowerCase()}`, TTL_PROFILE, async () => {
    try {
      const res = await fetchWithRetry(`${GITHUB_API}/users/${handle}`, { headers: ghHeaders(pat), next: { revalidate: 86_400 } });
      if (!res.ok) return null;
      const d = await res.json();
      return { name: d.name ?? undefined, company: d.company ?? undefined, location: d.location ?? undefined, email: d.email ?? undefined };
    } catch {
      return null;
    }
  }).catch(() => null);

  if (!u) return base;
  const company = cleanCompany(u.company) || fallbackCompany;
  const name = (u.name && u.name.trim()) || opts.name;
  const email = typeof u.email === "string" && u.email.includes("@") ? u.email.trim() : undefined;
  return {
    handle,
    name,
    company,
    location: u.location?.trim() || undefined,
    profileUrl: `https://github.com/${handle}`,
    email,
    emailKind: email ? classifyEmail(email) : undefined,
  };
}
