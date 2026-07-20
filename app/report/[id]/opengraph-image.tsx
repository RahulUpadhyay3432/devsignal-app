// Dynamic Open Graph image for shared report URLs.
// Next.js auto-injects this as <meta property="og:image"> for /report/[id].
// Renders the score + grade + repo so LinkedIn / X previews look sharp.

import { ImageResponse } from "next/og";
import { loadReport } from "@/lib/cache";

export const runtime = "nodejs"; // loadReport reads Supabase — needs node runtime
export const alt = "DevSignal GTM Scorecard";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

function gradeColor(grade: string): string {
  if (grade === "A+" || grade === "A") return "#22C55E";
  if (grade === "B") return "#3B82F6";
  if (grade === "C") return "#F59E0B";
  return "#EF4444";
}

const GRADE_LABEL: Record<string, string> = {
  "A+": "Dominant", A: "Strong", B: "Growing", C: "Emerging", D: "Nascent", F: "Invisible",
};

export default async function OgImage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  let repo = "your DevTool";
  let score: number | null = null;
  let grade = "—";
  try {
    const report = await loadReport(id);
    const data = report?.data as { repoFullName?: string; score?: { composite?: number; grade?: string } } | undefined;
    if (data) {
      repo = data.repoFullName ?? repo;
      score = data.score?.composite ?? null;
      grade = data.score?.grade ?? "—";
    }
  } catch { /* fall back to defaults */ }

  const color = gradeColor(grade);
  const label = GRADE_LABEL[grade] ?? "";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", flexDirection: "column",
          backgroundColor: "#0A0A0B", padding: "72px", justifyContent: "space-between",
          border: "1px solid #27272B",
        }}
      >
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", fontSize: 30, fontWeight: 600, color: "#FAFAFA", letterSpacing: "-0.02em" }}>
            DevSignal
          </div>
          <div style={{ display: "flex", fontSize: 22, color: "#71717A" }}>GTM Scorecard</div>
        </div>

        {/* Score block */}
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 30, color: "#A1A1AA", marginBottom: 8 }}>{repo}</div>
          <div style={{ display: "flex", alignItems: "flex-end" }}>
            <div style={{ display: "flex", fontSize: 220, fontWeight: 700, color, lineHeight: 1, letterSpacing: "-0.06em" }}>
              {score ?? "—"}
            </div>
            <div style={{ display: "flex", fontSize: 48, color: "#71717A", marginBottom: 36, marginLeft: 12 }}>/100</div>
            <div
              style={{
                display: "flex", alignItems: "center", marginLeft: 32, marginBottom: 40,
                height: 64, paddingLeft: 24, paddingRight: 24, borderRadius: 12,
                backgroundColor: `${color}22`, border: `2px solid ${color}55`,
                fontSize: 40, fontWeight: 700, color,
              }}
            >
              {grade}
            </div>
            {label ? (
              <div style={{ display: "flex", fontSize: 34, color: "#A1A1AA", marginBottom: 44, marginLeft: 24 }}>{label}</div>
            ) : null}
          </div>
        </div>

        {/* Footer */}
        <div style={{ display: "flex", color: "#52525B", fontSize: 22 }}>
          GitHub · Community · Content · Packages · Search — one cross-signal scorecard
        </div>
      </div>
    ),
    { ...size }
  );
}
