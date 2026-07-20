// Landing — app-first. Full-width sections with alternating backgrounds.
// Each section: full-viewport-width outer div (background bleeds to edges)
//               + inner INNER div (maxWidth 1320px, percentage-responsive padding).
// Leads with the DevSignal app (import & verify, the read + the move, the GTM
// agent, the whole cockpit, the memory moat), then the MCP server as one facet.
// No fabricated logos/metrics. Real-or-plausible sample output throughout. No em-dashes.

import Link from "next/link";
import type { Metadata } from "next";
import type { CSSProperties, ReactNode } from "react";
import { HeroSignal } from "@/components/landing/HeroSignal";
import { LogoMark, LogoTile } from "@/components/brand/LogoMark";

export const metadata: Metadata = {
  title: "DevSignal · the GTM companion that verifies and remembers",
  description:
    "The GTM companion that verifies every lead on real need, hands you the one move, and remembers what converts. Import and verify a list, read any account, run a GTM job. Works as an app, or as an MCP server for your agent.",
};

// ─── Design tokens ────────────────────────────────────────────────────────────

const MONO = "var(--font-geist-mono)";
const SANS = "var(--font-geist-sans)";
const DISPLAY = "var(--font-display), var(--font-geist-sans), sans-serif";

const DARK  = "#080C14";
const WHITE = "#FFFFFF";
const ALT   = "#F3F6FB";       // slightly more saturated blue-tint for contrast
const FOOTER = "#EEF2F8";
const CLAY  = "#C2410C";
const INK   = "#0D1117";
const MU    = "#4A5568";
const SU    = "#8898A8";
const BC    = "#DDE3EC";
const GOOD  = "#16A34A";

// Inner content wrapper — maxWidth 1320px, percentage-responsive padding.
const INNER: CSSProperties = {
  maxWidth: "1320px",
  margin: "0 auto",
  padding: "0 max(24px, 5vw)",
};

// Cards
const wCard: CSSProperties = {
  backgroundColor: WHITE,
  border: `1px solid ${BC}`,
  borderRadius: "14px",
};

const dCard: CSSProperties = {
  backgroundColor: "rgba(255,255,255,0.05)",
  border: "1px solid rgba(255,255,255,0.09)",
  borderRadius: "14px",
};

// Primary CTA — clay fill, shadow only (no border — avoids ghost-card)
const clayBtn: CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: "8px",
  backgroundColor: CLAY, color: "#fff", border: "none", borderRadius: "10px",
  fontFamily: SANS, fontWeight: 600, cursor: "pointer", textDecoration: "none",
  boxShadow: "0 4px 16px rgba(194,65,12,.32)",
};

// Outline button for dark sections
const outlineBtn: CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: "8px",
  backgroundColor: "transparent", color: "rgba(255,255,255,0.82)",
  border: "1px solid rgba(255,255,255,0.22)", borderRadius: "10px",
  fontFamily: SANS, fontWeight: 600, cursor: "pointer", textDecoration: "none",
};

const footerLink: CSSProperties = { fontSize: "13px", color: MU, textDecoration: "none", lineHeight: 1.5 };

const SOURCES   = ["GitHub", "Hacker News", "Reddit", "Hiring boards", "Funding news", "Code search"];
const PLATFORMS = ["Claude", "Cursor", "Windsurf", "Any MCP client"];
const TOOLS = [
  "verify_companies",
  "qualify_fit",
  "detect_signal",
  "find_buyers",
  "read_repo",
  "conversion_likelihood",
];

