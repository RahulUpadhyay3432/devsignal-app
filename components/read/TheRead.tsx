"use client";

// Screen 3 — the read. Answer-first, minimal scroll (spec §1, §7 Stage 0). Above
// the fold: the diagnosis as a verdict + a glanceable stat strip (no charts).
// Below: a 2×2 grid of compact cards, each leading with its synthesized insight,
// all depth pushed behind "see all" so the default view stays ~1.5 viewports.
// Real data only — every number and company comes from the ReadResult.
//
// No inline enrichment hooks here any more: everything we ask for (competitors,
// product line, roles, deck) is collected upfront on one page in IntakeForm and
// already folded into THIS read, so the read is purely a display of the result.

import { useState, type CSSProperties } from "react";
import type { ReadResult, ReadCompany, ReadMention, ReadAbsence, ReadChallenge, ReadUsage, ReadHiring } from "@/lib/read/types";

export function TheRead({
  result,
  onChallengeSelect,
}: {
  result: ReadResult;
  onChallengeSelect?: (cs: ReadChallenge[]) => void;
}) {
  const { repo, diagnosis, stats } = result;
  // A website-anchored read has no repo (fullName is a bare domain). Hide the
  // GitHub stat strip and stargazer band rather than showing a misleading "0 stars".
  const hasRepo = repo.fullName.includes("/");

  const identity = [repo.fullName, repo.language, repo.category].filter(Boolean).join("  ·  ");

  return (
    <div style={{ maxWidth: "880px", margin: "0 auto", width: "100%", display: "flex", flexDirection: "column", gap: "28px" }}>

      {/* ── Hero ───────────────────────────────────────────────────────────── */}
      <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "12px", letterSpacing: "0.02em", color: "var(--ink-subtle)" }}>
          {identity}
        </span>
        <h1 style={{
          margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "30px", fontWeight: 600,
          letterSpacing: "-0.03em", lineHeight: 1.12, color: "var(--ink)", textWrap: "balance",
        }}>
          {diagnosis.headline}
        </h1>
        <p style={{
          margin: 0, maxWidth: "60ch", fontFamily: "var(--font-geist-sans)", fontSize: "16px",
          lineHeight: 1.55, letterSpacing: "-0.01em", color: "var(--ink-muted)", textWrap: "pretty",
        }}>
          {diagnosis.oneLiner}
        </p>

        {/* Challenge confirm-or-correct — collapsed by default, expands on "not right?" */}
        <CollapsedChallengeRow
          headline={diagnosis.headline}
          current={diagnosis.challenge}
          onSelect={onChallengeSelect}
        />

        {/* Stat strip — GitHub numbers as bordered cells, only when there's a repo */}
        {hasRepo && <StatStrip stats={stats} />}

        {/* Community surface — "YOUR SURFACE" label + deduped chips, visually receded */}
        {result.communityLinks && result.communityLinks.length > 0 && (
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <span style={{
              fontFamily: "var(--font-geist-mono)", fontSize: "11px",
              color: "var(--ink-subtle)", flexShrink: 0,
            }}>
              Your Surface
            </span>
            {result.communityLinks.map((link) => (
              <a
                key={link.url}
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: "inline-flex", alignItems: "center", height: "22px", padding: "0 9px",
                  borderRadius: "6px", border: "0.5px solid var(--border)",
                  backgroundColor: "var(--surface-2)",
                  fontFamily: "var(--font-geist-sans)", fontSize: "12px",
                  color: "var(--ink-subtle)", textDecoration: "none", whiteSpace: "nowrap",
                }}
              >
                {link.label}
              </a>
            ))}
          </div>
        )}
      </div>

      {/* ── The wedge — full-width, leads the read with what they can't see (repo only) ── */}
      {hasRepo && <StargazersBand stargazers={result.stargazers} />}

      {/* ── Package adoption — aggregate registry demand (downloads + growth + dependents) ── */}
      {result.packageAdoption && <PackageBand pkg={result.packageAdoption} />}

      {/* ── Supporting cards ──────────────────────────────────────────────── */}
      <div className="read-card-grid">
        <MentionsCard mentions={result.mentions} insight={result.mentionInsight} />
        <AbsencesCard absences={result.absences} />
      </div>

      {/* ── The move — full-width, the punchline ahead of the sign-in ─────── */}
      <FirstMoveCard firstMove={result.firstMove} repo={repo.displayName} />

      {/* ── Stars AND hires — the dense cross-relation (every row is a stargazer) ── */}
      {result.hiring?.available && result.hiring.companies.length > 0 && (
        <HiringBand hiring={result.hiring} />
      )}

      {/* ── Who runs it — full-width usage band + the star-AND-run cross-relation ── */}
      {result.usage?.available && result.usage.companies.length > 0 && (
        <UsageBand usage={result.usage} overlap={result.usageOverlap ?? []} repo={repo.displayName} />
      )}

    </div>
  );
}

