// Agentic company validator — the trust layer. Before any candidate company is
// surfaced (an outbound-fit lookalike, a website-extracted customer, or a stored
// account being re-checked), it must pass this. Mirrors the proven survivor-judge
// pattern in lib/read/hiring.ts confirmRolesInCategory: a deterministic gate first
// (no LLM), then ONE LLM call that judges only the survivors valid/invalid + a reason.
// Strict: when unsure, INVALID. This is what would have killed the Gatech bug (a
// university / OSS project / person / generic word surfaced as a prospect). No em-dashes.

import "server-only";
import { route, parseJSON, GTM_PERSONA } from "@/lib/llm-router";
import { UNTRUSTED_GUARD, fenceUntrusted } from "@/lib/llm-guard";
import { isAcademicOrInstitution, looksLikeJunkCompany, companyId } from "@/lib/signal/util";

export interface Candidate { name: string; note?: string }   // note = where it came from / a hint
export interface Verdict {
  name: string;
  status: "valid" | "invalid" | "unknown";  // unknown = the LLM was needed but unavailable
  reason: string;                           // short, always set
  fit?: string;                             // one-line why it fits the ICP (valid only)
}

// Obvious non-companies the deterministic gate drops before any LLM cost.
const NON_COMPANY_WORD = /^(the|a|an|various|several|many|our|your|their|customers?|users?|developers?|engineers?|teams?|companies|company|everyone|anyone|community|open[\s-]?source|oss|github|gitlab|n\/a|none|tbd|etc)$/i;

// Returns a reason string when the name is DEFINITELY not a prospect (no LLM needed), else null.
function deterministicReason(name: string): string | null {
  const n = (name || "").trim();
  if (n.length < 2 || n.length > 60) return "not a company name";
  if (isAcademicOrInstitution(n)) return "academic institution, not a buyer";
  if (looksLikeJunkCompany(n)) return "not a real company name (tagline, bio, or blurb)";
  if (NON_COMPANY_WORD.test(n)) return "generic or placeholder, not a company";
  if (/\b(student|freelance|self.?employed|unemployed|looking for work)\b/i.test(n)) return "an individual, not a company";
  return null;
}

const VALIDATE_SYSTEM = `${GTM_PERSONA}

${UNTRUSTED_GUARD}

You validate whether each candidate is a REAL, IDENTIFIABLE, OPERATING BUSINESS that a salesperson could actually look up and contact, and reject anything that is not. A plausible-sounding string of words is NOT enough on its own; the bar is a real company, not a name that merely sounds like one.
Mark valid:false for: a university / school / research institute; an open-source PROJECT or library rather than the company behind it; a person's name, personal alias, or GitHub handle (a solo individual's label, often a lowercase word, a word ending in a bare "dev", or a word mashed with digits); a joke, novelty, or vanity name; two unrelated names mashed together with "&" or "+"; a generic word ("developers", "the community"); a product or a feature; or an obviously wrong-market company.
When requireFit is yes, ALSO mark valid:false for a real company that does not plausibly fit the ICP (wrong industry or wrong buyer).
Be STRICT: judge real-vs-not on whether you could actually identify and reach this business, not on whether the name sounds plausible. When you are not confident it is a real operating company, mark valid:false. Never invent a company.
Return ONLY JSON: {"results":[{"i":0,"valid":true,"reason":"<=12 words","fit":"<=12 words"},...]}.`;

/**
 * Judge a list of candidate companies for an ICP. Returns one verdict per UNIQUE
 * candidate (deduped by companyId): deterministically-rejected -> invalid (no LLM);
 * survivors -> LLM-judged valid/invalid; on LLM failure survivors -> "unknown" so the
 * caller decides (new candidates drop unknown; a re-audit keeps unknown).
 */
export async function judgeCompanies(
  candidates: Candidate[],
  opts: { userTool: string; icp: string; requireFit?: boolean; profile?: string },
): Promise<Verdict[]> {
  const byId = new Map<string, Candidate>();
  for (const c of candidates) {
    const name = (c.name || "").trim();
    if (!name) continue;
    const id = companyId(name);
    if (!byId.has(id)) byId.set(id, { name, note: c.note });
  }

  const verdicts: Verdict[] = [];
  const survivors: Candidate[] = [];
  for (const c of byId.values()) {
    const det = deterministicReason(c.name);
    if (det) verdicts.push({ name: c.name, status: "invalid", reason: det });
    else survivors.push(c);
  }
  if (survivors.length === 0) return verdicts;

  try {
    const numbered = survivors.map((c, i) => `${i}: company="${c.name}"${c.note ? ` context="${c.note}"` : ""}`).join("\n");
    const res = await route({
      task: "reason",
      messages: [
        { role: "system", content: VALIDATE_SYSTEM },
        { role: "user", content: `TOOL: ${opts.userTool || "(not specified)"}\nICP: ${opts.icp || "(not specified)"}\nrequireFit: ${opts.requireFit ? "yes" : "no"}${opts.profile ? `\n\nICP PROFILE (this is what "fit" means, judge requireFit against it):\n${opts.profile}` : ""}\n\nCANDIDATES:\n${fenceUntrusted(numbered)}\n\nFor each index, return valid (boolean), reason (<=12 words), and fit (<=12 words) when valid.` },
      ],
      responseFormat: "json",
      maxTokens: 700,
    });
    const parsed = parseJSON<{ results?: { i: number; valid: boolean; reason?: string; fit?: string }[] }>(res);
    if (!Array.isArray(parsed.results)) {
      for (const c of survivors) verdicts.push({ name: c.name, status: "unknown", reason: "could not verify" });
      return verdicts;
    }
    const judged = new Map<number, { valid: boolean; reason?: string; fit?: string }>();
    for (const v of parsed.results) if (typeof v.i === "number") judged.set(v.i, v);
    survivors.forEach((c, i) => {
      const v = judged.get(i);
      if (!v) { verdicts.push({ name: c.name, status: "unknown", reason: "not judged" }); return; }
      verdicts.push({
        name: c.name,
        status: v.valid ? "valid" : "invalid",
        reason: (v.reason || "").trim().replace(/\s*[—–]\s*/g, ", ") || (v.valid ? "real company" : "not a fitting company"),
        fit: v.valid ? ((v.fit || "").trim().replace(/\s*[—–]\s*/g, ", ") || undefined) : undefined,
      });
    });
    return verdicts;
  } catch (e) {
    console.warn("[companion] judgeCompanies failed:", e instanceof Error ? e.message : e);
    for (const c of survivors) verdicts.push({ name: c.name, status: "unknown", reason: "verifier unavailable" });
    return verdicts;
  }
}

/**
 * For NEW candidates entering the system (outbound lookalikes, extracted customers):
 * keep ONLY the verified-valid ones. Conservative, so a bad company never slips in.
 */
export async function validateNewCandidates(
  candidates: Candidate[],
  opts: { userTool: string; icp: string; requireFit?: boolean; profile?: string },
): Promise<Verdict[]> {
  const verdicts = await judgeCompanies(candidates, opts);
  return verdicts.filter((v) => v.status === "valid");
}
