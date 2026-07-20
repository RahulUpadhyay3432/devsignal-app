// /report/new — the full GTM report generator (the deep, numeric scorecard).
// Demoted one level down from the public front door (spec §9.1): reached from
// Home's GTM Health card ("Run / refresh your scorecard", spec §7 Stage 6), not
// as the front door. The new read at /analyze is the front door now. Same engine
// as before — repo → /api/auto-detect → /api/analyze → ReportView.

import type { Metadata } from "next";
import Link from "next/link";
import { AnalyzeForm } from "@/components/input/AnalyzeForm";

export const metadata: Metadata = {
  title: "Full GTM report — DevSignal",
  description:
    "Generate the full GTM scorecard: GitHub health, community buzz, content landscape, package adoption, and search visibility, scored and ranked.",
};

export default function NewReportPage() {
  return (
    <div className="theme-light" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", backgroundColor: "var(--canvas)" }}>
      <nav style={{
        height: "48px", display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "0 24px", borderBottom: "0.5px solid var(--border)",
        backgroundColor: "rgba(255, 255, 255, 0.8)", backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)",
        position: "sticky", top: 0, zIndex: 10, flexShrink: 0,
      }}>
        <Link href="/signal" style={{
          fontFamily: "var(--font-geist-mono)", fontSize: "13px", fontWeight: 500, color: "var(--ink-muted)",
          textDecoration: "none", display: "flex", alignItems: "center", gap: "6px",
        }}>
          <span style={{ color: "var(--ink-subtle)", fontSize: "11px" }}>←</span>
          DevSignal
        </Link>
        <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)" }}>
          full GTM report
        </span>
      </nav>

      <main style={{ flex: 1, padding: "48px 24px 80px" }}>
        <AnalyzeForm />
      </main>
    </div>
  );
}
