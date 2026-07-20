// Shared companion strategy-card renderer.
// Extracted from app/companion/page.tsx so both the standalone "look up a company"
// page and the cockpit Companion funnel render the deep card identically.

import type { CompanionResult } from "@/lib/companion/types";

const MONO = "var(--font-geist-mono)";

export function StrategyCard({ result }: { result: CompanionResult }) {
  const card = result.card!;
  return (
    <div
      style={{
        border: "1px solid var(--border-subtle)",
        borderRadius: "var(--radius-2xl)",
        backgroundColor: "var(--surface-1)",
        padding: "24px",
        display: "flex",
        flexDirection: "column",
        gap: "20px",
      }}
    >
      <Section label="The signal">
        <Body>{card.signal}</Body>
      </Section>

      <Section label="Why it's a window">
        {/* The one accent — reserved for the insight. */}
        <p style={{ fontSize: "15px", color: "var(--primary)", margin: 0, lineHeight: 1.55, fontWeight: 500 }}>
          {card.window}
        </p>
      </Section>

      <Section label={`The precedent${result.precedentCompany ? ` · ${result.precedentCompany}` : ""}`}>
        <Body>{card.precedent}</Body>
      </Section>

      <Section label="Your move">
        <ol style={{ margin: 0, paddingLeft: "20px", display: "flex", flexDirection: "column", gap: "8px" }}>
          {card.moves.map((m, i) => (
            <li key={i} style={{ fontSize: "14px", color: "var(--ink)", lineHeight: 1.55 }}>
              {m}
            </li>
          ))}
        </ol>
      </Section>

      <Section label="The opening line">
        <p
          style={{
            fontSize: "14px",
            color: "var(--ink)",
            margin: 0,
            lineHeight: 1.6,
            fontStyle: "italic",
            paddingLeft: "12px",
            borderLeft: "2px solid var(--border-subtle)",
          }}
        >
          {card.openingLine}
        </p>
      </Section>

      <Section label="Why this works">
        <Body>{card.whyThisWorks}</Body>
      </Section>
    </div>
  );
}

export function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <SectionLabel>{label}</SectionLabel>
      <div style={{ marginTop: "8px" }}>{children}</div>
    </div>
  );
}

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <span
      style={{
        fontFamily: MONO,
        fontSize: "11px",
        fontWeight: 500,
        color: "var(--ink-subtle)",
      }}
    >
      {children}
    </span>
  );
}

export function Body({ children }: { children: React.ReactNode }) {
  return <p style={{ fontSize: "14px", color: "var(--ink)", margin: 0, lineHeight: 1.55 }}>{children}</p>;
}