// The rest of the cockpit, shown as a bento so every surface is represented.
const FEATURES: { icon: string; title: string; body: string }[] = [
  {
    icon: "ph-envelope-simple",
    title: "Contact re-verify",
    body: "Re-check a CRM or Apollo export: which titles are not buyers, which companies do not fit, and which email domains accept mail. Honest about the ceiling, it confirms the domain, not a specific mailbox.",
  },
  {
    icon: "ph-chart-bar",
    title: "Pipeline dashboard",
    body: "Your whole pipeline, honestly: fit mix, intent tiers, the funnel, recurring themes, contact reachability. It does not guess industry, revenue, or headcount.",
  },
  {
    icon: "ph-book-open",
    title: "GTM playbook",
    body: "Diagnose your metrics (LTV:CAC, CAC payback, NRR, runway) with the classic traps flagged, plus a browsable library of GTM frameworks.",
  },
  {
    icon: "ph-address-book",
    title: "Customers & contacts",
    body: "Your won customers and the ones named on your own site, plus one real, nameable contact per account. Never a fabricated stakeholder.",
  },
  {
    icon: "ph-crosshair",
    title: "Competitor signals",
    body: "Track a rival: who adopts their OSS, the comparison threads, the problem-space discussions, and how to position against them.",
  },
  {
    icon: "ph-broadcast",
    title: "Signals feed",
    body: "One compound row per account, ranked by conviction: the forks, the hiring, the competitor moves, and the public triggers, stacked with a plain why-now.",
  },
  {
    icon: "ph-chat-circle",
    title: "Chat over your pipeline",
    body: "Ask who is warmest, what changed since last time, or how to approach an account. Answers cite the evidence, and threads persist.",
  },
  {
    icon: "ph-slack-logo",
    title: "Slack alerts",
    body: "A daily Slack ping when a tracked account heats up or a new signal lands. The one integration that is live today.",
  },
];

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function LandingPage() {
  return (
    <div className="theme-light" style={{ minHeight: "100vh", fontFamily: SANS, color: INK }}>

      {/* ══════════════════════════════════════════════════════════════════════
          SECTION 1 · DARK NAVY — Nav + Hero + Sources strip
      ══════════════════════════════════════════════════════════════════════ */}
      <div style={{ backgroundColor: DARK, position: "relative", overflow: "hidden" }}>

        {/* Faint engineering grid — masked so it fades, turning the side-margins
            into intentional atmosphere instead of empty space */}
        <div aria-hidden className="lp-grid-bg" style={{ position: "absolute", inset: 0, pointerEvents: "none" }} />

        {/* Ambient glow + a soft diagonal light ray */}
        <div aria-hidden style={{
          position: "absolute", inset: 0, pointerEvents: "none",
          background: [
            `radial-gradient(ellipse 1000px 680px at 82% 12%, rgba(99,102,241,0.26), transparent)`,
            `radial-gradient(ellipse 780px 620px at 2%  88%, rgba(194,65,12,0.22), transparent)`,
            `radial-gradient(ellipse 600px 420px at 60% 58%, rgba(99,102,241,0.08), transparent)`,
          ].join(", "),
        }} />
        <div aria-hidden style={{
          position: "absolute", inset: 0, pointerEvents: "none", opacity: 0.7,
          background: `linear-gradient(106deg, transparent 38%, rgba(255,255,255,0.05) 50%, transparent 62%)`,
        }} />

        <div style={{ ...INNER, position: "relative" }}>

          {/* ── Nav ──────────────────────────────────────────────────────── */}
          <nav style={{
            display: "flex", alignItems: "center", justifyContent: "space-between",
            padding: "24px 0",
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <LogoLight />
              <span style={{
                fontFamily: DISPLAY, fontWeight: 700, fontSize: "18px",
                letterSpacing: "-0.02em", color: "#fff",
              }}>
                DevSignal
              </span>
            </div>
            <div className="lp-nav-links">
              <a href="#features" className="lp-nav-links-secondary" style={{
                fontSize: "14px", color: "rgba(255,255,255,0.50)",
                fontWeight: 500, textDecoration: "none",
              }}>
                Features
              </a>
              <a href="#agents" className="lp-nav-links-secondary" style={{
                fontSize: "14px", color: "rgba(255,255,255,0.50)",
                fontWeight: 500, textDecoration: "none",
              }}>
                For agents
              </a>
              <Link href="/signal" className="lp-nav-links-secondary" style={{
                fontSize: "14px", color: "rgba(255,255,255,0.50)",
                fontWeight: 500, textDecoration: "none",
              }}>
                Sign in
              </Link>
              <Link href="/signal" style={{ ...clayBtn, padding: "9px 20px", fontSize: "14px" }}>
                Start free
              </Link>
            </div>
          </nav>

          {/* ── Hero ─────────────────────────────────────────────────────── */}
          <header className="lp-hero-inner">
            <div className="lp-hero-text">

              {/* Status pill */}
              <div style={{
                display: "inline-flex", alignItems: "center", gap: "9px",
                marginBottom: "28px", fontSize: "11px",
                fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase",
                color: "rgba(255,255,255,0.46)",
                border: "1px solid rgba(255,255,255,0.14)",
                backgroundColor: "rgba(255,255,255,0.03)",
                borderRadius: "999px", padding: "6px 14px",
              }}>
                <span style={{
                  width: "6px", height: "6px", borderRadius: "999px",
                  backgroundColor: CLAY, flexShrink: 0,
                  boxShadow: `0 0 8px ${CLAY}cc`,
                }} />
                The GTM companion that verifies and remembers
              </div>

              {/* H1 — the agent finds, DevSignal ("It") verifies + remembers. */}
              <h1 style={{
                fontFamily: DISPLAY,
                fontSize: "clamp(31px, 3vw, 42px)",
                fontWeight: 800,
                letterSpacing: "-0.028em",
                lineHeight: 1.16,
                margin: "0 0 22px",
                color: "#fff",
              }}>
                Your list is full of buyers.<br />
                DevSignal tells you which are{" "}
                <em style={{ color: CLAY, fontStyle: "italic" }}>real</em>,<br />
                and remembers what wins.
              </h1>

              {/* Subhead */}
              <p style={{
                fontFamily: SANS, fontSize: "17.5px",
                color: "rgba(255,255,255,0.56)", lineHeight: 1.65,
                maxWidth: "520px", margin: "0 0 10px",
              }}>
                Paste a list or start from a repo. DevSignal verifies every company on
                real need, hands you the one move, and learns from every outcome, so your
                next call is on the account most likely to convert.
              </p>

              {/* CTAs */}
              <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", margin: "32px 0 20px" }}>
                <Link href="/signal" style={{ ...clayBtn, padding: "14px 28px", fontSize: "15px" }}>
                  Start free
                </Link>
                <a href="#features" style={{ ...outlineBtn, padding: "14px 24px", fontSize: "15px" }}>
                  See what it does
                </a>
              </div>

              {/* Platform strip */}
              <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                <span style={{
                  fontSize: "10.5px",
                  color: "rgba(255,255,255,0.26)",
                  marginRight: "8px",
                }}>
                  App, or an MCP server in
                </span>
                {PLATFORMS.map((p, i) => (
                  <span key={p} style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <span style={{ fontSize: "13px", color: "rgba(255,255,255,0.46)", fontWeight: 500 }}>
                      {p}
                    </span>
                    {i < PLATFORMS.length - 1 && (
                      <span style={{ color: "rgba(255,255,255,0.16)" }}>·</span>
                    )}
                  </span>
                ))}
              </div>
            </div>

            {/* Hero artifact — grows to fill remaining width on wide viewports */}
            <div className="lp-hero-artifact">
              <HeroSignal />
            </div>
          </header>

          {/* ── Sources strip ────────────────────────────────────────────── */}
          <div style={{
            padding: "20px 0 28px",
            borderTop: "1px solid rgba(255,255,255,0.08)",
            display: "flex", alignItems: "center", flexWrap: "wrap", gap: "0",
          }}>
            <span style={{
              fontSize: "10.5px", fontWeight: 600,
              color: "rgba(255,255,255,0.24)", marginRight: "20px",
            }}>
              Grounded in
            </span>
            {SOURCES.map((s, i) => (
              <span key={s} style={{ display: "flex", alignItems: "center" }}>
                <span style={{ fontSize: "13px", color: "rgba(255,255,255,0.38)", fontWeight: 500 }}>
                  {s}
                </span>
                {i < SOURCES.length - 1 && (
                  <span style={{ color: "rgba(255,255,255,0.14)", margin: "0 14px" }}>·</span>
                )}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════
          SECTION 2 · WHITE — Proof stats + How it works
      ══════════════════════════════════════════════════════════════════════ */}
      <div style={{ backgroundColor: WHITE, padding: "72px 0 88px" }}>
        <div style={INNER}>

          {/* Proof strip — 4 bold stats */}
          <div className="lp-proof-grid" style={{ borderColor: BC, backgroundColor: BC }}>
            {[
              {
                stat: "real",
                unit: "need graded",
                desc: "Fit scored from public technographic evidence, not category guesses",
              },
              {
                stat: "dated",
                unit: "every claim",
                desc: "Every time-sensitive fact carries when it happened, or we say nothing",
              },
              {
                stat: "remembers",
                unit: "what converts",
                desc: "Learns from every won and lost outcome, pooled anonymously across customers",
              },
              {
                stat: "free",
                unit: "to start",
                desc: "No card. Use it as an app, or as an MCP server for your agent",
              },
            ].map((item) => (
              <div key={item.stat + item.unit} style={{ backgroundColor: WHITE, padding: "32px 28px" }}>
                <div style={{
                  fontFamily: DISPLAY, marginBottom: "8px",
                  display: "flex", alignItems: "baseline", gap: "8px", flexWrap: "wrap",
                }}>
                  <span style={{
                    fontSize: "30px", fontWeight: 800, color: INK,
                    letterSpacing: "-0.03em", lineHeight: 1,
                  }}>
                    {item.stat}
                  </span>
                  <span style={{ fontSize: "12.5px", fontWeight: 600, color: MU }}>
                    {item.unit}
                  </span>
                </div>
                <div style={{
                  fontSize: "11.5px", color: SU, lineHeight: 1.6,
                }}>
                  {item.desc}
                </div>
              </div>
            ))}
          </div>

          {/* How it works */}
          <div style={{ marginTop: "88px" }}>
            <div style={{ marginBottom: "48px", maxWidth: "680px" }}>
              <p style={{
                fontSize: "11px", fontWeight: 600,
                color: SU, margin: "0 0 16px",
              }}>
                How it works
              </p>
              <h2 style={{
                fontFamily: DISPLAY,
                fontSize: "clamp(28px, 3.2vw, 42px)",
                fontWeight: 800, letterSpacing: "-0.03em",
                margin: 0, lineHeight: 1.07, textWrap: "balance", color: INK,
              }}>
                From a noisy list to the one move, in three steps
              </h2>
            </div>
            <div className="lp-how-grid">
              {[
                {
                  n: "01",
                  title: "Bring a list, or a repo",
                  body: "Paste companies, a CSV, or an Apollo/ZoomInfo/CRM export. Or drop a GitHub repo and DevSignal reads the real companies behind the stars. No CRM connection, no setup.",
                },
                {
                  n: "02",
                  title: "It verifies, grades, and dates",
                  body: "Every company checked for real, graded on real need from public evidence, with the one dated timing signal found or an honest nothing. Junk dropped with a cited reason.",
                },
                {
                  n: "03",
                  title: "Act, and it remembers",
                  body: "You get the verified buyers, the one move for each, and the message drafted. Mark what converts, and the next read is sharper.",
                },
              ].map((step) => (
                <div key={step.n} style={{ borderTop: `3px solid ${BC}`, paddingTop: "28px" }}>
                  <div style={{
                    fontSize: "28px", fontWeight: 700,
                    color: CLAY, marginBottom: "18px", letterSpacing: "-0.02em",
                  }}>
                    {step.n}
                  </div>
                  <h3 style={{
                    fontFamily: DISPLAY,
                    fontSize: "clamp(18px, 1.8vw, 22px)",
                    fontWeight: 700, letterSpacing: "-0.025em",
                    margin: "0 0 12px", lineHeight: 1.2, color: INK,
                  }}>
                    {step.title}
                  </h3>
                  <p style={{ fontFamily: SANS, fontSize: "14px", color: MU, lineHeight: 1.7, margin: 0 }}>
                    {step.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════
          SECTION 3 · ALT (dot-grid) — Import & verify (the flagship)
      ══════════════════════════════════════════════════════════════════════ */}
      <div
        id="features"
        className="lp-dot-bg"
        style={{ backgroundColor: ALT, padding: "88px 0" }}
      >
        <div style={INNER}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "64px", alignItems: "flex-start" }}>

            {/* Left: copy */}
            <div style={{ flex: "1 1 340px", minWidth: 0, maxWidth: "500px" }}>
              <ToolTag name="Import & verify" />
              <h2 style={{
                fontFamily: DISPLAY,
                fontSize: "clamp(30px, 3.8vw, 52px)",
                fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.05,
                margin: "20px 0 18px", textWrap: "balance", color: INK,
              }}>
                Paste your list. See what is real before you spend a call.
              </h2>
              <p style={{ fontSize: "16px", color: MU, lineHeight: 1.7, margin: "0 0 18px" }}>
                Bring a scraped list, a CSV, or an Apollo/ZoomInfo/CRM export. DevSignal reads it,
                drops the junk (universities, OSS repos, no-fit companies) each with a cited reason,
                then grades who actually needs you and dates the timing signal. The receipt leads
                with what it killed, and the outreach you would have wasted.
              </p>
              <p style={{ fontSize: "12.5px", color: SU, lineHeight: 1.65, margin: 0 }}>
                Toggle to Contacts and the same flow re-verifies an exported contact list: buyer
                titles, company fit, and whether the email domain accepts mail.
              </p>
            </div>

            {/* Right: receipt card */}
            <div style={{ flex: "1 1 360px", minWidth: 0 }}>
              <Receipt head="import · 5 companies">
                <RLine arrow value="dropped" tone="bad">Georgia Tech</RLine>
                <RDot>academic institution, not a company</RDot>
                <RLine arrow value="dropped" tone="bad">lodash</RLine>
                <RDot>OSS library, no company behind it</RDot>
                <RLine arrow value="dropped" tone="bad">the community</RLine>
                <RDot>generic term, cannot be qualified</RDot>
                <div style={{ height: "1px", backgroundColor: BC, margin: "6px 0" }} />
                <RLine arrow value="verified" tone="good">Coinbase</RLine>
                <RDot>data-intensive, fits the ICP, funded Jun 4 2026</RDot>
                <RLine arrow value="verified" tone="good">Stripe</RLine>
                <RDot>processing scale creates a real lakehouse need</RDot>
                <div style={{ height: "1px", backgroundColor: BC, margin: "6px 0" }} />
                <div style={{ fontSize: "12px", color: CLAY, fontWeight: 700, paddingTop: "2px" }}>
                  2 real buyers · 60% of the list was noise
                </div>
              </Receipt>
            </div>
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════
          SECTION 4 · WHITE — The account read + the move (the deep-dive)
      ══════════════════════════════════════════════════════════════════════ */}
      <div style={{ backgroundColor: WHITE, padding: "88px 0" }}>
        <div style={INNER}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "64px", alignItems: "flex-start" }}>

            {/* Left: copy */}
            <div style={{ flex: "1 1 340px", minWidth: 0, maxWidth: "500px" }}>
              <ToolTag name="The read" />
              <h2 style={{
                fontFamily: DISPLAY,
                fontSize: "clamp(30px, 3.8vw, 52px)",
                fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.05,
                margin: "20px 0 18px", textWrap: "balance", color: INK,
              }}>
                Every account, read for you. And the one move to make.
              </h2>
              <p style={{ fontSize: "16px", color: MU, lineHeight: 1.7, margin: "0 0 18px" }}>
                Open any account and DevSignal shows the read: why they fit with cited reasons, the
                score and exactly how it was computed, a dated activity timeline, and the play that
                worked for a similar company. Then the one move, with the message drafted and the
                warmest person to send it to.
              </p>
              <p style={{ fontSize: "12.5px", color: SU, lineHeight: 1.65, margin: 0 }}>
                A thin account gets an honest hold, not a fabricated draft. One click prints the
                whole thing as a one-pager.
              </p>
            </div>

            {/* Right: receipt */}
            <div style={{ flex: "1 1 360px", minWidth: 0 }}>
              <Receipt head="read · LendingKart">
                <RLine arrow value="strong fit" tone="good">why they fit</RLine>
                <RDot>B2B fintech, 1M+ loan disbursals, real data scale</RDot>
                <RLine label="why now" value="hiring data engineers" />
                <RLine label="the move" value="lead on lakehouse cost" tone="accent" />
                <RLine label="reach" value="warmest engineer + draft" />
                <div style={{ height: "1px", backgroundColor: BC, margin: "6px 0" }} />
                <RDot>the score, and exactly how it was computed</RDot>
                <RDot>a dated timeline, and a play that worked for a peer</RDot>
              </Receipt>
            </div>
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════
          SECTION 5 · ALT (dot-grid) — The GTM agent
      ══════════════════════════════════════════════════════════════════════ */}
      <div className="lp-dot-bg" style={{ backgroundColor: ALT, padding: "88px 0" }}>
        <div style={INNER}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "64px", alignItems: "flex-start" }}>

            {/* Left: copy */}
            <div style={{ flex: "1 1 340px", minWidth: 0, maxWidth: "500px" }}>
              <ToolTag name="GTM agent" />
              <h2 style={{
                fontFamily: DISPLAY,
                fontSize: "clamp(30px, 3.8vw, 52px)",
                fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.05,
                margin: "20px 0 18px", textWrap: "balance", color: INK,
              }}>
                Give it a GTM job. It runs verified tools and hands back a receipt.
              </h2>
              <p style={{ fontSize: "16px", color: MU, lineHeight: 1.7, margin: "0 0 18px" }}>
                Tell it what you want in plain words, or pick a saved job: vet a list, research an
                account, find buyers, re-verify your pipeline, position against a rival. It plans the
                steps, you confirm, then it runs the same verified engine.
              </p>
              <p style={{ fontSize: "12.5px", color: SU, lineHeight: 1.65, margin: 0 }}>
                It never free-roams. Every step is grounded, so a hallucinated name gets killed with
                a reason instead of landing in your pipeline.
              </p>
            </div>

            {/* Right: receipt */}
            <div style={{ flex: "1 1 360px", minWidth: 0 }}>
              <Receipt head="agent · vet and rank a list">
                <RLine label="plan" value="verify → fit → signal → predict" />
                <div style={{ height: "1px", backgroundColor: BC, margin: "6px 0" }} />
                <RLine arrow value="12 verified" tone="good">real buyers</RLine>
                <RDot>graded on real need, dated signal, conversion odds</RDot>
                <RLine arrow value="28 dropped" tone="bad">filtered out</RLine>
                <RDot>9 no fit, 11 not a company, 8 academic or OSS</RDot>
                <div style={{ height: "1px", backgroundColor: BC, margin: "6px 0" }} />
                <div style={{ fontSize: "12px", color: CLAY, fontWeight: 700, paddingTop: "2px" }}>
                  70% of the list would have been wasted outreach
                </div>
              </Receipt>
            </div>
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════
          SECTION 6 · WHITE — The rest of the cockpit (bento)
      ══════════════════════════════════════════════════════════════════════ */}
      <div style={{ backgroundColor: WHITE, padding: "88px 0" }}>
        <div style={INNER}>
          <div style={{ marginBottom: "44px", maxWidth: "680px" }}>
            <p style={{ fontSize: "11px", fontWeight: 600, color: SU, margin: "0 0 16px" }}>
              The whole cockpit
            </p>
            <h2 style={{
              fontFamily: DISPLAY,
              fontSize: "clamp(28px, 3.2vw, 42px)",
              fontWeight: 800, letterSpacing: "-0.03em",
              margin: 0, lineHeight: 1.07, textWrap: "balance", color: INK,
            }}>
              Everything you need to run the motion, in one place
            </h2>
          </div>

          <div style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))",
            gap: "20px",
          }}>
            {FEATURES.map((f) => (
              <FeatureCard key={f.title} icon={f.icon} title={f.title} body={f.body} />
            ))}
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════
          SECTION 7 · ALT (dot-grid) — The memory moat
      ══════════════════════════════════════════════════════════════════════ */}
      <div className="lp-dot-bg" style={{ backgroundColor: ALT, padding: "88px 0" }}>
        <div style={INNER}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "64px", alignItems: "flex-start" }}>

            {/* Left: copy */}
            <div style={{ flex: "1 1 340px", minWidth: 0, maxWidth: "500px" }}>
              <ToolTag name="The moat" />
              <h2 style={{
                fontFamily: DISPLAY,
                fontSize: "clamp(30px, 3.8vw, 52px)",
                fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.05,
                margin: "20px 0 18px", textWrap: "balance", color: INK,
              }}>
                It remembers what actually converts
              </h2>
              <p style={{ fontSize: "16px", color: MU, lineHeight: 1.7, margin: "0 0 16px", maxWidth: "480px" }}>
                Every won and lost outcome sharpens the next read, pooled and anonymised across
                customers. No public source has this. No stateless agent session can build it.
              </p>
              <p style={{ fontSize: "16px", color: MU, lineHeight: 1.7, margin: "0 0 16px", maxWidth: "480px" }}>
                A bigger scraped database goes stale the day the data is wrong. A record of what
                actually closed only gets sharper.
              </p>
              <p style={{ fontSize: "12.5px", color: SU, lineHeight: 1.65, margin: 0, maxWidth: "460px" }}>
                It starts as an honest heuristic from fit and conviction, and turns into real rates
                once your outcomes fill the pool. It always shows the sample size behind the number.
              </p>
            </div>

            {/* Right: receipt */}
            <div style={{ flex: "1 1 360px", minWidth: 0 }}>
              <Receipt head="conversion likelihood">
                <RLine arrow value="high" tone="good">likelihood</RLine>
                <RLine label="fit"        value="strong" />
                <RLine label="signals"    value="funded, hiring, launched" />
                <RLine label="conviction" value="high" />
                <div style={{ height: "1px", backgroundColor: BC, margin: "6px 0" }} />
                <RDot>learned from real won and lost outcomes</RDot>
                <RDot>pooled across customers, never your company names</RDot>
                <RDot>honest heuristic until the pool fills, sample size always shown</RDot>
              </Receipt>
            </div>
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════
          SECTION 8 · DARK NAVY — Also an MCP server (the 6 tools, condensed)
      ══════════════════════════════════════════════════════════════════════ */}
      <div id="agents" style={{ backgroundColor: DARK, padding: "88px 0", position: "relative", overflow: "hidden" }}>
        <div aria-hidden className="lp-grid-bg" style={{ position: "absolute", inset: 0, pointerEvents: "none" }} />
        <div aria-hidden style={{
          position: "absolute", inset: 0, pointerEvents: "none",
          background: [
            `radial-gradient(ellipse 850px 520px at 72% 38%, rgba(99,102,241,0.20), transparent)`,
            `radial-gradient(ellipse 560px 420px at 8% 82%, rgba(194,65,12,0.18), transparent)`,
          ].join(", "),
        }} />
        <div style={{ ...INNER, position: "relative" }}>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "64px", alignItems: "flex-start" }}>

            {/* Left: the plain pitch */}
            <div style={{ flex: "1 1 360px", minWidth: 0 }}>
              <p style={{
                fontSize: "11px", fontWeight: 600,
                color: "rgba(255,255,255,0.34)", margin: "0 0 20px",
              }}>
                For agents
              </p>
              <h2 style={{
                fontFamily: DISPLAY,
                fontSize: "clamp(28px, 3.4vw, 42px)",
                fontWeight: 800, letterSpacing: "-0.03em",
                margin: "0 0 18px", lineHeight: 1.1, color: "#fff",
              }}>
                Prefer to work in your agent?<br />
                It is also an <span style={{ color: CLAY }}>MCP server</span>.
              </h2>
              <p style={{
                fontSize: "16px", color: "rgba(255,255,255,0.55)",
                lineHeight: 1.7, margin: "0 0 26px", maxWidth: "470px",
              }}>
                The same verification engine installs as an MCP server, the standard way to give an
                AI agent new tools. Claude, Cursor, or any MCP client can call its six tools while it
                works, so it stops guessing and starts checking. And when an agent researches
                companies through your tools, that demand is yours to see, captured from your own key,
                never scraped. The engine and your keys stay on our side.
              </p>

              {/* Tools list */}
              <p style={{
                fontSize: "10.5px", fontWeight: 600,
                color: "rgba(255,255,255,0.32)", margin: "0 0 14px",
              }}>
                The six tools your agent gets
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "11px 22px", marginBottom: "30px" }}>
                {TOOLS.map((t) => (
                  <div key={t} style={{ display: "flex", alignItems: "center", gap: "9px" }}>
                    <span style={{
                      width: "5px", height: "5px", borderRadius: "50%",
                      backgroundColor: CLAY, flexShrink: 0,
                    }} />
                    <span style={{ fontSize: "13px", color: "rgba(255,255,255,0.76)", fontFamily: MONO }}>
                      {t}
                    </span>
                  </div>
                ))}
              </div>

              <Link href="/signal" style={{ ...clayBtn, padding: "12px 22px", fontSize: "15px" }}>
                Start free{" "}
                <i className="ph ph-arrow-right" style={{ fontSize: "14px" }} aria-hidden="true" />
              </Link>
            </div>

            {/* Right: how it works + the one config block (collapsed) */}
            <div style={{ flex: "1 1 380px", minWidth: 0 }}>
              <p style={{
                fontSize: "10.5px", fontWeight: 600,
                color: "rgba(255,255,255,0.34)", margin: "0 0 22px",
              }}>
                How it works
              </p>

              <div style={{ display: "flex", flexDirection: "column", gap: "18px", marginBottom: "28px" }}>
                {[
                  "Paste one config block into your agent's MCP settings.",
                  "Drop in your DevSignal key.",
                  "Your agent calls the tools automatically as it works.",
                ].map((step, i) => (
                  <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: "14px" }}>
                    <span style={{
                      flexShrink: 0, width: "26px", height: "26px", borderRadius: "50%",
                      border: `1px solid ${CLAY}`, color: CLAY,
                      display: "flex", alignItems: "center", justifyContent: "center",
                      fontSize: "12px", fontWeight: 700,
                    }}>
                      {i + 1}
                    </span>
                    <span style={{ fontSize: "15px", color: "rgba(255,255,255,0.74)", lineHeight: 1.5, paddingTop: "3px" }}>
                      {step}
                    </span>
                  </div>
                ))}
              </div>

              {/* Collapsible config — native details, no JS */}
              <details className="lp-details" style={{ ...dCard, padding: 0, marginBottom: "20px" }}>
                <summary style={{
                  display: "flex", alignItems: "center", justifyContent: "space-between",
                  padding: "13px 18px",
                }}>
                  <span style={{
                    fontSize: "12px", color: "rgba(255,255,255,0.72)",
                    display: "flex", alignItems: "center", gap: "9px",
                  }}>
                    <i className="ph-fill ph-code" style={{ fontSize: "13px", color: CLAY }} aria-hidden="true" />
                    See the .mcp.json config
                  </span>
                  <i className="ph ph-caret-down lp-caret" style={{ fontSize: "13px", color: "rgba(255,255,255,0.4)" }} aria-hidden="true" />
                </summary>
                <div style={{ padding: "0 18px 18px" }}>
                  <p style={{ fontSize: "11px", color: "rgba(255,255,255,0.4)", margin: "0 0 12px" }}>
                    The whole install, one block:
                  </p>
                  <pre style={{
                    margin: 0, fontFamily: MONO, fontSize: "12px",
                    color: "rgba(255,255,255,0.74)", lineHeight: 1.8,
                    whiteSpace: "pre-wrap", wordBreak: "break-all",
                  }}>{`{
  "mcpServers": {
    "devsignal": {
      "command": "node",
      "args": ["./devsignal/index.js"],
      "env": {
        "DEVSIGNAL_URL": "https://devsignal-rho.vercel.app",
        "MCP_API_KEY": "your-key"
      }
    }
  }
}`}</pre>
                </div>
              </details>

              {/* Trust points */}
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                {[
                  { icon: "ph-shield-check", text: "Public signals only, no contact scraping" },
                  { icon: "ph-lock-simple",  text: "Your prospect list stays yours" },
                  { icon: "ph-plug",         text: "Bearer-key auth, no per-user session" },
                ].map((item) => (
                  <div key={item.text} style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    <i
                      className={`ph-fill ${item.icon}`}
                      style={{ fontSize: "14px", color: CLAY, flexShrink: 0 }}
                      aria-hidden="true"
                    />
                    <span style={{
                      fontSize: "12px",
                      color: "rgba(255,255,255,0.44)",
                    }}>
                      {item.text}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════
          SECTION 9 · WHITE — Trust band + Closing CTA card
      ══════════════════════════════════════════════════════════════════════ */}
      <div style={{ backgroundColor: WHITE, padding: "64px 0 80px" }}>
        <div style={INNER}>

          {/* Trust band */}
          <div style={{
            display: "flex", flexWrap: "wrap", alignItems: "center",
            justifyContent: "center", gap: "10px 40px",
            padding: "28px 32px", borderRadius: "14px",
            backgroundColor: ALT, border: `1px solid ${BC}`,
            marginBottom: "56px",
          }}>
            {[
              { icon: "ph-shield-check",            text: "Public signals only" },
              { icon: "ph-lock-simple",             text: "Your list stays yours" },
              { icon: "ph-plug",                    text: "App or any MCP agent" },
              { icon: "ph-arrow-counter-clockwise", text: "Free to start, no card" },
            ].map((item) => (
              <div key={item.text} style={{
                display: "flex", alignItems: "center", gap: "8px",
                fontSize: "12px", color: MU,
              }}>
                <i
                  className={`ph-fill ${item.icon}`}
                  style={{ fontSize: "14px", color: SU, flexShrink: 0 }}
                  aria-hidden="true"
                />
                {item.text}
              </div>
            ))}
          </div>

          {/* Closing CTA — dark card */}
          <section style={{
            padding: "80px 52px",
            backgroundColor: DARK,
            borderRadius: "20px",
            textAlign: "center",
            position: "relative",
            overflow: "hidden",
          }}>
            <div aria-hidden style={{
              position: "absolute", inset: 0, pointerEvents: "none",
              background: [
                `radial-gradient(ellipse 800px 500px at 50% 70%, rgba(194,65,12,0.22), transparent)`,
                `radial-gradient(ellipse 600px 400px at 20% 20%, rgba(99,102,241,0.10), transparent)`,
              ].join(", "),
            }} />
            <div style={{ position: "relative" }}>
              <h2 style={{
                fontFamily: DISPLAY,
                fontSize: "clamp(30px, 4.5vw, 54px)",
                fontWeight: 800, letterSpacing: "-0.03em",
                color: "#fff", margin: "0 0 16px", lineHeight: 1.03, textWrap: "balance",
              }}>
                Stop guessing which buyers are real.
              </h2>
              <p style={{
                fontSize: "17px", color: "rgba(255,255,255,0.50)",
                lineHeight: 1.7, maxWidth: "480px", margin: "0 auto 36px",
              }}>
                A GTM companion that knows your company, verifies every lead on real need,
                and remembers what wins. Free to start, as an app or an MCP server.
              </p>
              <div style={{ display: "flex", gap: "14px", justifyContent: "center", flexWrap: "wrap" }}>
                <Link href="/signal" style={{ ...clayBtn, padding: "15px 30px", fontSize: "16px" }}>
                  Start free
                </Link>
                <a href="#agents" style={{ ...outlineBtn, padding: "15px 26px", fontSize: "16px" }}>
                  See the MCP server
                </a>
              </div>
            </div>
          </section>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════
          FOOTER
      ══════════════════════════════════════════════════════════════════════ */}
      <div style={{ backgroundColor: FOOTER, borderTop: `1px solid ${BC}` }}>
        <div style={{ ...INNER, paddingTop: "52px", paddingBottom: "44px" }}>
          <div style={{
            display: "flex", flexWrap: "wrap",
            justifyContent: "space-between", gap: "36px", marginBottom: "36px",
          }}>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", marginBottom: "12px" }}>
                <Logo size={32} />
                <span style={{
                  fontFamily: DISPLAY, fontWeight: 700, fontSize: "16px",
                  letterSpacing: "-0.02em", color: INK,
                }}>
                  DevSignal
                </span>
              </div>
              <p style={{
                fontSize: "12px", color: MU,
                lineHeight: 1.65, maxWidth: "270px", margin: 0,
              }}>
                The GTM companion that verifies and remembers. Fit-graded, cited, dated.
              </p>
            </div>
            <div style={{ display: "flex", gap: "56px", flexWrap: "wrap" }}>
              <div>
                <div style={{
                  fontSize: "10px", fontWeight: 700,
                  color: SU,
                  marginBottom: "14px",
                }}>
                  Product
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <a href="#features" style={footerLink}>Features</a>
                  <a href="#agents"  style={footerLink}>For agents</a>
                  <Link href="/analyze" style={footerLink}>Sample read</Link>
                </div>
              </div>
              <div>
                <div style={{
                  fontSize: "10px", fontWeight: 700,
                  color: SU,
                  marginBottom: "14px",
                }}>
                  Account
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <Link href="/signal" style={footerLink}>Sign in</Link>
                  <Link href="/signal" style={footerLink}>Start free</Link>
                </div>
              </div>
            </div>
          </div>
          <div style={{
            borderTop: `1px solid ${BC}`, paddingTop: "22px",
            display: "flex", alignItems: "center",
            justifyContent: "space-between", flexWrap: "wrap", gap: "12px",
          }}>
            <span style={{ fontSize: "12.5px", color: SU }}>
              © 2026 DevSignal. Reads public signals only.
            </span>
            <span style={{ fontSize: "11px", color: SU }}>
              App + MCP server
            </span>
          </div>
        </div>
      </div>

    </div>
  );
}

