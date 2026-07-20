// Score normalization utilities
// Helper functions used by lib/scoring.ts to map raw values → 0-100 scores.

/**
 * Clamp a value between min and max.
 */
export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Linear interpolation: map rawValue in [inputMin, inputMax] → [0, 100].
 */
export function linearNormalize(
  rawValue: number,
  inputMin: number,
  inputMax: number
): number {
  if (inputMax <= inputMin) return 0;
  const normalized = (rawValue - inputMin) / (inputMax - inputMin);
  return clamp(normalized * 100, 0, 100);
}

/**
 * Logarithmic normalization — useful for counts that span orders of magnitude
 * (stars, downloads, question counts).
 * Maps log10(value + 1) to [0, 100] given an expected log10 max.
 */
export function logNormalize(value: number, logMax: number): number {
  if (value <= 0) return 0;
  const logVal = Math.log10(value + 1);
  return clamp((logVal / logMax) * 100, 0, 100);
}

/**
 * Threshold scoring: return the score for the first threshold that value satisfies.
 * thresholds = [{ min, score }, ...] sorted from highest min to lowest.
 * Falls through to defaultScore if none match.
 */
export function thresholdScore(
  value: number,
  thresholds: { min: number; score: number }[],
  defaultScore = 0
): number {
  for (const { min, score } of thresholds) {
    if (value >= min) return score;
  }
  return defaultScore;
}

/**
 * Weighted average of sub-scores.
 * weights and values must be equal length arrays.
 */
export function weightedAverage(
  values: number[],
  weights: number[]
): number {
  if (values.length !== weights.length || values.length === 0) return 0;
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  if (totalWeight === 0) return 0;
  const sum = values.reduce((acc, val, i) => acc + val * (weights[i] ?? 0), 0);
  return clamp(sum / totalWeight, 0, 100);
}

/**
 * Compute percentage change: (current - previous) / previous * 100.
 * Returns null if previous is 0 or null.
 */
export function pctChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / previous) * 100;
}
