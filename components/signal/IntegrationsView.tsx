"use client";

// Integrations tab. One LIVE integration (Slack alerts via an incoming webhook,
// fired by the daily rescan) plus honest "Request access" cards for the ones we
// have not built yet (CRM / product analytics / outreach), which record demand so
// we build the right one next. Mirrors the Settings save pattern (GET on mount,
// PATCH to save). Real data only, no faked-live integrations. No em-dashes.
// Full-bleed (own left sidebar) so it matches the main tabs, no centered side gaps.

import { useCallback, useEffect, useState } from "react";
import { Skeleton, SkeletonText } from "./craft";
import { CockpitNav } from "./CockpitNav";

const MONO = "var(--font-geist-mono)";
type Nav = "companion" | "accounts" | "ask" | "signals" | "competitor-signals" | "integrations" | "import" | "agent" | "playbook" | "customers" | "settings";

interface Config { slackWebhookUrl?: string; slackEnabled?: boolean; requested?: string[] }

const REQUESTABLE: { key: string; name: string; category: string; icon: string; desc: string }[] = [
  { key: "hubspot", name: "HubSpot", category: "CRM", icon: "ph-kanban", desc: "See if an account is already in your pipeline or a customer, and push hot ones in." },
  { key: "posthog", name: "PostHog", category: "Product analytics", icon: "ph-chart-line-up", desc: "Connect a stargazer to whether they actually signed up and activated in your product." },
  { key: "gmail", name: "Gmail", category: "Outreach", icon: "ph-envelope-simple", desc: "Send the drafted message and track replies without leaving DevSignal." },
];

async function readJson(res: Response): Promise<Record<string, unknown>> {
  const text = await res.text();
  try { return JSON.parse(text) as Record<string, unknown>; }
  catch { throw new Error(res.ok ? "Unexpected response." : `Request failed (${res.status}).`); }
}

