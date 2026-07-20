// /signal — the Signal Scorer with memory.
// Find, score, and *remember* prospect accounts. Light / Attio product surface.

import type { Metadata } from "next";
import Link from "next/link";
import { SignalApp } from "@/components/signal/SignalApp";
import { ThemeToggle } from "@/components/signal/ThemeToggle";

export const metadata: Metadata = {
  title: "DevSignal",
  description:
    "Score prospect accounts from public buying signals. The scorer remembers every account, hides what you've actioned, and gets sharper each scan.",
};

export default function SignalPage() {
  return (
    <div className="theme-app" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", backgroundColor: "var(--canvas)" }}>
      <nav style={{
        height: "48px", display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "0 24px", borderBottom: "0.5px solid var(--border)",
        backgroundColor: "var(--nav-bg)", backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)",
        position: "sticky", top: 0, zIndex: 10, flexShrink: 0,
      }}>
        <Link href="/" style={{ display: "flex", alignItems: "center", gap: "6px", fontFamily: "var(--font-geist-mono)", fontSize: "13px", fontWeight: 500, color: "var(--ink-muted)", textDecoration: "none" }}>
          <span style={{ color: "var(--ink-subtle)", fontSize: "11px" }}>←</span>
          DevSignal
        </Link>
        <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
          <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)" }}>
            DevSignal · remembers you
          </span>
          <ThemeToggle />
        </div>
      </nav>

      <main style={{ flex: 1, padding: "48px 24px 80px" }}>
        <SignalApp />
      </main>
    </div>
  );
}
