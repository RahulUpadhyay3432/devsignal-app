// /analyze — the read (the public front door, spec §7 Stage 0).
// One repo in, three screens: input → scan → read. The deep GTM report still
// exists, demoted one level down behind Home's GTM Health card (/report/new).

import type { Metadata } from "next";
import Link from "next/link";
import { RepoReadFlow } from "@/components/read/RepoReadFlow";
import { LogoTile } from "@/components/brand/LogoMark";

export const metadata: Metadata = {
  title: "Read your repo — DevSignal",
  description:
    "Drop your repo. See who's behind your stars, what's being said about you across dev communities, and the one move to make.",
};

export default function AnalyzePage() {
  return (
    <div className="theme-light" style={{ minHeight: "100vh", display: "flex", flexDirection: "column", backgroundColor: "var(--canvas)" }}>

      {/* Nav */}
      <nav style={{
        height: "48px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "0 24px",
        borderBottom: "1px solid var(--border-subtle)",
        backgroundColor: "rgba(255, 255, 255, 0.8)",
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
        position: "sticky",
        top: 0,
        zIndex: 10,
        flexShrink: 0,
      }}>
        <Link href="/" style={{
          fontFamily: "var(--font-geist-sans)",
          fontSize: "15px",
          fontWeight: 700,
          letterSpacing: "-0.02em",
          color: "var(--ink)",
          textDecoration: "none",
          display: "flex",
          alignItems: "center",
          gap: "9px",
        }}>
          <LogoTile size={30} radius={8} />
          DevSignal
        </Link>
        <Link href="/signal" style={{
          fontFamily: "var(--font-geist-sans)",
          fontSize: "13.5px",
          fontWeight: 500,
          color: "var(--ink-muted)",
          textDecoration: "none",
        }}>
          Sign in
        </Link>
      </nav>

      {/* Content — each surface (form / live canvas / scorecard) centers itself
          at its own width, so the report can breathe wider than the form. */}
      <main style={{
        flex: 1,
        padding: "48px 24px 80px",
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
      }}>
        <div style={{ width: "100%", marginTop: "24px" }}>
          <RepoReadFlow mode="public" />
        </div>
      </main>
    </div>
  );
}
