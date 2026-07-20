// Instant skeleton on navigation to /analyze — mirrors the read's input screen
// (a single centered field), so there's no layout shift when the page renders.
import type { CSSProperties } from "react";

function Shimmer({ w = "100%", h, radius = 6 }: { w?: string | number; h: number; radius?: number }) {
  const style: CSSProperties = {
    width: w, height: h, borderRadius: radius,
    background: "linear-gradient(90deg, var(--surface-2) 0%, var(--surface-3) 50%, var(--surface-2) 100%)",
    backgroundSize: "200% 100%",
    animation: "shimmer 1500ms linear infinite",
  };
  return <div style={style} />;
}

export default function Loading() {
  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", backgroundColor: "var(--canvas)" }}>
      {/* Nav */}
      <nav style={{ height: "48px", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 24px", borderBottom: "0.5px solid var(--border)" }}>
        <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "13px", fontWeight: 500, color: "var(--ink-muted)" }}>← DevSignal</span>
        <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)" }}>free · no signup</span>
      </nav>

      <main style={{ flex: 1, display: "flex", justifyContent: "center", padding: "72px 24px 80px" }}>
        <div style={{ width: "100%", maxWidth: "576px", display: "flex", flexDirection: "column", gap: "22px" }}>
          {/* Headline (centered) */}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "12px" }}>
            <Shimmer w={360} h={30} radius={8} />
            <Shimmer w={440} h={16} />
            <Shimmer w={300} h={16} />
          </div>
          {/* Input field */}
          <Shimmer h={54} radius={10} />
          <div style={{ display: "flex", justifyContent: "center" }}>
            <Shimmer w={240} h={12} />
          </div>
        </div>
      </main>
    </div>
  );
}
