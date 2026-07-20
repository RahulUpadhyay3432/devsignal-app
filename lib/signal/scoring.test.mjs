import test from "node:test";
import assert from "node:assert/strict";
import { scoreAccount, tierFor, scoreRubric, bandFromFitScore } from "./scoring.ts";

const acct = (over) => ({
  id: "x", name: "X", remote: false, source: "", tier: "new", evidence: [],
  postingId: "", summary: "", text: "", signals: [], families: [], matchedKeywords: [], ...over,
});
const ev = (kind, source) => ({ source, kind, label: "", detail: "", postingId: "", matchedKeywords: [] });

test("HN-only account = floor 26 + keywords, no evidence bonus", () => {
  const a = acct({ families: ["hiring", "keyword"], matchedKeywords: ["react", "go"], evidence: [ev("hiring", "hn-hiring")] });
  assert.equal(scoreAccount(a), 26 + 12 * 2); // 50 — unchanged from before PASS 2
});

test("lone star = engagement floor 92", () => {
  const a = acct({ families: ["engagement"], tier: "warm", evidence: [ev("engagement", "github-stars")] });
  assert.equal(scoreAccount(a), 92);
});

test("fork outranks star (intent strength)", () => {
  const star = acct({ families: ["engagement"], tier: "warm", evidence: [ev("engagement", "github-stars")] });
  const fork = acct({ families: ["engagement"], tier: "warm", evidence: [ev("engagement", "github-forks")] });
  assert.ok(scoreAccount(fork) > scoreAccount(star));
});

test("volume: several engineers outrank one", () => {
  const one = acct({ families: ["engagement"], tier: "warm", evidence: [ev("engagement", "github-stars")] });
  const many = acct({ families: ["engagement"], tier: "warm", evidence: [ev("engagement", "github-stars"), ev("engagement", "github-stars"), ev("engagement", "github-stars")] });
  assert.ok(scoreAccount(many) > scoreAccount(one));
});

test("triangulation: engaged AND hiring outranks engaged-only, capped at 100", () => {
  const engOnly = acct({ families: ["engagement"], tier: "warm", evidence: [ev("engagement", "github-stars")] });
  const both = acct({ families: ["engagement", "hiring"], tier: "warm", evidence: [ev("engagement", "github-stars"), ev("hiring", "hn-hiring")] });
  assert.ok(scoreAccount(both) > scoreAccount(engOnly));
  assert.ok(scoreAccount(both) <= 100);
});

// ─── the two-axis quadrant (tierFor) ─────────────────────────────────────────────
test("tierFor: the full quadrant", () => {
  // high signal + strong fit -> Act now (the ideal warm buyer, e.g. Air India forked + fits)
  assert.equal(tierFor({ signalScore: 92, fitScore: 80 }), "act");
  // high signal + WEAK fit -> Heating up, NOT watch. Under the old multiply weak capped at
  // 92*0.6=55 and every surface read it "Heating"; now it is one step down from act, not buried.
  assert.equal(tierFor({ signalScore: 92, fitScore: 45 }), "heating");
  // any signal + NO fit -> Watch (noise: a forker that will never buy)
  assert.equal(tierFor({ signalScore: 92, fitScore: 10 }), "watch");
  // mid signal + strong fit -> Heating up
  assert.equal(tierFor({ signalScore: 50, fitScore: 80 }), "heating");
  // low signal + strong fit -> Watch (the OUTBOUND target: ideal, but quiet)
  assert.equal(tierFor({ signalScore: 20, fitScore: 90 }), "watch");
});

test("tierFor: UNKNOWN fit is never penalized (bug 1)", () => {
  // fitScore null = we genuinely could not grade (no Serper key / LLM failure / thin evidence).
  // It must tier on SIGNAL alone, never get the old 0.6 haircut that buried real warm accounts.
  assert.equal(tierFor({ signalScore: 92, fitScore: null }), "act");
  assert.equal(tierFor({ signalScore: 50, fitScore: null }), "heating");
  // no fit info at all (predates the rubric, no band) -> also tier on signal alone
  assert.equal(tierFor({ signalScore: 92 }), "act");
});

test("tierFor: legacy accounts fall back to their band until re-graded", () => {
  assert.equal(tierFor({ signalScore: 92, fitBand: "strong" }), "act");
  assert.equal(tierFor({ signalScore: 92, fitBand: "none" }), "watch");
  assert.equal(tierFor({ signalScore: 92, fitBand: "weak" }), "heating");
});

test("tierFor: a definite band wins even when the numeric score is null (bug: none-fit forks read Act now)", () => {
  // The real data shape: graded to a qualitative band but the rubric produced no number.
  // A definite "none" is a real no-fit and must tier to Watch, not be treated as unknown.
  assert.equal(tierFor({ signalScore: 95, fitScore: null, fitBand: "none" }), "watch");
  assert.equal(tierFor({ signalScore: 92, fitScore: null, fitBand: "strong" }), "act");
  assert.equal(tierFor({ signalScore: 92, fitScore: null, fitBand: "weak" }), "heating");
  // truly unknown (no score AND no band) is still never penalized
  assert.equal(tierFor({ signalScore: 92, fitScore: null, fitBand: null }), "act");
});

// ─── the weighted rubric (scoreRubric) ───────────────────────────────────────────
const RUBRIC = {
  v: 1, updatedAt: "",
  dimensions: [
    { id: "frag", label: "System fragmentation", weight: 5, max: 3, detect: "" },
    { id: "resid", label: "Data residency", weight: 3, max: 3, detect: "" },
    { id: "entity", label: "Non-person entities", weight: 2, max: 2, detect: "" },
  ],
};

test("scoreRubric: empty rubric -> unknown, never a fabricated score", () => {
  assert.deepEqual(scoreRubric({}, null), { fitScore: null, fired: [] });
  assert.deepEqual(scoreRubric({ frag: { score: 3 } }, { v: 1, updatedAt: "", dimensions: [] }), { fitScore: null, fired: [] });
});

test("scoreRubric: weighted sum, normalised, fired sorted by score", () => {
  // possible = 3*5 + 3*3 + 2*2 = 28. earned = 3*5 + 1*3 + 0 = 18. 18/28 = 64%.
  const r = scoreRubric({ frag: { score: 3, why: "M&A history" }, resid: { score: 1, why: "fintech" }, entity: { score: 0 } }, RUBRIC);
  assert.equal(r.fitScore, 64);
  assert.equal(r.fired.length, 2);           // the 0-scored dimension does not fire
  assert.equal(r.fired[0].id, "frag");       // strongest first
  assert.equal(r.fired[0].why, "M&A history");
  assert.ok(bandFromFitScore(r.fitScore) === "strong"); // 64 >= 60
});

test("scoreRubric: scores clamp to each dimension's max, all-zero -> 0 + no fired", () => {
  const over = scoreRubric({ frag: { score: 99 }, resid: { score: 3 }, entity: { score: 2 } }, RUBRIC);
  assert.equal(over.fitScore, 100); // frag clamped to 3 -> full marks everywhere
  const none = scoreRubric({ frag: { score: 0 }, resid: { score: 0 }, entity: { score: 0 } }, RUBRIC);
  assert.equal(none.fitScore, 0);
  assert.equal(none.fired.length, 0);
});
