// Community Pulse dashboard — a public, server-rendered read of the latest scan for a
// repo. Reads ONLY from Supabase (zero live GitHub/Groq at request time). Design: the
// current clay/warm token set (.theme-light), Inter + Plus Jakarta + Geist Mono, Phosphor.
// Clay (var(--blue)) is reserved for the moves. No em-dashes.

import type { CSSProperties, ReactNode } from "react";
import { getCommunityPulse, type PulsePerson, type CommunityAnalysis } from "@/lib/community/read";
import { SegmentBar, Badge, Ticker, type Tone } from "@/components/signal/viz";

export const dynamic = "force-dynamic"; // always read fresh from Supabase

interface Props { params: Promise<{ owner: string; repo: string }> }

const MONO = "var(--font-geist-mono)";

export async function generateMetadata({ params }: Props) {
  const { owner, repo } = await params;
  return { title: `Community pulse · ${owner}/${repo}` };
}

// ─── small helpers ───────────────────────────────────────────────────────────
function fmtDate(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
function relTime(iso: string | null): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const days = Math.floor((Date.now() - t) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "1d ago";
  if (days < 30) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}
const num = (n: number | null): string => (n == null ? "n/a" : String(n));

const CARD: CSSProperties = { background: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: 14, boxShadow: "var(--shadow-card)" };
const LABEL: CSSProperties = { fontSize: 11, letterSpacing: "0.04em", color: "var(--ink-subtle)", fontWeight: 700, textTransform: "uppercase" };

function StatCard({ icon, label, value, sub }: { icon: string; label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="ds-soft-card" style={{ borderRadius: 12, padding: "14px 16px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 7, marginBottom: 10 }}>
        <i className={icon} style={{ fontSize: 14, color: "var(--ink-subtle)" }} aria-hidden />
        <span style={{ fontSize: 11, color: "var(--ink-subtle)", fontWeight: 600 }}>{label}</span>
      </div>
      <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-0.02em", color: "var(--ink)", fontFamily: MONO, fontVariantNumeric: "tabular-nums", lineHeight: 1 }}>{value}</div>
      {sub != null && <div style={{ fontSize: 12, color: "var(--ink-muted)", marginTop: 7 }}>{sub}</div>}
    </div>
  );
}

function SectionHead({ icon, title, hint }: { icon: string; title: string; hint?: string }) {
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: 9, marginBottom: 14 }}>
      <i className={icon} style={{ fontSize: 15, color: "var(--ink-subtle)", alignSelf: "center" }} aria-hidden />
      <h2 className="ds-display" style={{ fontSize: 16, fontWeight: 700, letterSpacing: "-0.01em", color: "var(--ink)", margin: 0 }}>{title}</h2>
      {hint && <span style={{ fontSize: 12.5, color: "var(--ink-subtle)" }}>{hint}</span>}
    </div>
  );
}

const TIER_TONE: Record<PulsePerson["ladderTier"], Tone> = { contributor: "good", participant: "amber", observer: "neutral" };