// ─── Section components ───────────────────────────────────────────────────────

function ToolTag({ name }: { name: string }) {
  return (
    <div style={{
      display: "inline-flex", alignItems: "center", gap: "8px",
      fontSize: "12px", fontWeight: 600,
      color: CLAY, backgroundColor: `${CLAY}12`,
      border: `1px solid ${CLAY}30`,
      borderRadius: "6px", padding: "5px 12px",
    }}>
      <i className="ph-fill ph-diamond" style={{ fontSize: "9px" }} aria-hidden="true" />
      {name}
    </div>
  );
}

function FeatureCard({ icon, title, body }: { icon: string; title: string; body: string }) {
  return (
    <div style={{ ...wCard, padding: "24px 22px", display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={{
        width: "38px", height: "38px", borderRadius: "10px",
        backgroundColor: `${CLAY}12`, border: `1px solid ${CLAY}28`,
        display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
      }}>
        <i className={`ph-fill ${icon}`} style={{ fontSize: "18px", color: CLAY }} aria-hidden="true" />
      </div>
      <h3 style={{
        fontFamily: DISPLAY, fontSize: "17px", fontWeight: 700,
        letterSpacing: "-0.02em", margin: 0, color: INK,
      }}>
        {title}
      </h3>
      <p style={{ fontSize: "13px", color: MU, lineHeight: 1.65, margin: 0 }}>
        {body}
      </p>
    </div>
  );
}

function Receipt({
  head, children, compact,
}: {
  head: string; children: ReactNode; compact?: boolean;
}) {
  return (
    <div style={{
      backgroundColor: WHITE,
      borderRadius: "16px",
      overflow: "hidden",
      boxShadow: "0 18px 44px rgba(13,17,23,0.10), 0 2px 6px rgba(13,17,23,0.05)",
    }}>
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "12px 18px", borderBottom: `1px solid ${BC}`,
        backgroundColor: ALT,
      }}>
        <span style={{
          fontSize: "12.5px", color: MU,
          display: "flex", alignItems: "center", gap: "8px",
        }}>
          <i className="ph-fill ph-diamond" style={{ fontSize: "9px", color: CLAY }} aria-hidden="true" />
          {head}
        </span>
        <span style={{
          fontSize: "10px", color: SU,
          border: `1px solid ${BC}`, borderRadius: "5px", padding: "2px 7px",
        }}>
          sample
        </span>
      </div>
      <div style={{
        padding: compact ? "14px 18px" : "16px 18px",
        display: "flex", flexDirection: "column", gap: "8px",
      }}>
        {children}
      </div>
    </div>
  );
}

