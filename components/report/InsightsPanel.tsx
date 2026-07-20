// InsightsPanel — LLM-generated cross-signal analysis section
// Renders the structured output of LLM Call 2 (CrossSignalAnalysis):
//   - Executive summary (already shown in ScoreCard, repeated here for context)
//   - Strengths list (with evidence + data points)
//   - Gaps list (with opportunity framing)
//   - Cross-signal insights (the "aha" moments — spec § 2 examples)
//   - README quality score + improvement checklist (from LLM Call 3)
//
// TODO: implement with collapsible strength/gap cards, insight pills

import type { CrossSignalAnalysis, ReadmeQuality } from "@/lib/types";

interface InsightsPanelProps {
  analysis: CrossSignalAnalysis;
  readmeQuality: ReadmeQuality;
}

export function InsightsPanel({ analysis, readmeQuality }: InsightsPanelProps) {
  return (
    <div className="space-y-6">
      {/* Cross-signal insights — the "aha" moments */}
      <section className="rounded-xl border bg-card p-6 space-y-4">
        <h2 className="text-xl font-semibold">Cross-Signal Insights</h2>
        <div className="space-y-3">
          {analysis.crossSignalInsights.map((insight, i) => (
            <div key={i} className="rounded-lg bg-muted/50 p-4 space-y-1">
              <p className="font-medium text-sm">{insight.insight}</p>
              <p className="text-sm text-muted-foreground">{insight.implication}</p>
              <div className="flex gap-1 mt-1">
                {insight.signals.map((s) => (
                  <span key={s} className="text-xs px-1.5 py-0.5 rounded-full bg-muted capitalize">{s}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Strengths */}
      <section className="rounded-xl border bg-card p-6 space-y-4">
        <h2 className="text-xl font-semibold text-green-600 dark:text-green-400">Strengths</h2>
        <div className="space-y-3">
          {analysis.strengths.map((s, i) => (
            <div key={i} className="space-y-1">
              <p className="font-medium text-sm">{s.title}</p>
              <p className="text-sm text-muted-foreground">{s.evidence}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Gaps */}
      <section className="rounded-xl border bg-card p-6 space-y-4">
        <h2 className="text-xl font-semibold text-orange-600 dark:text-orange-400">Gaps & Opportunities</h2>
        <div className="space-y-3">
          {analysis.gaps.map((g, i) => (
            <div key={i} className="space-y-1">
              <p className="font-medium text-sm">{g.title}</p>
              <p className="text-sm text-muted-foreground">{g.evidence}</p>
              <p className="text-sm text-blue-600 dark:text-blue-400">{g.opportunity}</p>
            </div>
          ))}
        </div>
      </section>

      {/* README Quality */}
      <section className="rounded-xl border bg-card p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold">README Quality</h2>
          <div className="text-3xl font-black tabular-nums">{readmeQuality.score}<span className="text-sm font-normal text-muted-foreground">/100</span></div>
        </div>
        {/* TODO: checklist of all README checks */}
        {readmeQuality.improvements.length > 0 && (
          <ul className="space-y-1 text-sm text-muted-foreground">
            {readmeQuality.improvements.map((imp, i) => (
              <li key={i} className="flex gap-2">
                <span className="text-orange-500 mt-0.5">→</span>
                {imp}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
