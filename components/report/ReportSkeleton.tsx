// Workspace-shaped report skeleton — mirrors the two-pane layout so the page
// shows its final shape instantly with no layout shift when data arrives.
// Pure CSS shimmer, no hooks → safe in both server (loading.tsx) and client.

import Link from "next/link";
import type { CSSProperties } from "react";

function Shimmer({ w = "100%", h, radius = 6, style }: { w?: string | number; h: number; radius?: number; style?: CSSProperties }) {
  return (
    <div
      style={{
        width: w, height: h, borderRadius: radius, flexShrink: 0,
        background: "linear-gradient(90deg, var(--surface-2) 0%, var(--surface-3) 50%, var(--surface-2) 100%)",
        backgroundSize: "200% 100%",
        animation: "shimmer 1500ms linear infinite",
        ...style,
      }}
    />
  );
}

export function ReportSkeleton() {
  return (
    <div className="theme-light" style={{ minHeight: "100vh", backgroundColor: "var(--canvas)" }}>
      {/* Nav */}
      <nav style={{
        height: "48px", display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "0 20px", borderBottom: "0.5px solid var(--border)",
        backgroundColor: "var(--surface-1)", position: "sticky", top: 0, zIndex: 10,
      }}>
        <Link href="/" style={{ display: "flex", alignItems: "center", gap: "6px", fontFamily: "var(--font-geist-mono)", fontSize: "13px", fontWeight: 500, color: "var(--ink-muted)", textDecoration: "none" }}>
          <span style={{ color: "var(--ink-subtle)", fontSize: "11px" }}>←</span>
          DevSignal
        </Link>
        <Shimmer w={84} h={16} radius={7} />
      </nav>

      <div style={{ display: "flex", height: "calc(100vh - 49px)", backgroundColor: "var(--surface-1)" }}>
        {/* Rail */}
        <aside style={{ width: "234px", flexShrink: 0, borderRight: "0.5px solid var(--border)", padding: "18px", display: "flex", flexDirection: "column", gap: "18px" }}>
          <Shimmer w={140} h={14} />
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <Shimmer w={86} h={34} radius={6} />
            <Shimmer w={70} h={12} />
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "16px", marginTop: "6px" }}>
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <Shimmer w={110} h={12} />
                  <Shimmer w={20} h={12} />
                </div>
                <Shimmer h={3} radius={2} />
              </div>
            ))}
          </div>
          <div style={{ flex: 1 }} />
          <Shimmer h={18} />
        </aside>

        {/* Main panel */}
        <main style={{ flex: 1, backgroundColor: "var(--canvas)", padding: "44px 52px", display: "flex", flexDirection: "column", gap: "30px" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            <Shimmer w={80} h={11} />
            <Shimmer w="62%" h={20} />
            <Shimmer w="44%" h={20} />
          </div>
          <div style={{ display: "flex", gap: "48px", alignItems: "center", flex: 1 }}>
            <Shimmer w={300} h={260} radius={999} style={{ flexShrink: 0 }} />
            <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "16px" }}>
              <Shimmer w={100} h={11} />
              <Shimmer h={14} />
              <Shimmer w="80%" h={14} />
              <Shimmer w="88%" h={14} />
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
