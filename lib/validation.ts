import "server-only";

// Shared input-validation helpers used across API routes.

/** Accepts "owner/name" or a full GitHub URL. Strips the URL prefix before testing. */
export const REPO_RE = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;

export function validateRepo(raw: string): { repo: string; error: string | null } {
  const repo = raw.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/i, "");
  if (repo && !REPO_RE.test(repo)) {
    return { repo, error: "Invalid repo format. Use owner/name." };
  }
  return { repo, error: null };
}

/** Accepts a bare domain or a full URL. Returns a normalised origin(+path), or "" when empty. */
export function validateWebsite(raw: string): { website: string; error: string | null } {
  const t = raw.trim();
  if (!t) return { website: "", error: null };
  const withProto = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(withProto);
    if (!/\.[a-z]{2,}$/i.test(u.hostname)) {
      return { website: "", error: "That website looks off. Use something like yourcompany.com." };
    }
    return { website: u.origin + (u.pathname === "/" ? "" : u.pathname), error: null };
  } catch {
    return { website: "", error: "That website looks off. Use something like yourcompany.com." };
  }
}
