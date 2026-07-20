// Shared helpers for signal sources + scoring.

export function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/&[a-z]+;|&#\d+;/g, " ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "unknown";
}

// Clean a company name from an HN hiring-post header. The convention is loose,
// so names often trail into a URL or parenthetical: "Smarkets ( https…",
// "ParadeDB (YC S23, https…". Strip everything from the first "(" or "http"
// onward, tidy trailing separators, and cap length.
export function cleanCompanyName(raw: string): string {
  const cut = raw.search(/\s*\(|\s*https?\b/i); // first "(" or "http…"
  const head = cut >= 0 ? raw.slice(0, cut) : raw;
  return head.replace(/[\s|,;:•·\-–—]+$/, "").trim().slice(0, 56).trim();
}

// Canonical account id for a company name — shared across sources so the same
// company resolves to ONE account (spec §2 entity resolution; lean, name-based,
// not cross-platform identity matching). Strips legal suffixes so "Acme Corp"
// and "Acme" collide.
const LEGAL_SUFFIX = /\b(inc|llc|ltd|limited|gmbh|co|corp|corporation|company|plc|sa|ag|bv|oy|ab|pty|the)\b/g;
export function companyId(name: string): string {
  const key = name
    .toLowerCase()
    .replace(/&[a-z]+;|&#\d+;/g, " ")
    .replace(LEGAL_SUFFIX, " ")
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 48);
  return "acct_" + (key || "unknown");
}

// Schools/universities aren't sellable accounts — a person listing one is a
// student, not a company (spec PASS 2: kill "Georgia Tech / en la escuela").
// Includes bare "gatech" + the common global institutions; ".edu" is checked
// separately in isAcademicOrInstitution.
const EDU_RE = /\b(universit\w*|college|école|ecole|escuela|schule|\binstitute\b|institute of technology|polytechnic|academy|\bschool\b|georgia tech|gatech|\bmit\b|stanford|berkeley|caltech|\bcmu\b|harvard|princeton|\byale\b|cornell|\bgrad(uate)? student\b|\bphd\b)\b/i;
// Indian technical institutes — definitively educational, not companies.
const INDIA_EDU_RE = /\b(IIT|NIT|BITS?|VIT|RVCE|SJCE|COEP|PICT|SRM|JNTU|DTU|NSIT|PESIT|BMSCE|RV\s*College|PES\s*University)\b/i;
// Short all-lowercase abbreviations that are common Indian college acronyms (e.g. "tkiet").
const INDIA_COLLEGE_ABBR_RE = /^[a-z]{2,9}(iet|bec|bits?|gec|mec|engg|tech|cse)$/;
// "ACRONYM IndianCity" pattern (e.g. "BIT Bengaluru"). Indian colleges that include a city
// in their name are never company names, but real companies almost never append their city.
const INDIA_COLLEGE_CITY_RE = /\b(bengaluru|bangalore|chennai|hyderabad|pune|mumbai|nagpur|kolkata|jaipur|bhopal|ahmedabad|coimbatore|surat|kochi|thiruvananthapuram|bhubaneswar|chandigarh|indore|lucknow|vizag|visakhapatnam)\b/i;

// Resolve a raw GitHub `company` field to a clean, sellable company name, or
// null if it's a person/bio/school (→ the engager is rolled up by email domain
// or filtered, never surfaced as an account). Extracts the real company from
// "role @ Company • bio" strings.
export function resolveCompanyName(raw: string): string | null {
  let s = (raw || "").replace(/^@+/, "").trim();
  if (!s) return null;
  // "<role> @ <Company> • <bio>" → keep the part after the last "@"
  if (s.includes("@")) s = s.split("@").pop()!.trim();
  // "<Role> at <Company>" GitHub convention (no "@") → strip the role prefix
  else {
    const atMatch = s.match(/^.+\s+at\s+(.+)$/i);
    if (atMatch) s = atMatch[1].trim();
  }
  // cut at bio separators / second clause
  s = s.split(/\s*[•·|\n]\s*/)[0].trim();
  s = s.replace(/[\s,;:.\-–—]+$/, "").trim();
  if (s.length < 2 || s.length > 40) return null;     // empty or a sentence/bio
  if (isAcademicOrInstitution(s)) return null;        // school/university/institute, not a company
  if (/\b(student|studying|unemployed|none|myself|personal|various|remote)\b/i.test(s)) return null;
  if (/(freelanc|self.?employ|independent|open to work|looking for|n\/a)/i.test(s)) return null;
  // Whole-name placeholders GitHub users put in the company field (kept exact-match so
  // a real "Private Equity Corp" is unaffected).
  if (/^(private|confidential|undisclosed|stealth|home|self|individual|me|na|various|remote|company)$/i.test(s)) return null;
  if (looksLikeJunkCompany(s)) return null;           // taglines, bios, investor blurbs, sentences
  return s;
}

// A name that is NOT a real, clean company name: a tagline, bio fragment, investor blurb,
// a sentence, a handle, a number, or a placeholder. These leak in two ways: a messy GitHub
// `company` field, and LLM-extracted outbound names. Used to (1) block them at resolution,
// (2) reject them in the validator's deterministic gate, and (3) hide any already-stored
// ones from the prospect lists. Conservative: real multi-word names (Bank of America,
// Palantir Technologies) pass; sentences, handles, and funding blurbs do not.
const JUNK_PHRASE = /\b(back(ed)? by|funded by|funding by|we are|we're|i am|i'm|open to|available for|aka|formerly|ex-)\b/i;
const SENTENCEY = /\b(is the|is a|is an|are the|helps|builds|provides|making|powered by|operational ai)\b/i;
// Person-bio / handle words that denote an individual, not a company ("Lazy IITian",
// a "freelancer" bio). Kept tight to words that are almost never real brand names.
const PERSON_HANDLE = /\b(iitian|nitian|hustler|evangelist|freelancer|solopreneur|indie\s?dev)\b/i;
export function looksLikeJunkCompany(name: string): boolean {
  const s = (name || "").trim();
  if (!s) return true;
  if (s.length < 2 || s.length > 42) return true;          // empty, or a sentence/bio, not a name
  if (/[#\[\]{}<>]/.test(s)) return true;                  // handles, taglines, brackets ("CHEERS.FAN #1")
  if (/\blocalhost\b/i.test(s)) return true;
  if (/^https?:\/\//i.test(s) || /^www\./i.test(s)) return true; // a URL, not a company name
  if (/^[\d\s.,%+&/-]+$/.test(s)) return true;             // pure numbers / punctuation ("42", "[ localhost ]")
  if (JUNK_PHRASE.test(s)) return true;                    // "Back by Sequoia Capital ..."
  if (SENTENCEY.test(s)) return true;                      // "... is the operational AI"
  if (PERSON_HANDLE.test(s)) return true;                  // "Lazy IITian", freelancer bios, not a company
  if (/\s\+\s/.test(s)) return true;                       // "X + Y" = two entities concatenated at resolution
  if (/\s+dev$/i.test(s)) return true;                     // "labs21 dev" = a GitHub handle, not a company name
  if (/ & /.test(s) && /[a-z][A-Z]/.test(s)) return true;  // "AnoFox & SparrowBI" = mashed handles (camelCase sides); real "Johnson & Johnson" has no internal caps
  if (s.split(/\s+/).length > 6) return true;              // too many words = a phrase, not a name
  if (/^(contract|freelance|self|various|none|n\/a|tbd|unknown|company|customers?|developers?|engineers?|students?)\b/i.test(s)) return true;
  return false;
}

// The single source of truth for "this name is a school/university/research
// institution, not a B2B prospect". Used to (1) stop creating such accounts at
// resolution, (2) filter any already-stored ones out of the prospect lists, and
// (3) never resolve funding / write an analyst take for them. A student starring
// a repo from "Gatech" / "MIT" / an "X University" is not a buying signal.
export function isAcademicOrInstitution(name: string): boolean {
  const s = (name || "").trim();
  if (!s) return false;
  if (EDU_RE.test(s)) return true;                    // universities / institutes / well-known schools
  if (INDIA_EDU_RE.test(s)) return true;              // IIT / NIT / BITS / VIT ...
  if (INDIA_COLLEGE_ABBR_RE.test(s)) return true;     // "tkiet"-style lowercase college acronyms
  if (/^[A-Z]{2,6}\b/.test(s) && INDIA_COLLEGE_CITY_RE.test(s)) return true; // "[ACRONYM] [Indian city]"
  if (/\.edu(\b|\/|$)/i.test(s)) return true;         // a ".edu" anywhere = academic
  if (/(大学|大學|学院|學院|職業技術|职业技术)/.test(s)) return true; // CJK universities / colleges (e.g. 江苏理工学院)
  if (/\b(universidade|universidad|universit[eé]|universit[aà]|universität|politécnic|polytechnic)\b/i.test(s)) return true; // non-English universities
  return false;
}

const ENTITIES: Record<string, string> = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"',
  "&#x27;": "'", "&#39;": "'", "&#x2F;": "/", "&#47;": "/", "&nbsp;": " ",
};

export function stripHtml(html: string): string {
  return html
    .replace(/<a[^>]*href="([^"]*)"[^>]*>.*?<\/a>/gi, " $1 ") // keep link targets
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, (m) => ENTITIES[m.toLowerCase()] ?? " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

export function firstUrl(html: string): string | undefined {
  const m = html.match(/href="(https?:\/\/[^"]+)"/i);
  if (!m) return undefined;
  // skip ycombinator / mailto noise
  if (/ycombinator\.com|news\.ycombinator/i.test(m[1])) return undefined;
  return m[1];
}

const STOP = new Set([
  "the", "and", "for", "with", "you", "our", "are", "who", "will", "from", "that", "this",
  "have", "your", "all", "any", "can", "out", "use", "using", "work", "working", "team",
  "looking", "hiring", "remote", "onsite", "engineer", "engineers", "engineering", "developer",
  "developers", "role", "roles", "job", "jobs", "full", "time", "fulltime", "senior", "staff",
  "lead", "principal", "experience", "years", "company", "build", "building", "help", "join",
  "apply", "email", "contact", "more", "about", "into", "they", "their", "what", "when", "want",
]);

// Tokenize free text into meaningful lowercase words (for ICP-drift detection).
export function significantTokens(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9+#. ]/g, " ")
        .split(/\s+/)
        .map((w) => w.replace(/^[.]+|[.]+$/g, ""))
        .filter((w) => w.length >= 4 && w.length <= 24 && !STOP.has(w) && !/^\d+$/.test(w)),
    ),
  );
}

// Which ICP keywords appear in the text (case-insensitive, whole-token-ish).
export function matchKeywords(text: string, keywords: string[]): string[] {
  const lower = text.toLowerCase();
  const out: string[] = [];
  for (const kw of keywords) {
    const k = kw.trim().toLowerCase();
    if (!k) continue;
    // word-boundary-ish match; allow multi-word keywords as substrings
    const re = new RegExp(`(^|[^a-z0-9])${escapeRe(k)}([^a-z0-9]|$)`, "i");
    if (re.test(lower)) out.push(kw.trim());
  }
  return out;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function summarize(text: string, role?: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const lead = role && role.length < 80 ? role : clean.slice(0, 120);
  return lead.length > 140 ? lead.slice(0, 137) + "…" : lead;
}