// ─── moves rail ───────────────────────────────────────────────────────────────
function MovesRail({ analysis }: { analysis: CommunityAnalysis | null }) {
  if (!analysis) {
    return (
      <div style={{ ...CARD, padding: "16px 18px" }}>
        <div style={LABEL}>The move</div>
        <p style={{ fontSize: 13.5, color: "var(--ink-muted)", lineHeight: 1.55, margin: "10px 0 0" }}>
          Analysis has not run for this scan yet. Run <code style={{ fontFamily: MONO, fontSize: 12.5 }}>npm run analyze:community</code> locally to generate the moves.
        </p>
      </div>
    );
  }
  const moves = analysis.moves;
  if (!moves || moves.hold) {
    const reason = moves && moves.hold ? moves.reason : "Not enough community signal yet to recommend a move.";
    return (
      <div style={{ ...CARD, padding: "16px 18px" }}>
        <div style={LABEL}>On hold</div>
        <p style={{ fontSize: 13.5, color: "var(--ink-muted)", lineHeight: 1.55, margin: "10px 0 0" }}>{reason}</p>
      </div>
    );
  }
  const one = moves.one_move_this_week;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {one && one.move && (
        <div style={{ background: "var(--blue-muted)", border: "1px solid var(--blue-border)", borderLeft: "3px solid var(--blue)", borderRadius: 12, padding: "15px 17px" }}>
          <div style={{ ...LABEL, color: "var(--blue)" }}>This week</div>
          <p style={{ fontSize: 14.5, fontWeight: 600, color: "var(--ink)", lineHeight: 1.5, margin: "9px 0 0" }}>{one.move}</p>
          {one.first_step && <p style={{ fontSize: 13, color: "var(--ink-muted)", lineHeight: 1.5, margin: "8px 0 0" }}><span style={{ fontWeight: 600, color: "var(--ink)" }}>First step:</span> {one.first_step}</p>}
          {one.owner && <p style={{ fontSize: 12, color: "var(--ink-subtle)", margin: "8px 0 0" }}>Owner: {one.owner}</p>}
        </div>
      )}
      {moves.three_moves.map((m, i) => (
        <div key={i} style={{ ...CARD, padding: "14px 16px" }}>
          <p style={{ fontSize: 13.5, color: "var(--ink)", lineHeight: 1.5, margin: 0 }}>{m.move}</p>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 11 }}>
            <Badge tone="neutral" label={m.precedent_company} icon="ph ph-bookmark-simple" size="sm" />
            {m.why_now && <span style={{ fontSize: 12, color: "var(--ink-subtle)", lineHeight: 1.45 }}>{m.why_now}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── page ───────────────────────────────────────────────────────────────────────
export default async function CommunityPage({ params }: Props) {
  const { owner, repo } = await params;
  const pulse = await getCommunityPulse(owner, repo);

  const shell = (children: ReactNode) => (
    <div className="theme-light" style={{ minHeight: "100vh", background: "var(--canvas)", color: "var(--ink)", fontFamily: "var(--font-geist-sans)" }}>
      <div style={{ maxWidth: 1160, margin: "0 auto", padding: "40px 24px 96px" }}>{children}</div>
    </div>
  );

  if (!pulse) {
    return shell(
      <div style={{ ...CARD, padding: "40px 32px", textAlign: "center", maxWidth: 560, margin: "60px auto 0" }}>
        <i className="ph ph-users-three" style={{ fontSize: 30, color: "var(--ink-subtle)" }} aria-hidden />
        <h1 className="ds-display" style={{ fontSize: 22, fontWeight: 700, margin: "14px 0 8px", color: "var(--ink)" }}>No community pulse yet</h1>
        <p style={{ fontSize: 14, color: "var(--ink-muted)", lineHeight: 1.6, margin: 0 }}>
          There is no scan for <strong>{owner}/{repo}</strong>. Run it locally:
        </p>
        <div style={{ marginTop: 16, background: "var(--surface-3)", border: "1px solid var(--border)", borderRadius: 9, padding: "12px 14px", fontFamily: MONO, fontSize: 13, color: "var(--ink)", textAlign: "left", overflowX: "auto" }}>
          npm run scan:community -- {owner}/{repo}
        </div>
      </div>
    );
  }

  const { scan, tiers, people, themes } = pulse;
  // Only show "Answered by community" when a human vouched for the maintainer list
  // (MAINTAINER_LOGINS). The API-derived set alone is too unreliable to trust the number.
  const showAnswered = scan.maintainerSource === "api+manual";

  return shell(
    <>
      {/* 1. Header */}
      <header style={{ marginBottom: 26 }}>
        <h1 className="ds-display" style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-0.02em", color: "var(--ink)", margin: 0 }}>
          {scan.repo} <span style={{ color: "var(--ink-subtle)", fontWeight: 600 }}>· Community pulse</span>
        </h1>
        <p style={{ fontSize: 13, color: "var(--ink-muted)", margin: "8px 0 0", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontFamily: MONO }}>Scanned {fmtDate(scan.scannedAt || scan.scanDay)}</span>
          <span style={{ color: "var(--ink-subtle)" }}>Refresh runs locally.</span>
        </p>
      </header>

      <div className="community-grid" style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 340px", gap: 26, alignItems: "start" }}>
        {/* main column */}
        <div style={{ minWidth: 0 }}>
          {/* 2. Stat cards */}
          <div className="community-stats" style={{ display: "grid", gridTemplateColumns: `repeat(${showAnswered ? 4 : 3}, minmax(0, 1fr))`, gap: 12 }}>
            <StatCard icon="ph ph-star" label="Stars" value={<Ticker value={scan.starsTotal ?? 0} />} sub={scan.starVelocity90d != null ? `+${scan.starVelocity90d} in 90 days` : undefined} />
            <StatCard icon="ph ph-clock" label="Median first response" value={<>{num(scan.medianFirstResponseHours)}<span style={{ fontSize: 15, color: "var(--ink-subtle)" }}>h</span></>} />
            {showAnswered && <StatCard icon="ph ph-chats-circle" label="Answered by community" value={<>{num(scan.pctAnsweredByCommunity)}<span style={{ fontSize: 15, color: "var(--ink-subtle)" }}>%</span></>} />}
            <StatCard icon="ph ph-git-fork" label="Contributors" value={<Ticker value={tiers.contributor} />} sub={`${scan.forks ?? 0} forks`} />
          </div>

          {/* 3. Ladder */}
          <section style={{ marginTop: 30 }}>
            <SectionHead icon="ph ph-stack" title="Contributor ladder" hint={`${tiers.observer + tiers.participant + tiers.contributor} people`} />
            <div style={{ ...CARD, padding: "18px 20px" }}>
              <SegmentBar
                height={12}
                segments={[
                  { value: tiers.observer, tone: "neutral", label: "Observers" },
                  { value: tiers.participant, tone: "amber", label: "Participants" },
                  { value: tiers.contributor, tone: "good", label: "Contributors" },
                ]}
              />
            </div>
          </section>

          {/* 4. Themes */}
          <section style={{ marginTop: 30 }}>
            <SectionHead icon="ph ph-tag" title="What they keep raising" />
            <div style={{ ...CARD, overflow: "hidden" }}>
              {themes.length === 0 && <div style={{ padding: "18px 20px", fontSize: 13.5, color: "var(--ink-muted)" }}>No recurring themes yet.</div>}
              {themes.slice(0, 5).map((t, i) => (
                <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, padding: "13px 20px", borderTop: i === 0 ? "none" : "1px solid var(--border-subtle)" }}>
                  <span style={{ flex: 1, fontSize: 14, color: "var(--ink)", fontWeight: 500 }}>{t.theme}</span>
                  <Badge tone="neutral" label={String(t.count)} size="sm" />
                  <div style={{ display: "flex", gap: 8 }}>
                    {t.exampleUrls.slice(0, 2).map((u, j) => (
                      <a key={j} href={u} target="_blank" rel="noreferrer" title={u} style={{ color: "var(--ink-subtle)", display: "inline-flex" }}>
                        <i className="ph ph-arrow-square-out" style={{ fontSize: 16 }} aria-hidden />
                      </a>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 5. People */}
          <section style={{ marginTop: 30 }}>
            <SectionHead icon="ph ph-users" title="Most active people" hint="top 15 by activity" />
            <div style={{ ...CARD, overflow: "hidden" }}>
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", minWidth: 560, borderCollapse: "collapse", fontSize: 13.5 }}>
                  <thead>
                    <tr style={{ textAlign: "left", color: "var(--ink-subtle)" }}>
                      <th style={{ padding: "11px 16px", fontWeight: 600, fontSize: 11.5 }}>Person</th>
                      <th style={{ padding: "11px 16px", fontWeight: 600, fontSize: 11.5 }}>Company</th>
                      <th style={{ padding: "11px 16px", fontWeight: 600, fontSize: 11.5 }}>Tier</th>
                      <th style={{ padding: "11px 16px", fontWeight: 600, fontSize: 11.5, textAlign: "right" }}>Last active</th>
                    </tr>
                  </thead>
                  <tbody>
                    {people.map((p) => (
                      <tr key={p.login} style={{ borderTop: "1px solid var(--border-subtle)" }}>
                        <td style={{ padding: "11px 16px" }}>
                          <a href={`https://github.com/${p.login}`} target="_blank" rel="noreferrer" style={{ color: "var(--ink)", fontWeight: 600, textDecoration: "none" }}>
                            {p.name || p.login}
                          </a>
                          {p.name && <span style={{ color: "var(--ink-subtle)", marginLeft: 6, fontFamily: MONO, fontSize: 12 }}>@{p.login}</span>}
                        </td>
                        <td style={{ padding: "11px 16px", color: p.companyResolved ? "var(--ink-muted)" : "var(--ink-subtle)" }}>{p.companyResolved || "-"}</td>
                        <td style={{ padding: "11px 16px" }}><Badge tone={TIER_TONE[p.ladderTier]} label={p.ladderTier} size="sm" /></td>
                        <td style={{ padding: "11px 16px", textAlign: "right", color: "var(--ink-subtle)", fontFamily: MONO, fontSize: 12.5, whiteSpace: "nowrap" }}>{relTime(p.lastActiveAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </div>

        {/* 6. Moves rail */}
        <aside style={{ minWidth: 0 }}>
          <SectionHead icon="ph ph-lightning" title="Moves" />
          <MovesRail analysis={scan.analysis} />
        </aside>
      </div>
    </>
  );
}
