// Derive a scan ICP from the baseline read. This is the exact keyword logic the
// retired SignalWorkspace used, lifted into a shared pure helper so a new user's
// first scan targets their space (no generic "react" defaults). No LLM, no em-dashes.

import type { ReadResult, ReadEnrichment } from "@/lib/read/types";

const KW_STOP = new Set([
  "a", "an", "the", "for", "to", "of", "and", "or", "in", "on", "at", "with", "into", "from", "your", "via",
  "open", "source", "open-source", "tool", "tools", "tooling", "platform", "framework", "library", "libraries",
  "developer", "developers", "dev", "devs", "engine", "based", "modern", "fast", "simple", "easy",
]);

// Category slug + significant tokens + language + named competitors, stop-word
// filtered, cap 8. Guaranteed non-empty (the scan needs at least one keyword):
// falls back to a repo-name token when the baseline yields nothing.
export function deriveBaselineKeywords(r: ReadResult, enrichment?: ReadEnrichment): string[] {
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

  // Last-resort fallback so keywords is never empty (bypasses the stop filter).
  if (out.length === 0) {
    const repoTok = (r.repo.displayName || r.repo.fullName.split("/").pop() || "").trim().toLowerCase();
    if (repoTok.length > 1) out.push(repoTok);
  }
  return out.slice(0, 8);
}

// The targeting description fed to the scan + persisted as the ICP. Prefers the
// user's own ICP text from the read, else the repo identity (mirrors resolveUserTool).
export function deriveDescription(r: ReadResult, enrichment?: ReadEnrichment): string {
  // The intake stores "what you sell" in productLine; older reads used the free-text icp.
  const line = enrichment?.productLine?.trim() || enrichment?.icp?.trim();
  if (line) return line;
  const name = r.repo.displayName?.trim();
  const cat = r.repo.category?.trim();
  if (name && cat) return `${name}, ${cat}`;
  if (cat) return cat;
  if (name) return name;
  return "Devtools and data-infra companies building developer-facing products.";
}