export function IntegrationsView({ accessToken, email, onNavigate }: { accessToken: string; email: string; onNavigate: (tab: Nav) => void }) {
  const [url, setUrl] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [requested, setRequested] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [test, setTest] = useState<"idle" | "sending" | "ok" | "fail">("idle");
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const auth = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/signal/integrations", { headers: auth });
      const data = await readJson(res);
      const cfg = (data.integrations as Config | null) ?? null;
      setUrl(cfg?.slackWebhookUrl ?? "");
      setEnabled(Boolean(cfg?.slackEnabled));
      setRequested(cfg?.requested ?? []);
    } catch { /* leave defaults */ }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  useEffect(() => { void load(); }, [load]);

  async function saveSlack(nextEnabled: boolean) {
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/signal/integrations", {
        method: "PATCH", headers: auth,
        body: JSON.stringify({ slackWebhookUrl: url.trim(), slackEnabled: nextEnabled }),
      });
      const data = await readJson(res);
      if (data.error) { setMsg({ tone: "err", text: String(data.error) }); setSaving(false); return; }
      const cfg = data.integrations as Config;
      setEnabled(Boolean(cfg.slackEnabled));
      setMsg({ tone: "ok", text: nextEnabled ? "Slack connected. You will get a ping when something high-value appears." : "Saved." });
    } catch (e) {
      setMsg({ tone: "err", text: e instanceof Error ? e.message : "Could not save." });
    }
    setSaving(false);
  }

  async function sendTest() {
    if (test === "sending") return;
    setTest("sending");
    setMsg(null);
    try {
      const res = await fetch("/api/signal/integrations", { method: "POST", headers: auth, body: JSON.stringify({ slackWebhookUrl: url.trim() }) });
      const data = await readJson(res);
      if (data.ok) { setTest("ok"); setMsg({ tone: "ok", text: "Test sent. Check your Slack channel." }); }
      else { setTest("fail"); setMsg({ tone: "err", text: String(data.error ?? "Slack rejected the message.") }); }
    } catch {
      setTest("fail"); setMsg({ tone: "err", text: "Could not reach Slack." });
    }
    setTimeout(() => setTest("idle"), 2500);
  }

  async function toggleRequest(key: string) {
    const next = requested.includes(key) ? requested.filter((k) => k !== key) : [...requested, key];
    setRequested(next); // optimistic
    try {
      await fetch("/api/signal/integrations", { method: "PATCH", headers: auth, body: JSON.stringify({ requested: next }) });
    } catch { /* keep optimistic state; next load reconciles */ }
  }

  const connected = enabled && !!url.trim();

  return (
    <div style={{ minHeight: "100vh", backgroundColor: "var(--canvas)", fontFamily: "var(--font-geist-sans)", color: "var(--ink)" }}>
      <div style={{ width: "100%", display: "flex", alignItems: "stretch", minHeight: "100vh" }}>
        <CockpitNav active="integrations" email={email} onNavigate={onNavigate} />

        <main style={{ flex: 1, minWidth: 0 }}>
          <div style={{ padding: "26px 30px 48px", maxWidth: "640px", display: "flex", flexDirection: "column", gap: "26px" }}>
            <div>
              <h1 style={{ margin: "0 0 6px", fontSize: "26px", fontWeight: 700, letterSpacing: "-0.03em", color: "var(--ink)" }}>Integrations</h1>
              <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-muted)" }}>
                Connect DevSignal to where your team already works. Slack is live, the rest are on the way.
              </p>
            </div>

            {loading ? <IntegrationsSkeleton /> : <>
            {/* Slack — the live integration */}
            <section style={{ border: "1px solid var(--border)", borderRadius: "14px", backgroundColor: "var(--surface-1)", padding: "20px", boxShadow: "0 1px 2px rgba(0,0,0,.03)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "11px", marginBottom: "6px" }}>
                <div style={{ width: "34px", height: "34px", borderRadius: "9px", backgroundColor: "var(--good-tint)", border: "1px solid var(--good-line)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <i className="ph-fill ph-slack-logo" style={{ fontSize: "17px", color: "var(--good)" }} aria-hidden="true" />
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <span style={{ fontSize: "14.5px", fontWeight: 700, color: "var(--ink)" }}>Slack</span>
                    <Badge tone={connected ? "good" : "neutral"}>{connected ? "Connected" : "Live"}</Badge>
                  </div>
                  <p style={{ margin: "2px 0 0", fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.45 }}>
                    Get a ping the moment a high-conviction account or a new public trigger appears. Fired daily by the background rescan.
                  </p>
                </div>
              </div>

              <label style={{ display: "block", fontSize: "10.5px", fontWeight: 600, color: "var(--ink-subtle)", margin: "16px 0 7px" }}>
                Incoming webhook URL
              </label>
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://hooks.slack.com/services/..."
                spellCheck={false}
                style={{ width: "100%", fontFamily: MONO, fontSize: "12.5px", color: "var(--ink)", backgroundColor: "var(--surface-2)", border: "1px solid var(--border)", borderRadius: "9px", padding: "10px 12px", outline: "none", boxSizing: "border-box" }}
              />
              <p style={{ margin: "7px 0 0", fontSize: "12px", color: "var(--ink-subtle)", lineHeight: 1.5 }}>
                Create an incoming webhook in Slack (
                <a href="https://api.slack.com/messaging/webhooks" target="_blank" rel="noopener noreferrer" style={{ color: "var(--blue)", textDecoration: "none" }}>how to do this</a>
                ), then paste the URL here.
              </p>

              <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "16px", flexWrap: "wrap" }}>
                <button onClick={() => void saveSlack(true)} disabled={saving || !url.trim()} className="ds-press" style={{
                  display: "inline-flex", alignItems: "center", gap: "7px",
                  backgroundColor: "var(--blue)", color: "#fff", border: "none", borderRadius: "9px", padding: "9px 16px",
                  fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600,
                  cursor: saving || !url.trim() ? "default" : "pointer", boxShadow: "var(--accent-shadow)", opacity: !url.trim() ? 0.6 : 1,
                }}>
                  <i className="ph-fill ph-plugs-connected" style={{ fontSize: "14px" }} aria-hidden="true" />
                  {connected ? "Update" : "Connect Slack"}
                </button>
                <button onClick={() => void sendTest()} disabled={test === "sending" || !url.trim()} className="ds-press" style={{
                  display: "inline-flex", alignItems: "center", gap: "7px",
                  backgroundColor: "var(--surface-1)", color: "var(--ink)", border: "1px solid var(--border)", borderRadius: "9px", padding: "9px 14px",
                  fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, cursor: test === "sending" || !url.trim() ? "default" : "pointer",
                }}>
                  <i className={`ph ${test === "sending" ? "ph-spinner-gap" : "ph-paper-plane-tilt"}`} style={{ fontSize: "14px", animation: test === "sending" ? "spin-slow 700ms linear infinite" : undefined }} aria-hidden="true" />
                  {test === "sending" ? "Sending…" : "Send test"}
                </button>
                {connected && (
                  <button onClick={() => void saveSlack(false)} disabled={saving} style={{ background: "none", border: "none", cursor: "pointer", fontSize: "12.5px", fontWeight: 500, color: "var(--ink-subtle)", fontFamily: "var(--font-geist-sans)" }}>
                    Turn off alerts
                  </button>
                )}
              </div>

              {msg && (
                <p style={{ margin: "12px 0 0", fontSize: "12.5px", fontWeight: 500, color: msg.tone === "ok" ? "var(--good)" : "var(--danger)" }}>{msg.text}</p>
              )}
            </section>

            {/* Request access — the ones we have not built */}
            <section>
              <div style={{ fontSize: "10.5px", fontWeight: 600, color: "var(--ink-subtle)", marginBottom: "12px" }}>
                On the roadmap
              </div>
              <p style={{ margin: "0 0 14px", fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
                We are building these next. Tap request and we will prioritise the ones the most people want.
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {REQUESTABLE.map((it) => {
                  const isReq = requested.includes(it.key);
                  return (
                    <div key={it.key} style={{ display: "flex", alignItems: "flex-start", gap: "13px", padding: "15px 16px", borderRadius: "12px", border: "1px solid var(--border)", backgroundColor: "var(--surface-1)" }}>
                      <div style={{ width: "34px", height: "34px", borderRadius: "9px", backgroundColor: "var(--surface-3)", border: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                        <i className={`ph ${it.icon}`} style={{ fontSize: "16px", color: "var(--ink-muted)" }} aria-hidden="true" />
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                          <span style={{ fontSize: "13.5px", fontWeight: 700, color: "var(--ink)" }}>{it.name}</span>
                          <Badge tone="neutral">{it.category}</Badge>
                        </div>
                        <p style={{ margin: "3px 0 0", fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.45 }}>{it.desc}</p>
                      </div>
                      <button onClick={() => void toggleRequest(it.key)} className="ds-press" style={{
                        flexShrink: 0, display: "inline-flex", alignItems: "center", gap: "6px",
                        fontSize: "12.5px", fontWeight: 600, padding: "7px 12px", borderRadius: "8px", cursor: "pointer", fontFamily: "var(--font-geist-sans)",
                        border: isReq ? "1px solid var(--good-line)" : "1px solid var(--border)",
                        backgroundColor: isReq ? "var(--good-tint)" : "var(--surface-1)",
                        color: isReq ? "var(--good)" : "var(--ink-muted)",
                      }}>
                        <i className={`ph ${isReq ? "ph-check" : "ph-plus"}`} style={{ fontSize: "13px" }} aria-hidden="true" />
                        {isReq ? "Requested" : "Request"}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
            </>}
          </div>
        </main>
      </div>
    </div>
  );
}

// Loading placeholder that mirrors the Slack card + roadmap rows, so the form fills
// in calmly instead of snapping from an empty default.
function IntegrationsSkeleton() {
  return (
    <>
      <section style={{ border: "1px solid var(--border)", borderRadius: "14px", backgroundColor: "var(--surface-1)", padding: "20px", display: "flex", flexDirection: "column", gap: "14px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "11px" }}>
          <Skeleton w={34} h={34} r={9} />
          <div style={{ flex: 1 }}><Skeleton w={120} h={14} /><div style={{ marginTop: "7px" }}><SkeletonText lines={1} lastWidth="80%" /></div></div>
        </div>
        <Skeleton w="100%" h={40} r={9} />
        <div style={{ display: "flex", gap: "10px" }}><Skeleton w={140} h={34} r={9} /><Skeleton w={110} h={34} r={9} /></div>
      </section>
      <section style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        <Skeleton w={120} h={11} />
        {[0, 1, 2].map((i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: "13px", padding: "15px 16px", borderRadius: "12px", border: "1px solid var(--border)", backgroundColor: "var(--surface-1)" }}>
            <Skeleton w={34} h={34} r={9} />
            <div style={{ flex: 1 }}><Skeleton w={110} h={13} /><div style={{ marginTop: "6px" }}><SkeletonText lines={1} lastWidth="70%" /></div></div>
            <Skeleton w={86} h={32} r={8} />
          </div>
        ))}
      </section>
    </>
  );
}

function Badge({ children, tone }: { children: React.ReactNode; tone: "good" | "neutral" }) {
  const styles = tone === "good"
    ? { backgroundColor: "var(--good-tint)", color: "var(--good)", border: "1px solid var(--good-line)" }
    : { backgroundColor: "var(--surface-3)", color: "var(--ink-subtle)", border: "1px solid var(--border)" };
  return (
    <span style={{ fontSize: "10px", fontWeight: 700, padding: "2px 7px", borderRadius: "999px", ...styles }}>
      {children}
    </span>
  );
}