// ─── Package adoption (the aggregate demand signal) ─────────────────────────────
// Downloads + week-over-week growth + how many packages depend on it. Honest by
// construction: this is aggregate DIAGNOSIS ("adoption is real and growing"), stated
// as such, NOT a named buyer. Every stat is real-or-absent (a missing Libraries.io key
// simply omits dependents; PyPI omits growth). The named adopters live in UsageBand.

function compactNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}m`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
}

function PackageBand({ pkg }: { pkg: NonNullable<ReadResult["packageAdoption"]> }) {
  const g = pkg.wowGrowthPct;
  const cells: { label: string; value: string; tone?: "good" | "bad" }[] = [
    { label: `${pkg.ecosystem} downloads`, value: `${compactNum(pkg.weeklyDownloads)}/wk` },
  ];
  if (g !== null) cells.push({ label: "Week over week", value: `${g > 0 ? "+" : ""}${g.toFixed(0)}%`, tone: g >= 0 ? "good" : "bad" });
  if (pkg.dependentsCount !== null && pkg.dependentsCount > 0) cells.push({ label: "Packages depend on it", value: compactNum(pkg.dependentsCount) });
  if (pkg.sourcerank !== null && pkg.sourcerank > 0) cells.push({ label: "Sourcerank", value: `${pkg.sourcerank}/30` });

  return (
    <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "20px 22px", display: "flex", flexDirection: "column", gap: "14px", minWidth: 0 }}>
      <span style={{ fontSize: "11px", color: "var(--ink-subtle)" }}>Package adoption</span>
      <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "15px", lineHeight: 1.5, letterSpacing: "-0.01em", color: "var(--ink)" }}>
        {compactNum(pkg.weeklyDownloads)} pulls a week{g !== null && g > 0 ? `, up ${g.toFixed(0)}% on last week` : ""}. Real, growing demand for {pkg.packageName}. This is aggregate adoption, not a named buyer. The companies you can actually name are in the bands below.
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "12px 30px" }}>
        {cells.map((c, i) => (
          <div key={i} style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
            <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "20px", fontWeight: 700, letterSpacing: "-0.02em", color: c.tone === "good" ? "var(--good)" : c.tone === "bad" ? "var(--danger)" : "var(--ink)", fontVariantNumeric: "tabular-nums" }}>{c.value}</span>
            <span style={{ fontSize: "11px", color: "var(--ink-subtle)" }}>{c.label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Stars AND hires (the band IS the cross-relation) ───────────────────────────
// Every row is a company that starred the repo AND is hiring an in-category role.
// The star connection is foregrounded in the header and every row, never buried.

function HiringBand({ hiring }: { hiring: ReadHiring }) {
  const [open, setOpen] = useState(false);
  const shown = open ? hiring.companies : hiring.companies.slice(0, 6);

  return (
    <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "20px 22px", display: "flex", flexDirection: "column", gap: "14px", minWidth: 0 }}>
      <span style={{ fontSize: "11px", color: "var(--ink-subtle)" }}>
        Starred you, and hiring for it
      </span>

      <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "15px", lineHeight: 1.5, letterSpacing: "-0.01em", color: "var(--ink)" }}>
        {hiring.companies.length === 1
          ? "1 company behind your stars is hiring an in-category role right now. The warmest signal you can act on."
          : `${hiring.companies.length} companies behind your stars are hiring in-category right now. Your warmest accounts, with the angle already on the table.`}
      </p>

      <div style={{ display: "flex", flexDirection: "column" }}>
        {shown.map((c, i) => (
          <div key={`${c.name}-${i}`} style={{
            display: "flex", alignItems: "center", gap: "12px", padding: "12px 0",
            borderTop: i === 0 ? "none" : "0.5px solid var(--border)",
          }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "baseline", gap: "8px", flexWrap: "wrap" }}>
                <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "14px", fontWeight: 600, color: "var(--blue)" }}>{c.name}</span>
                <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-muted)" }}>
                  starred you, now hiring
                </span>
              </div>
              <a href={c.url} target="_blank" rel="noopener noreferrer"
                 style={{ display: "inline-block", marginTop: "3px", fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink)", textDecoration: "none" }}>
                {c.role}{" "}
                <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--blue)", whiteSpace: "nowrap" }}>link ↗</span>
              </a>
              {c.whyInCategory && (
                <span style={{ display: "block", marginTop: "2px", fontFamily: "var(--font-geist-sans)", fontSize: "12px", color: "var(--ink-subtle)", fontStyle: "italic" }}>
                  {c.whyInCategory}
                </span>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
              {c.postedAt && (
                <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-placeholder)" }}>{fmtDate(c.postedAt)}</span>
              )}
              <Chip tone="source">{c.ats}</Chip>
            </div>
          </div>
        ))}
      </div>

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
        <span style={coverageStyle}>
          Checked Greenhouse, Lever and Ashby for {hiring.roleKeywords.slice(0, 3).join(", ")} roles across {fmt(hiring.sampled)} of the companies behind your stars.
        </span>
        {hiring.companies.length > 6 && (
          <SeeAll open={open} onClick={() => setOpen((v) => !v)} count={hiring.companies.length} />
        )}
      </div>
    </div>
  );
}

// ─── Who runs it (usage band + premium cross-relation) ──────────────────────────
// Full-width (its own row, not a 5th grid card) so it never leaves a stretched
// empty cell. The cross-relation — companies that BOTH star and run you — is the
// one place an accent highlight is earned, since that's the premium signal.

function UsageBand({ usage, overlap, repo }: { usage: ReadUsage; overlap: string[]; repo: string }) {
  const [open, setOpen] = useState(false);
  const verb = usage.profile === "import" ? "build on" : "run";
  const noun = usage.profile === "import" ? "builds on it" : "runs it in their stack";
  const shown = open ? usage.companies : usage.companies.slice(0, 8);
  const overlapIds = new Set(overlap.map((n) => n.toLowerCase()));

  return (
    <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "20px 22px", display: "flex", flexDirection: "column", gap: "14px", minWidth: 0 }}>
      <span style={{ fontSize: "11px", color: "var(--ink-subtle)" }}>
        Who {noun}
      </span>

      {/* Premium cross-relation — earned accent, at most one highlight */}
      {overlap.length > 0 ? (
        <div style={{
          display: "flex", alignItems: "flex-start", gap: "10px", padding: "12px 14px",
          borderRadius: "10px", backgroundColor: "var(--blue-muted)", border: "0.5px solid var(--blue-border)",
        }}>
          <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "14px", lineHeight: 1.5, color: "var(--ink)" }}>
            <strong style={{ fontWeight: 600, color: "var(--blue)" }}>{joinNames(overlap)}</strong>
            {" "}both star you and {verb} you. Your warmest signal, they already adopted and engaged.
          </span>
        </div>
      ) : usage.companies.length > 0 ? (
        <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-subtle)" }}>
          {`No overlap with your stargazers yet. These ${verb} ${repo} but haven't starred.`}
        </p>
      ) : null}

      {/* Standalone usage companies */}
      {usage.companies.length === 0 ? (
        <p style={{ ...leadStyle, fontSize: "14px" }}>
          No public repos reference {repo} in their {usage.profile === "import" ? "dependencies" : "stack"} yet, or none resolved to a company.
        </p>
      ) : (
        <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", minWidth: 0 }}>
            {shown.map((c) => (
              <UsageChip key={c.name} name={c.name} references={c.references} sampleRepo={c.sampleRepo} highlight={overlapIds.has(c.name.toLowerCase())} />
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
            <span style={coverageStyle}>
              Of {fmt(usage.sampled)} repos referencing {repo}, {fmt(usage.resolved)} resolved to a company.
            </span>
            {usage.companies.length > 8 && (
              <SeeAll open={open} onClick={() => setOpen((v) => !v)} count={usage.companies.length} />
            )}
          </div>
        </>
      )}
    </div>
  );
}

function UsageChip({ name, references, sampleRepo, highlight }: { name: string; references: number; sampleRepo?: string; highlight: boolean }) {
  const body = (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: "7px", flexShrink: 0, height: "28px",
      padding: "0 10px", borderRadius: "8px",
      backgroundColor: highlight ? "var(--blue-muted)" : "var(--surface-2)",
      border: highlight ? "0.5px solid var(--blue-border)" : "0.5px solid var(--border)",
    }}>
      <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500, color: highlight ? "var(--blue)" : "var(--ink)", whiteSpace: "nowrap" }}>
        {name}
      </span>
      {references > 1 && (
        <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)", fontVariantNumeric: "tabular-nums" }}>
          {references}
        </span>
      )}
    </span>
  );
  return sampleRepo
    ? <a href={`https://github.com/${sampleRepo}`} target="_blank" rel="noopener noreferrer" title={sampleRepo} style={{ textDecoration: "none" }}>{body}</a>
    : body;
}

