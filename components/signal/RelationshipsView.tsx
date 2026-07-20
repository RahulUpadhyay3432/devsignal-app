"use client";

// Customers & contacts — the two person/company reference surfaces, over real data
// only. COMPANIES: the accounts you marked WON (your real customers) + the customer
// logos we read off your own site. CONTACTS: the one real, nameable person per
// account, a worker-confirmed buyer when we have one, else the warmest public human
// (the forker/starrer). Honest about thinness: an account with no nameable person is
// simply not listed, never a fabricated stakeholder. No em-dashes.

import { useCallback, useEffect, useState } from "react";
import { CockpitNav, type CockpitTab } from "./CockpitNav";
import { SectionGuide } from "./SectionGuide";
import { Logo } from "./Logo";
import { TierBadge } from "./viz";
import { Skeleton } from "./craft";

const MONO = "var(--font-geist-mono)";
const SANS = "var(--font-geist-sans)";
const ROSE = "var(--hue-rose)";

interface WonCompany { id: string; name: string; url: string | null; score: number; since: string; topSignal: string }
interface MinedCustomer { name: string; note: string }
interface ContactRow {
  accountId: string; accountName: string; accountUrl: string | null; score: number; tier: string;
  name: string; handle: string | null; title: string | null; company: string | null;
  linkedinUrl: string | null; kind: "confirmed" | "engager"; at: string | null; label: string | null;
}
interface Payload {
  companies: { won: WonCompany[]; mined: MinedCustomer[] };
  contacts: ContactRow[];
  confirmedCount: number;
}

function fmtDate(at: string | null): string {
  if (!at) return "";
  const t = Date.parse(at);
  return Number.isNaN(t) ? "" : new Date(t).toLocaleDateString("en-GB", { month: "short", day: "numeric", year: "numeric" });
}

