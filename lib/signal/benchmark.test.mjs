// Run: node --test lib/signal/benchmark.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { buildDist, topPercent, batchNote } from "./benchmark.ts";

test("small-N: no percentile until there's enough data", () => {
  const few = buildDist([90, 80, 70, 60, 50]); // n = 5
  assert.equal(few.enough, false);
  assert.equal(topPercent(few, 90), null); // never claim a band off a handful
});

test("percentile band + small-N clamp (no misleading 'top 1%')", () => {
  const scores = Array.from({ length: 40 }, (_, i) => i * 2 + 10); // 40 spread scores
  const d = buildDist(scores);
  assert.equal(d.enough, true);
  const top = topPercent(d, Math.max(...scores)); // best of 40
  assert.ok(top >= 3 && top <= 5, `best-of-40 must be ~top 3% (clamped), got ${top}`);
  const mid = topPercent(d, scores[20]);
  assert.ok(mid >= 45 && mid <= 55, `mid score should sit mid-pack, got ${mid}`);
});

test("batch note fires only on a clear difference", () => {
  const d = buildDist(Array.from({ length: 50 }, () => 50)); // mean 50
  assert.equal(batchNote(d, [60, 60, 60]), "This batch scored higher than your typical scan.");
  assert.equal(batchNote(d, [40, 40, 40]), "This batch scored below your typical scan.");
  assert.equal(batchNote(d, [51, 50, 49]), null); // within margin
});