function RLine({
  children, label, arrow, value, tone,
}: {
  children?: ReactNode; label?: string; arrow?: boolean; value?: string;
  tone?: "good" | "bad" | "accent" | "muted";
}) {
  const vc =
    tone === "good"   ? GOOD
  : tone === "bad"    ? "#DC2626"
  : tone === "accent" ? CLAY
  : tone === "muted"  ? SU
  : INK;
  return (
    <div style={{
      display: "flex", alignItems: "baseline", gap: "10px",
      fontSize: "13px",
    }}>
      <span style={{ color: arrow ? CLAY : SU, flexShrink: 0, minWidth: arrow ? "auto" : "56px" }}>
        {arrow ? "→" : label}
      </span>
      {children && <span style={{ color: INK, fontWeight: 600 }}>{children}</span>}
      {value && (
        <span style={{ marginLeft: "auto", color: vc, fontWeight: tone ? 600 : 500 }}>
          {value}
        </span>
      )}
    </div>
  );
}

function RDot({ children }: { children: ReactNode }) {
  return (
    <div style={{
      display: "flex", alignItems: "flex-start", gap: "10px",
      fontSize: "12px", color: MU, lineHeight: 1.6,
    }}>
      <span style={{ color: SU, flexShrink: 0, marginTop: "1px" }}>·</span>
      <span>{children}</span>
    </div>
  );
}

function LogoLight() {
  // The bare mark on the dark hero (an ink tile would vanish on the navy); white
  // noise dots resolving into the clay signal triangle.
  return <LogoMark size={34} style={{ color: "#fff", flexShrink: 0 }} />;
}

function Logo({ size = 26 }: { size?: number }) {
  // The clay-tile lockup (the footer). Clay is the brand colour and stays
  // clearly visible on the light footer.
  return <LogoTile size={size} radius={7} />;
}