export function RelationshipsView({ accessToken, email, onNavigate, onOpenAccount }: {
  accessToken: string;
  email: string;
  onNavigate: (tab: CockpitTab) => void;
  onOpenAccount?: (a: { id: string; name: string }) => void;
}) {
  const [tab, setTab] = useState<"companies" | "contacts">("companies");
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/companion/relationships", { headers: { Authorization: `Bearer ${accessToken}` } });
      if (!res.ok) { setError("Could not load your customers and contacts."); setLoading(false); return; }
      const d = (await res.json()) as Payload;
      setData(d);
    } catch {
      setError("Could not load your customers and contacts.");
    }
    setLoading(false);
  }, [accessToken]);

  useEffect(() => { void load(); }, [load]);

  const wonN = data?.companies.won.length ?? 0;
  const minedN = data?.companies.mined.length ?? 0;
  const contactsN = data?.contacts.length ?? 0;
  const confirmedN = data?.confirmedCount ?? 0;

  return (
    <div style={{ backgroundColor: "var(--surface-2)", minHeight: "100vh" }}>
      <div style={{ display: "flex", alignItems: "stretch" }}>
        <CockpitNav active="customers" email={email} onNavigate={onNavigate} />
        <main style={{ flex: 1, minWidth: 0, backgroundColor: "var(--surface-1)", padding: "40px max(24px, 3vw) 80px" }}>
          <div style={{ maxWidth: "980px", margin: "0 auto", animation: "rise .26s cubic-bezier(0.16, 1, 0.3, 1) both" }}>
            <div style={{ marginBottom: "8px" }}>
              <span style={{ fontSize: "10.5px", fontWeight: 600, color: ROSE }}>Customers &amp; contacts</span>
            </div>
            <h1 style={{ margin: "0 0 8px", fontFamily: "var(--font-display, var(--font-geist-sans))", fontSize: "26px", fontWeight: 800, letterSpacing: "-0.02em", color: "var(--ink)" }}>
              Who you have won, and who to reach.
            </h1>
            <p style={{ margin: "0 0 22px", fontSize: "14.5px", color: "var(--ink-muted)", lineHeight: 1.6, maxWidth: "660px" }}>
              Your customers are the accounts you marked won, plus the logos on your own site. Contacts are the
              real, nameable people behind your pipeline. Nothing here is invented.
            </p>

            <SectionGuide
              id="customers"
              title="How this works"
              hue={ROSE}
              steps={[
                "Companies: the accounts you mark won become your customers here, alongside the customer logos we read off your website.",
                "Contacts: one real person per account, a confirmed buyer when the worker has matched one, else the person who forked or starred you.",
                "If an account has no nameable person yet, it is left out rather than filled with a guess.",
              ]}
            />

            <div style={{ display: "inline-flex", gap: "3px", padding: "3px", borderRadius: "11px", border: "1px solid var(--border)", backgroundColor: "var(--surface-2)", marginBottom: "24px" }}>
              <Toggle active={tab === "companies"} onClick={() => setTab("companies")} icon="ph-buildings" label="Companies" count={wonN + minedN} />
              <Toggle active={tab === "contacts"} onClick={() => setTab("contacts")} icon="ph-users" label="Contacts" count={contactsN} />
            </div>

            {loading ? (
              <LoadingRows />
            ) : error ? (
              <Empty icon="ph-warning-circle" text={error} action={<button onClick={() => void load()} style={linkBtn}>Try again</button>} />
            ) : tab === "companies" ? (
              <Companies won={data?.companies.won ?? []} mined={data?.companies.mined ?? []} onOpenAccount={onOpenAccount} onNavigate={onNavigate} />
            ) : (
              <Contacts rows={data?.contacts ?? []} confirmedN={confirmedN} onOpenAccount={onOpenAccount} />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

function Toggle({ active, onClick, icon, label, count }: { active: boolean; onClick: () => void; icon: string; label: string; count: number }) {
  return (
    <button onClick={onClick} style={{
      display: "inline-flex", alignItems: "center", gap: "7px", padding: "8px 15px", borderRadius: "9px", border: "none", cursor: "pointer",
      backgroundColor: active ? "var(--surface-1)" : "transparent", color: active ? "var(--ink)" : "var(--ink-muted)",
      fontFamily: SANS, fontSize: "13.5px", fontWeight: 600, boxShadow: active ? "0 1px 2px rgba(0,0,0,.05)" : "none",
    }}>
      <i className={`ph${active ? "-fill" : ""} ${icon}`} style={{ fontSize: "15px", color: active ? ROSE : "var(--ink-subtle)" }} aria-hidden="true" /> {label}
      {count > 0 && <span style={{ fontFamily: MONO, fontSize: "11px", color: active ? "var(--ink-muted)" : "var(--ink-subtle)" }}>{count}</span>}
    </button>
  );
}

// ─── Companies (won accounts + site-mined customers) ─────────────────────────────

function Companies({ won, mined, onOpenAccount, onNavigate }: {
  won: WonCompany[]; mined: MinedCustomer[];
  onOpenAccount?: (a: { id: string; name: string }) => void;
  onNavigate: (tab: CockpitTab) => void;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "30px" }}>
      <section>
        <SectionLabel>Won ({won.length})</SectionLabel>
        {won.length === 0 ? (
          <Empty icon="ph-trophy" text="No customers yet. Mark an account as won and it shows here." action={<button onClick={() => onNavigate("accounts")} style={linkBtn}>Go to accounts →</button>} />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {won.map((c) => (
              <button
                key={c.id}
                onClick={() => onOpenAccount?.({ id: c.id, name: c.name })}
                className="ws-row"
                style={rowBtn}
              >
                <Logo name={c.name} url={c.url} size={34} />
                <div style={{ flex: 1, minWidth: 0, textAlign: "left" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "9px", flexWrap: "wrap" }}>
                    <span style={{ fontFamily: SANS, fontSize: "14px", fontWeight: 600, color: "var(--ink)" }}>{c.name}</span>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "9.5px", fontWeight: 700, color: "var(--good)", padding: "2px 7px", borderRadius: "999px", backgroundColor: "var(--good-tint)", border: "1px solid var(--good-line)" }}>
                      <i className="ph-fill ph-seal-check" style={{ fontSize: "10px" }} aria-hidden="true" />Customer
                    </span>
                  </div>
                  <p style={{ margin: "3px 0 0", fontSize: "12.5px", color: "var(--ink-muted)" }}>{c.topSignal}{c.since ? ` · won ${fmtDate(c.since)}` : ""}</p>
                </div>
                <i className="ph ph-arrow-right" style={{ fontSize: "14px", color: "var(--ink-subtle)", flexShrink: 0 }} aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </section>

      <section>
        <SectionLabel>Named on your site ({mined.length})</SectionLabel>
        {mined.length === 0 ? (
          <Empty icon="ph-globe" text="We did not find customer logos on your website. Add them in Settings and they appear here." />
        ) : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            {mined.map((c, i) => (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: "10px", padding: "10px 13px", border: "1px solid var(--border-subtle)", borderRadius: "11px", backgroundColor: "var(--surface-1)", maxWidth: "320px" }}>
                <Logo name={c.name} size={28} radius={7} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontFamily: SANS, fontSize: "13px", fontWeight: 600, color: "var(--ink)" }}>{c.name}</div>
                  {c.note && <div style={{ fontSize: "11.5px", color: "var(--ink-subtle)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.note}</div>}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

// ─── Contacts (one real, nameable person per account) ────────────────────────────

function Contacts({ rows, confirmedN, onOpenAccount }: {
  rows: ContactRow[]; confirmedN: number;
  onOpenAccount?: (a: { id: string; name: string }) => void;
}) {
  if (rows.length === 0) {
    return <Empty icon="ph-users" text="No nameable contacts yet. Public signal names the people who fork or star you; confirmed buyer contacts come through the worker. Run a scan to surface them." />;
  }
  return (
    <div>
      <p style={{ margin: "0 0 14px", fontSize: "12.5px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>
        {rows.length} {rows.length === 1 ? "person" : "people"} across your pipeline
        {confirmedN > 0 ? `, ${confirmedN} a confirmed buyer contact` : ""}. One per account, the strongest we can name.
      </p>
      <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
        {rows.map((r, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: "12px", padding: "12px 14px", border: "1px solid var(--border-subtle)", borderRadius: "12px", backgroundColor: "var(--surface-1)" }}>
            <Logo name={r.accountName} url={r.accountUrl} size={34} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "9px", flexWrap: "wrap" }}>
                <span style={{ fontFamily: SANS, fontSize: "14px", fontWeight: 600, color: "var(--ink)" }}>{r.name}</span>
                {r.kind === "confirmed" && (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "9.5px", fontWeight: 700, color: ROSE, padding: "2px 7px", borderRadius: "999px", backgroundColor: `color-mix(in srgb, ${ROSE} 12%, transparent)`, border: `1px solid color-mix(in srgb, ${ROSE} 30%, transparent)` }}>
                    <i className="ph-fill ph-user-check" style={{ fontSize: "10px" }} aria-hidden="true" />Confirmed buyer
                  </span>
                )}
              </div>
              <p style={{ margin: "3px 0 0", fontSize: "12.5px", color: "var(--ink-muted)" }}>
                {r.title ? `${r.title} · ` : r.label ? `${r.label} your repo · ` : ""}{r.accountName}
                {r.at ? ` · ${fmtDate(r.at)}` : ""}
              </p>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "6px", flexShrink: 0 }}>
              {r.linkedinUrl && <IconLink href={r.linkedinUrl} icon="ph-linkedin-logo" title="LinkedIn" />}
              {r.handle && <IconLink href={`https://github.com/${r.handle}`} icon="ph-github-logo" title={`@${r.handle}`} />}
              <TierBadge score={r.score} size="sm" />
              <button onClick={() => onOpenAccount?.({ id: r.accountId, name: r.accountName })} title="Open the read" aria-label="Open the read" style={{ background: "none", border: "none", cursor: "pointer", padding: "4px", display: "flex", color: "var(--ink-subtle)" }}>
                <i className="ph ph-arrow-right" style={{ fontSize: "14px" }} aria-hidden="true" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function IconLink({ href, icon, title }: { href: string; icon: string; title: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" title={title} style={{ display: "flex", padding: "4px", color: "var(--ink-subtle)" }}>
      <i className={`ph ${icon}`} style={{ fontSize: "15px" }} aria-hidden="true" />
    </a>
  );
}

// ─── Atoms ───────────────────────────────────────────────────────────────────────

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "12px" }}>{children}</div>;
}

function Empty({ icon, text, action }: { icon: string; text: string; action?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: "10px", padding: "22px", border: "1px dashed var(--border)", borderRadius: "12px", backgroundColor: "var(--surface-2)" }}>
      <i className={`ph ${icon}`} style={{ fontSize: "20px", color: "var(--ink-subtle)" }} aria-hidden="true" />
      <p style={{ margin: 0, fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.55, maxWidth: "520px" }}>{text}</p>
      {action}
    </div>
  );
}

function LoadingRows() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} style={{ display: "flex", alignItems: "center", gap: "12px", padding: "12px 14px", border: "1px solid var(--border-subtle)", borderRadius: "12px" }}>
          <Skeleton w={34} h={34} r={9} />
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "7px" }}>
            <Skeleton w="35%" h={13} />
            <Skeleton w="55%" h={11} />
          </div>
        </div>
      ))}
    </div>
  );
}

const rowBtn: React.CSSProperties = {
  display: "flex", alignItems: "center", gap: "12px", width: "100%", padding: "12px 14px",
  border: "1px solid var(--border-subtle)", borderRadius: "12px", backgroundColor: "var(--surface-1)", cursor: "pointer",
};

const linkBtn: React.CSSProperties = {
  background: "none", border: "none", padding: 0, cursor: "pointer",
  fontFamily: SANS, fontSize: "13px", fontWeight: 600, color: "var(--blue)",
};
