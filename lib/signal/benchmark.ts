// Benchmark context — turn a raw score into "where it sits". The dataset is
// every account the user has scored (already persisted in their memory, deduped
// by account id, so re-scans don't double-count). Per-user for now, since the
// product is single-user; a cross-user global benchmark is a later extension.
// This module is pure math — no storage, no discovery, no scoring weights.

export const BENCHMARK_MIN = 20; // accounts needed before percentiles are shown

export interface BenchmarkDist {
  n: number;        // accounts in the dataset
  enough: boolean;  // n >= BENCHMARK_MIN
  mean: number;
  sorted: number[]; // ascending scores
}

export function buildDist(scores: number[]): BenchmarkDist {
  const sorted = scores.filter((s) => Number.isFinite(s)).sort((a, b) => a - b);
  const n = sorted.length;
  const mean = n ? sorted.reduce((s, x) => s + x, 0) / n : 0;
  return { n, enough: n >= BENCHMARK_MIN, sorted, mean };
}

// The "top X%" band (1–99) for a score. Mid-rank percentile, then clamped so we
// never claim a finer band than the sample supports — e.g. the best of 40
// accounts reads "top 3%", not a misleading "top 1%".
export function topPercent(dist: BenchmarkDist, score: number): number | null {
  if (!dist.enough) return null;
  let below = 0;
  let equal = 0;
  for (const s of dist.sorted) {
    if (s < score) below++;
    else if (s === score) equal++;
  }
  const rank = (below + 0.5 * equal) / dist.n; // 0..1, higher = stronger
  const top = (1 - rank) * 100;
  const granularity = Math.ceil(100 / dist.n); // finest band N can support
  return Math.min(99, Math.max(granularity, Math.round(top)));
}

// One-line "this batch vs your typical scan" note for the digest. Conservative:
// the dataset includes this batch, so it only fires on a clear difference.
export function batchNote(dist: BenchmarkDist, batchScores: number[]): string | null {
  if (!dist.enough || batchScores.length < 3) return null;
  const batchMean = batchScores.reduce((s, x) => s + x, 0) / batchScores.length;
  const diff = batchMean - dist.mean;
  if (diff >= 4) return "This batch scored higher than your typical scan.";
  if (diff <= -4) return "This batch scored below your typical scan.";
  return null;
}
