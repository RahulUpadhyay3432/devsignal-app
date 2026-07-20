// /report/[id] — the GTM scorecard.
// Server shell: sets per-report metadata (for rich social previews),
// renders the client ReportView which fetches the data.

import type { Metadata } from "next";
import { ReportView } from "@/components/report/ReportView";
import { loadReport } from "@/lib/cache";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;

  let title = "GTM Scorecard · DevSignal";
  let description =
    "Cross-signal GTM scorecard: GitHub health, community buzz, content landscape, package adoption, search visibility.";

  try {
    const report = await loadReport(id);
    const data = report?.data as
      | { repoFullName?: string; score?: { composite?: number; grade?: string }; analysis?: { executiveSummary?: string } }
      | undefined;
    if (data) {
      const repo = data.repoFullName ?? "your DevTool";
      const score = data.score?.composite;
      const grade = data.score?.grade;
      title = score != null
        ? `${repo} scored ${score}/100 (${grade}) · DevSignal`
        : `${repo} · DevSignal GTM Scorecard`;
      description = data.analysis?.executiveSummary?.slice(0, 200) ?? description;
    }
  } catch {
    /* fall back to defaults */
  }

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "article",
      url: `/report/${id}`,
      siteName: "DevSignal",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}

export default async function ReportPage({ params }: Props) {
  const { id } = await params;
  return <ReportView reportId={id} />;
}