function joinNames(names: string[]): string {
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`;
}

// ─── Hero stat strip ────────────────────────────────────────────────────────────
// A white bordered card split into equal cells with vertical hairline dividers.
// Each cell: the value in big mono over a muted label, with the 30d delta in teal.

function StatStrip({ stats }: { stats: ReadResult["stats"] }) {
  const cells: { label: string; value: string; delta?: number }[] = [
    { label: "stars", value: fmt(stats.stars), delta: stats.starsDelta30d },
    { label: "forks", value: fmt(stats.forks) },
    { label: "external contributors", value: fmt(stats.externalContributors) },
  ];
  if (stats.downloads) cells.push({ label: "downloads / mo", value: stats.downloads });
  if (typeof stats.communitySize === "number") cells.push({ label: "community", value: fmt(stats.communitySize) });

  return (
    <div className="ds-soft-card" style={{ marginTop: "8px", display: "flex", borderRadius: "12px", overflow: "hidden", padding: 0 }}>
      {cells.map((c, i) => (
        <div key={c.label} style={{ flex: 1, minWidth: 0, padding: "15px 18px", borderLeft: i === 0 ? "none" : "1px solid var(--border-subtle)" }}>
          <div style={{ fontFamily: "var(--font-geist-mono)", fontSize: "23px", fontWeight: 600, letterSpacing: "-0.03em", color: "var(--ink)", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>
            {c.value}
          </div>
          <div style={{ marginTop: "5px", display: "flex", alignItems: "baseline", gap: "7px", flexWrap: "wrap" }}>
            <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "12px", color: "var(--ink-subtle)" }}>{c.label}</span>
            {typeof c.delta === "number" && c.delta > 0 && (
              <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11.5px", color: "var(--blue-hover)", fontVariantNumeric: "tabular-nums" }}>+{fmt(c.delta)} in 30d</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── The wedge: who's behind your stars ─────────────────────────────────────────
// Full-width band, first thing after the verdict. This is what the founder cannot
// see from their own GitHub, so it leads the read instead of sitting in a grid cell.

function StargazersBand({ stargazers }: { stargazers: ReadResult["stargazers"] }) {
  const [open, setOpen] = useState(false);
  const { resolved, sampled, companies } = stargazers;
  const shown = open ? companies : companies.slice(0, 10);

  const lead = companies.length === 0
    ? `None of the ${fmt(sampled)} most recent stargazers list a company yet.`
    : leadFromCompanies(companies);

  return (
    <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "20px 22px", display: "flex", flexDirection: "column", gap: "14px", minWidth: 0 }}>
      <span style={{ fontSize: "11px", color: "var(--ink-subtle)" }}>
        Who&apos;s behind your stars
      </span>

      <p style={leadStyle}>{lead}</p>

      {companies.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", minWidth: 0 }}>
          {shown.map((c) => <CompanyChip key={c.name} company={c} />)}
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
        <span style={coverageStyle}>
          Of {fmt(sampled)} recent stargazers, {fmt(resolved)} list a company.
        </span>
        {companies.length > 10 && (
          <SeeAll open={open} onClick={() => setOpen((v) => !v)} count={companies.length} />
        )}
      </div>
    </div>
  );
}

function leadFromCompanies(companies: ReadCompany[]): string {
  const names = companies.slice(0, 3).map((c) => c.name);
  const more = companies.length - names.length;
  const head = names.length === 1
    ? names[0]
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
  return more > 0
    ? `${head}, plus teams at ${more} more ${more === 1 ? "company" : "companies"}, are already watching.`
    : `${head} ${companies.length === 1 ? "is" : "are"} already watching.`;
}

function CompanyChip({ company }: { company: ReadCompany }) {
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: "7px", flexShrink: 0, height: "28px",
      padding: "0 10px", borderRadius: "8px", backgroundColor: "var(--surface-2)", border: "0.5px solid var(--border)",
    }}>
      <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500, color: "var(--ink)", whiteSpace: "nowrap" }}>
        {company.name}
      </span>
      {company.count > 1 && (
        <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)", fontVariantNumeric: "tabular-nums" }}>
          {company.count}
        </span>
      )}
    </span>
  );
}

// ─── Card: What's being said ────────────────────────────────────────────────────

function MentionsCard({ mentions, insight }: { mentions: ReadMention[]; insight: string }) {
  const [open, setOpen] = useState(false);
  const shown = open ? mentions : mentions.slice(0, 2);

  return (
    <Card title="What's being said">
      <p style={leadStyle}>{insight}</p>
      {shown.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          {shown.map((m, i) => <MentionRow key={`${m.url}-${i}`} m={m} />)}
        </div>
      )}
      {mentions.length > 2 && (
        <SeeAll open={open} onClick={() => setOpen((v) => !v)} count={mentions.length} label="mentions" />
      )}
    </Card>
  );
}

function MentionRow({ m }: { m: ReadMention }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "5px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
        <Chip tone="source">{m.source}</Chip>
        {m.sentiment && <SentimentDot s={m.sentiment} />}
        <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-placeholder)", marginLeft: "auto" }}>
          {fmtDate(m.date)}
        </span>
      </div>
      <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "13px", lineHeight: 1.5, color: "var(--ink-muted)" }}>
        {m.snippet}{" "}
        {m.url && (
          <a href={m.url} target="_blank" rel="noopener noreferrer" style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--blue)", textDecoration: "none", whiteSpace: "nowrap" }}>
            link ↗
          </a>
        )}
      </p>
    </div>
  );
}

function SentimentDot({ s }: { s: "pos" | "neg" | "neutral" }) {
  // Neutral mono treatment — sentiment is conveyed on hover, never traffic-light coded.
  return <span title={s} style={{ width: "6px", height: "6px", borderRadius: "50%", backgroundColor: "var(--ink-placeholder)", flexShrink: 0 }} />;
}

// ─── Card: Where you're missing ─────────────────────────────────────────────────

function AbsencesCard({ absences }: { absences: ReadAbsence[] }) {
  const lead = absences.length === 0
    ? "Nothing obvious missing. You show up where we looked."
    : `${absences.length} ${absences.length === 1 ? "place" : "places"} your category looks for you and comes up empty.`;

  return (
    <Card title="Where you're missing">
      <p style={leadStyle}>{lead}</p>
      {absences.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {absences.map((a, i) => (
            <div key={`${a.name}-${i}`} style={{
              display: "flex", alignItems: "flex-start", gap: "11px", padding: "11px 13px",
              borderRadius: "10px", border: "1px solid var(--border-subtle)", backgroundColor: "var(--surface-3)",
            }}>
              <span style={{
                flexShrink: 0, marginTop: "1px", fontSize: "9.5px", fontWeight: 600,
                letterSpacing: "0.08em", textTransform: "uppercase", color: "var(--ink-subtle)",
                backgroundColor: "var(--surface-1)", border: "1px solid var(--border)", borderRadius: "5px", padding: "3px 7px",
              }}>
                {a.type}
              </span>
              <span style={{ flex: 1, minWidth: 0, fontFamily: "var(--font-geist-sans)", fontSize: "13px", lineHeight: 1.5, color: "var(--ink)" }}>
                {a.url ? (
                  <a href={a.url} target="_blank" rel="noopener noreferrer" style={{ color: "var(--ink)", textDecoration: "none" }}>{a.name} ↗</a>
                ) : a.name}
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

// ─── Card: Where I'd start ──────────────────────────────────────────────────────

function FirstMoveCard({ firstMove, repo }: { firstMove: string; repo: string }) {
  const [copied, setCopied] = useState(false);
  const task = `${repo}: ${firstMove}`;
  async function copy() {
    try { await navigator.clipboard.writeText(task); } catch { /* clipboard blocked */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }
  return (
    <div style={{
      border: "1.5px solid var(--blue-border)", borderRadius: "14px",
      background: "linear-gradient(180deg, var(--blue-muted), var(--surface-1) 78%)",
      padding: "18px 20px", display: "flex", flexDirection: "column", gap: "12px", minWidth: 0,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: "7px", fontSize: "11px", fontWeight: 600, color: "var(--blue-hover)" }}>
        <i className="ph-fill ph-arrow-bend-down-right" style={{ fontSize: "13px" }} aria-hidden="true" /> The move
      </div>
      <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "15px", lineHeight: 1.55, color: "var(--ink)" }}>
        {firstMove}
      </p>
      <button onClick={copy} className="ds-press" style={{
        alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: "7px",
        height: "36px", padding: "0 16px", borderRadius: "9px",
        border: "1px solid var(--border)", backgroundColor: "var(--surface-1)", color: "var(--ink)",
        fontFamily: "var(--font-geist-sans)", fontSize: "13.5px", fontWeight: 600, cursor: "pointer",
      }}>
        <i className={copied ? "ph-fill ph-check" : "ph ph-copy-simple"} style={{ fontSize: "14px" }} aria-hidden="true" />
        {copied ? "Copied" : "Copy as task"}
      </button>
    </div>
  );
}

// ─── Challenge row (collapsed by default) ────────────────────────────────────────

const CHALLENGES: { value: ReadChallenge; label: string }[] = [
  { value: "awareness",      label: "Barely anyone knows we exist" },
  { value: "search",         label: "We don't show up in search" },
  { value: "community",      label: "No real community yet" },
  { value: "activation",     label: "Stars, but not enough usage" },
  { value: "prioritization", label: "Too many users, don't know who to chase" },
  { value: "intent",         label: "Can't tell who's ready to buy" },
  { value: "competitive",    label: "Losing to a competitor" },
];

function CollapsedChallengeRow({
  headline,
  current,
  onSelect,
}: {
  headline: string;
  current: ReadChallenge;
  onSelect?: (cs: ReadChallenge[]) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [selected, setSelected] = useState<ReadChallenge[]>([current]);

  function toggle(c: ReadChallenge) {
    const next = selected.includes(c)
      ? selected.length === 1 ? selected : selected.filter((x) => x !== c)
      : [...selected, c];
    setSelected(next);
    onSelect?.(next);
  }

  const primary = CHALLENGES.find((c) => c.value === selected[0]);

  if (!expanded) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
        <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-muted)" }}>
          Reading this as:
        </span>
        {primary && (
          <span
            style={{
              padding: "2px 12px", borderRadius: "4px",
              border: "0.5px solid var(--blue-border)", backgroundColor: "var(--blue-muted)",
              color: "var(--blue)", fontFamily: "var(--font-geist-sans)", fontSize: "13px",
            }}
          >
            {primary.label}
          </span>
        )}
        {selected.length > 1 && (
          <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-subtle)" }}>
            +{selected.length - 1}
          </span>
        )}
        <span style={{ color: "var(--ink-subtle)", fontSize: "13px" }}>·</span>
        <button
          onClick={() => setExpanded(true)}
          style={{
            background: "none", border: "none", cursor: "pointer", padding: 0,
            fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-subtle)",
            textDecoration: "underline", textUnderlineOffset: "2px",
          }}
        >
          not right?
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "14px", lineHeight: 1.55, color: "var(--ink-muted)" }}>
        We&apos;re reading{" "}
        <span style={{ color: "var(--ink)", fontWeight: 500 }}>{headline}</span>
        {" "}as your main gap. Tap to confirm, or pick what&apos;s really on your mind:
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
        {CHALLENGES.map((ch) => (
          <button
            key={ch.value}
            onClick={() => toggle(ch.value)}
            style={{
              fontFamily: "var(--font-geist-sans)", fontSize: "14px", cursor: "pointer",
              padding: "6px 12px", borderRadius: "4px",
              border: selected.includes(ch.value) ? "0.5px solid var(--blue-border)" : "0.5px solid var(--border)",
              backgroundColor: selected.includes(ch.value) ? "var(--blue-muted)" : "transparent",
              color: selected.includes(ch.value) ? "var(--blue)" : "var(--ink-muted)",
              transition: "border-color 120ms ease-out, background-color 120ms ease-out, color 120ms ease-out",
            }}
          >
            {ch.label}
          </button>
        ))}
      </div>
      <button
        onClick={() => setExpanded(false)}
        style={{
          background: "none", border: "none", cursor: "pointer", padding: 0,
          alignSelf: "flex-start", fontFamily: "var(--font-geist-sans)", fontSize: "13px",
          color: "var(--ink-subtle)", textDecoration: "underline", textUnderlineOffset: "2px",
        }}
      >
        Done
      </button>
    </div>
  );
}

// ─── Shared pieces ───────────────────────────────────────────────────────────────

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="ds-soft-card" style={{ borderRadius: "14px", padding: "22px", display: "flex", flexDirection: "column", gap: "12px", minWidth: 0 }}>
      <span style={{ fontSize: "11px", color: "var(--ink-subtle)" }}>
        {title}
      </span>
      {children}
    </div>
  );
}

function SeeAll({ open, onClick, count, label = "all" }: { open: boolean; onClick: () => void; count: number; label?: string }) {
  return (
    <button onClick={onClick} style={{
      flexShrink: 0, background: "none", border: "none", padding: 0, cursor: "pointer",
      fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500, color: "var(--blue)",
    }}>
      {open ? "See less" : label === "mentions" ? `See ${count} mentions →` : `See all ${count} →`}
    </button>
  );
}

function Chip({ children, tone = "default" }: { children: React.ReactNode; tone?: "default" | "source" | "warning" }) {
  const styles: Record<string, CSSProperties> = {
    default: { backgroundColor: "var(--surface-2)", border: "0.5px solid var(--border)", color: "var(--ink-subtle)" },
    source: { backgroundColor: "transparent", border: "0.5px solid var(--border-strong)", color: "var(--ink-muted)" },
    warning: { backgroundColor: "var(--warning-muted)", border: "0.5px solid rgba(217,119,6,0.28)", color: "var(--warning)" },
  };
  return (
    <span style={{ display: "inline-flex", alignItems: "center", height: "20px", padding: "0 7px", borderRadius: "6px", fontFamily: "var(--font-geist-mono)", fontSize: "11px", whiteSpace: "nowrap", ...styles[tone] }}>
      {children}
    </span>
  );
}

const leadStyle: CSSProperties = {
  margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "15px", lineHeight: 1.5,
  letterSpacing: "-0.01em", color: "var(--ink)",
};

const coverageStyle: CSSProperties = {
  fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)", lineHeight: 1.4,
};

// ─── Format helpers ──────────────────────────────────────────────────────────────

function fmt(n: number): string {
  if (Math.abs(n) >= 1000) return n.toLocaleString("en-US");
  return String(n);
}

function fmtDate(at: string): string {
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return at;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
