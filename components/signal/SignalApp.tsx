"use client";

// The unified product shell — one Home you live in, nav tabs you drill into,
// and a public read front door for signed-out visitors (spec §5/§7).
// Routing is the deterministic state machine in lib/signal/routing.ts:
//   signed out  → read front door (acquisition, no gate)
//   signed in   → cockpit shell; brand-new accounts auto-land on "your-read"
//   every return → straight to Home (or wherever tab was left)
// "Your read" is a permanent nav tab that hosts the signed-in read flow for
// new users and the persisted baseline read for returning ones.

import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { getAuthClient, signInWithGoogle, signOut, type Session } from "@/lib/signal/auth-client";
import { resolveRoute, type AuthPhase } from "@/lib/signal/routing";
import { SignalsView } from "./SignalsView";
import { YourReadHome } from "./YourReadHome";
import { FocusView } from "./FocusView";
import { CompareView } from "./CompareView";
import { ChatView } from "./ChatView";
import { GtmContextPanel } from "./GtmContextPanel";
import { HomeView } from "./HomeView";
import { YourReadView } from "./YourReadView";
import { AccountDeepDive } from "./AccountDeepDive";
import { AccountsTable } from "./AccountsTable";
import { RelationshipsView } from "./RelationshipsView";
import { IntegrationsView } from "./IntegrationsView";
import { CompetitorSignals } from "./CompetitorSignals";
import { ImportView } from "./ImportView";
import { AgentView } from "./AgentView";
import { PlaybookView } from "./PlaybookView";
import { CockpitNav, type CockpitTab } from "./CockpitNav";
import { Skeleton } from "./craft";
import { RepoReadFlow } from "@/components/read/RepoReadFlow";

type AuthState = "loading" | "out" | "in";
type TabKey = "home" | "your-read" | "signals" | "companion" | "accounts" | "customers" | "import" | "agent" | "playbook" | "focus" | "compare" | "ask" | "competitor-signals" | "integrations" | "settings";

// Tabs that stay mounted once visited (back-navigation keeps their state).
const DEPTH_TABS: TabKey[] = ["your-read", "signals", "companion", "accounts", "customers", "import", "agent", "playbook", "focus", "compare", "ask", "competitor-signals", "integrations", "settings"];

// LOCAL-ONLY dev bypass (mirrors the server's userIdFromRequest). Dead on Vercel
// (NODE_ENV="production"). When on, login is disabled: we mint a fake session and
// "sign in" re-enters instantly instead of hitting Google OAuth.
const DEV_BYPASS = process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_DEV_AUTH_BYPASS === "1";
function devSession(): Session {
  // Cosmetic only (the server dev bypass resolves DEV_USER_ID, not this). Kept a static
  // literal so no real email is ever inlined into the client bundle (NEXT_PUBLIC_DEV_EMAIL removed).
  return { access_token: "dev-bypass", user: { email: "dev@local" } } as unknown as Session;
}

export function SignalApp() {
  const [state, setState] = useState<AuthState>("loading");
  const [session, setSession] = useState<Session | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  // Cockpit nav + drill-down state
  // Companion is the primary surface: it is the first nav item and the default landing
  // tab for returning users (brand-new accounts are redirected to "your-read" on boot).
  const [tab, setTab] = useState<TabKey>("companion");
  const [visited, setVisited] = useState<Set<TabKey>>(new Set<TabKey>(["companion"]));
  // The deep-dive self-fetches the account's evidence by id, so the shell only
  // needs the id + name to open it (HomeView's richer call still satisfies this).
  // `from` records the origin surface so the deep-dive highlights the right rail item
  // + breadcrumb (opening a contact from Customers should not read as "Accounts").
  const [openAccount, setOpenAccount] = useState<{ id: string; name: string; from?: CockpitTab } | null>(null);
  // Bumped when the already-active Agent tab is re-clicked, so AgentView returns to its
  // job picker (its state is kept mounted, so nav alone would not reset it).
  const [agentReset, setAgentReset] = useState(0);
  // Open/close the deep-dive with a View Transition (a smooth crossfade between the
  // home and the deep-dive). Feature-gated + reduced-motion-gated; falls back to an
  // instant swap where unsupported. flushSync makes React commit inside the transition.
  const openDeepDive = (a: { id: string; name: string } | null) => {
    // The full-bleed tab active at open time IS the origin; the standard-shell tabs
    // (home / your-read / focus / compare) map to the "Read" rail item.
    const from: CockpitTab = tab === "home" || tab === "your-read" || tab === "focus" || tab === "compare" ? "companion" : tab;
    const next = a ? { ...a, from } : null;
    const doc = document as Document & { startViewTransition?: (cb: () => void) => void };
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (doc.startViewTransition && !reduce) doc.startViewTransition(() => flushSync(() => setOpenAccount(next)));
    else setOpenAccount(next);
  };

  // Routing signals: the boot read tells us whether this account has any history.
  const [boot, setBoot] = useState<{ hasScanned: boolean; hasAccounts: boolean; hasBaseline: boolean } | null>(null);

  // ── Auth ────────────────────────────────────────────────────────────────────
  useEffect(() => {
    // LOCAL-ONLY auth bypass (mirrors the server's userIdFromRequest bypass). Only
    // under `next dev` (NODE_ENV !== "production") AND when NEXT_PUBLIC_DEV_AUTH_BYPASS=1.
    // Vercel builds with NODE_ENV="production", so this is dead code on any deploy.
    // The fake token is never validated server-side (it resolves DEV_USER_ID instead).
    if (DEV_BYPASS) {
      setSession(devSession());
      setState("in");
      setReady(true);
      return;
    }

    const supa = getAuthClient();
    if (!supa) { setState("out"); setReady(true); setError("Auth isn't configured for this deployment yet."); return; }

    supa.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setState(data.session ? "in" : "out");
      setReady(true);
    });

    const { data: sub } = supa.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      setState(s ? "in" : "out");
      setReady(true);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  // ── Boot read: does this account have any history? ──────────────────────────
  // Also flushes any pending frontdoor read from sessionStorage (the public
  // /analyze path still uses the sessionStorage bridge for signed-out reads).
  // Brand-new accounts (no baseline, no scans, no accounts) are auto-landed
  // on the "your-read" tab so they run the read inside the shell.
  useEffect(() => {
    if (state !== "in" || !session) { setBoot(null); return; }
    let cancelled = false;
    (async () => {
      // Flush pending frontdoor read (written by RepoReadFlow before OAuth redirect)
      try {
        const raw = sessionStorage.getItem("ds:pending_read");
        if (raw) {
          const res = await fetch("/api/signal/baseline", {
            method: "POST",
            headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
            body: raw,
          });
          if (res.ok) sessionStorage.removeItem("ds:pending_read");
        }
      } catch { /* fail silently; next boot retries */ }

      if (cancelled) return;

      try {
        const res = await fetch("/api/signal/home", { headers: { Authorization: `Bearer ${session.access_token}` } });
        if (!res.ok) {
          if (!cancelled) setBoot({ hasScanned: false, hasAccounts: false, hasBaseline: false });
          return;
        }
        const d = await res.json();
        if (cancelled) return;

        const hasScanned = (d.scanCount ?? 0) > 0;
        const hasAccounts = (d.counts?.total ?? 0) > 0;
        const hasBaseline = !!d.baseline;

        setBoot({ hasScanned, hasAccounts, hasBaseline });

        // Brand-new account: no baseline, no scans, no accounts → land on "your-read"
        if (!hasBaseline && !hasScanned && !hasAccounts) {
          setVisited(prev => new Set(prev).add("your-read"));
          setTab("your-read");
        }
      } catch {
        if (!cancelled) setBoot({ hasScanned: false, hasAccounts: false, hasBaseline: false });
      }
    })();
    return () => { cancelled = true; };
  }, [state, session]);

  function goTab(next: TabKey) {
    // Re-clicking the active Agent tab returns it to the job picker (its internal state
    // is kept mounted, so without this you would stay stuck on a plan or receipt).
    if (next === "agent" && tab === "agent") setAgentReset((k) => k + 1);
    if (DEPTH_TABS.includes(next)) {
      setVisited((prev) => (prev.has(next) ? prev : new Set(prev).add(next)));
    }
    setTab(next);
  }

  async function handleGoogle() {
    if (!ready) return;
    // Dev bypass: login is disabled, so "sign in" just re-enters with the fake session.
    if (DEV_BYPASS) { setSession(devSession()); setState("in"); return; }
    setSigningIn(true);
    setError(null);
    const { error } = await signInWithGoogle();
    if (error) { setError(error); setSigningIn(false); }
  }

  async function handleSignOut() {
    try { await signOut(); } catch { /* no real session under the dev bypass */ }
    // Clear local state so the UI returns to signed-out even under the bypass, where
    // the fake session isn't managed by supabase's onAuthStateChange. A reload (or the
    // dev "sign in") brings you straight back in.
    setSession(null);
    setState("out");
    setBoot(null);
    setTab("companion");
  }

  const authPhase: AuthPhase = state === "loading" ? "loading" : state === "in" ? "signedIn" : "signedOut";

  const surface = state === "in" && boot === null
    ? "loading"
    : resolveRoute({
        auth: authPhase,
        hasScanned: boot?.hasScanned ?? false,
        hasAccounts: boot?.hasAccounts ?? false,
        hasBaseline: boot?.hasBaseline ?? false,
      });

  const accessToken = session?.access_token ?? "";

  // ── Loading ───────────────────────────────────────────────────────────────
  if (surface === "loading") return <CockpitBootSkeleton email={session?.user?.email ?? ""} />;

  // ── Signed out — the read front door ────────────────────────────────────────
  if (surface === "front-door") {
    return (
      <FrontDoor
        ready={ready}
        signingIn={signingIn}
        error={error}
        onGoogle={handleGoogle}
      />
    );
  }

  // ── Cockpit shell (all signed-in states) ────────────────────────────────────
  const email = session?.user?.email ?? "";

  // The full-bleed cockpit tabs each own a full-screen layout (their own sidebar).
  // They are kept MOUNTED and shown/hidden (display toggle) so switching tabs is
  // instant and never reloads their data or loses state. The deep-dive overlays
  // them; the standard left-sidebar shell (home / your-read run flow / focus /
  // compare / settings) hides while a full-bleed tab or the deep-dive is active.
  const onFullbleed = tab === "companion" || tab === "import" || tab === "agent" || tab === "playbook" || tab === "ask" || tab === "accounts" || tab === "customers" || tab === "signals" || tab === "competitor-signals" || tab === "integrations";
  const fbStyle = (active: boolean): React.CSSProperties => ({ display: active && !openAccount ? "block" : "none", margin: "-48px -24px -80px" });

  return (
    <>
      {visited.has("companion") && (
        <div style={fbStyle(tab === "companion")}>
          <YourReadHome accessToken={accessToken} email={email} onNavigate={(t) => goTab(t)} onOpenAccount={(a) => openDeepDive(a)} />
        </div>
      )}
      {visited.has("import") && (
        <div style={fbStyle(tab === "import")}>
          <ImportView accessToken={accessToken} email={email} onNavigate={(t) => goTab(t)} onOpenAccount={(a) => openDeepDive(a)} />
        </div>
      )}
      {visited.has("agent") && (
        <div style={fbStyle(tab === "agent")}>
          <AgentView accessToken={accessToken} email={email} resetSignal={agentReset} onNavigate={(t) => goTab(t)} onOpenAccount={(a) => openDeepDive(a)} />
        </div>
      )}
      {visited.has("playbook") && (
        <div style={fbStyle(tab === "playbook")}>
          <PlaybookView accessToken={accessToken} email={email} onNavigate={(t) => goTab(t)} />
        </div>
      )}
      {visited.has("ask") && (
        <div style={fbStyle(tab === "ask")}>
          <ChatView accessToken={accessToken} email={email} onNavigate={(t) => goTab(t)} />
        </div>
      )}
      {visited.has("accounts") && (
        <div style={fbStyle(tab === "accounts")}>
          <AccountsTable accessToken={accessToken} email={email} onNavigate={(t) => goTab(t)} onOpenAccount={(a) => openDeepDive(a)} />
        </div>
      )}
      {visited.has("customers") && (
        <div style={fbStyle(tab === "customers")}>
          <RelationshipsView accessToken={accessToken} email={email} onNavigate={(t) => goTab(t)} onOpenAccount={(a) => openDeepDive(a)} />
        </div>
      )}
      {visited.has("signals") && (
        <div style={fbStyle(tab === "signals")}>
          <SignalsView accessToken={accessToken} email={email} onNavigate={(t) => goTab(t)} onOpenAccount={(a) => openDeepDive(a)} />
        </div>
      )}
      {visited.has("competitor-signals") && (
        <div style={fbStyle(tab === "competitor-signals")}>
          <CompetitorSignals accessToken={accessToken} email={email} onNavigate={(t) => goTab(t)} onOpenAccount={(a) => openDeepDive(a)} />
        </div>
      )}
      {visited.has("integrations") && (
        <div style={fbStyle(tab === "integrations")}>
          <IntegrationsView accessToken={accessToken} email={email} onNavigate={(t) => goTab(t)} />
        </div>
      )}

      {/* Account deep-dive overlays full-bleed when an account is open (own 3-col layout).
          Reached from "Your read" / Accounts; closing returns to the still-mounted tab. */}
      {openAccount && (
        <div style={{ margin: "-48px -24px -80px" }}>
          <AccountDeepDive
            key={openAccount.id}
            id={openAccount.id}
            name={openAccount.name}
            origin={openAccount.from ?? "accounts"}
            accessToken={accessToken}
            email={email}
            onNavigate={(t) => { setOpenAccount(null); goTab(t); }}
            onClose={() => openDeepDive(null)}
          />
        </div>
      )}

      {/* Standard shell — home / your-read run flow / focus / compare / settings.
          Now full-bleed with the shared rail so nav is identical to the depth tabs.
          Hidden (but mounted) while a full-bleed tab or the deep-dive is active. */}
      <div style={{ display: onFullbleed || !!openAccount ? "none" : "block", margin: "-48px -24px -80px", backgroundColor: "var(--canvas)", minHeight: "100vh" }}>
        <div style={{ display: "flex", alignItems: "stretch", minHeight: "100vh" }}>
          <CockpitNav active={tab === "your-read" || tab === "home" ? "companion" : tab} email={email} onNavigate={(t) => goTab(t)} />

          <main style={{ flex: 1, minWidth: 0, padding: "40px max(24px, 3vw) 80px" }}>
            <div style={{ maxWidth: "1120px", margin: "0 auto", width: "100%" }}>
              {tab === "home" && (
                <HomeView
                  accessToken={accessToken}
                  onOpenAccount={(a) => openDeepDive(a)}
                  onNavigate={(t) => goTab(t)}
                />
              )}

              {/* "Your read" — always available; shows run flow or saved read */}
              {visited.has("your-read") && (
                <div style={{ display: tab === "your-read" ? "block" : "none" }}>
                  <YourReadView
                    accessToken={accessToken}
                    hasBaseline={boot?.hasBaseline ?? false}
                    onBaselineSaved={() => {
                      setBoot(prev => prev
                        ? { ...prev, hasBaseline: true }
                        : { hasScanned: false, hasAccounts: false, hasBaseline: true }
                      );
                      goTab("companion");
                    }}
                  />
                </div>
              )}

              {/* Depth tabs: mounted once visited, shown/hidden so results survive nav */}
              {visited.has("focus") && (
                <div style={{ display: tab === "focus" ? "block" : "none" }}>
                  <FocusView accessToken={accessToken} />
                </div>
              )}
              {visited.has("compare") && (
                <div style={{ display: tab === "compare" ? "block" : "none" }}>
                  <CompareView accessToken={accessToken} />
                </div>
              )}
              {visited.has("settings") && (
                <div style={{ display: tab === "settings" ? "block" : "none" }}>
                  <SettingsView email={email} accessToken={accessToken} onSignOut={handleSignOut} />
                </div>
              )}
            </div>
          </main>
        </div>
      </div>
    </>
  );
}

// ─── Scorecard front door (signed-out acquisition surface) ──────────────────────

function FrontDoor({ ready, signingIn, error, onGoogle }: {
  ready: boolean; signingIn: boolean; error: string | null; onGoogle: () => void;
}) {
  return (
    <div style={{ maxWidth: "880px", margin: "0 auto", width: "100%", display: "flex", flexDirection: "column", gap: "20px" }}>
      <RepoReadFlow mode="frontdoor" onSignIn={onGoogle} />

      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "8px" }}>
        <button
          onClick={onGoogle}
          disabled={signingIn || !ready}
          style={{
            display: "inline-flex", alignItems: "center", gap: "8px",
            background: "none", border: "none", cursor: signingIn || !ready ? "default" : "pointer",
            fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-subtle)",
            textDecoration: "underline", textUnderlineOffset: "2px",
          }}
        >
          <GoogleMark />
          {signingIn ? "Redirecting…" : !ready ? "Preparing…" : "Already have an account? Sign in directly →"}
        </button>
        {error && (
          <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "12px", color: "var(--danger)" }}>{error}</p>
        )}
        <p style={{ margin: 0, textAlign: "center", fontFamily: "var(--font-geist-sans)", fontSize: "12px", color: "var(--ink-subtle)" }}>
          Your pipeline stays private to your account.
        </p>
      </div>
    </div>
  );
}

// ─── Atoms ─────────────────────────────────────────────────────────────────────

// The app-boot loading state. Instead of a lone pulsing dot (which reads as
// broken), we render the real nav rail immediately and fill the content area
// with calm skeletons, so the cockpit visibly takes shape while boot data loads.
function CockpitBootSkeleton({ email }: { email: string }) {
  return (
    <div style={{ display: "flex", minHeight: "100vh", margin: "-48px -24px -80px", backgroundColor: "var(--canvas)" }}>
      <CockpitNav active="companion" email={email} onNavigate={() => {}} />
      <div style={{ flex: 1, minWidth: 0, padding: "40px 32px 80px" }}>
        <div style={{ maxWidth: "760px" }}>
          <Skeleton w={116} h={11} style={{ marginBottom: "18px" }} />
          <Skeleton w={352} h={26} r={9} style={{ marginBottom: "12px" }} />
          <Skeleton w={476} h={13} style={{ marginBottom: "36px" }} />
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                style={{
                  display: "flex", alignItems: "center", gap: "14px", padding: "18px",
                  borderRadius: "12px", border: "1px solid var(--border-subtle)",
                  backgroundColor: "var(--surface-1)",
                }}
              >
                <Skeleton w={38} h={38} r={9} style={{ flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "9px" }}>
                  <Skeleton w={i % 2 === 0 ? "40%" : "32%"} h={13} />
                  <Skeleton w={i % 2 === 0 ? "70%" : "60%"} h={11} />
                </div>
                <Skeleton w={68} h={22} r={999} style={{ flexShrink: 0 }} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z" />
      <path fill="#FBBC05" d="M3.97 10.72a5.4 5.4 0 0 1 0-3.44V4.95H.96a9 9 0 0 0 0 8.1l3-2.33Z" />
      <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z" />
    </svg>
  );
}

// ─── Dev-only account reset ─────────────────────────────────────────────────────
// Visible only in development (NODE_ENV !== "production"). Wipes all DevSignal
// state for the current user so the first-run flow can be tested repeatedly.

function DevResetButton({ accessToken }: { accessToken: string }) {
  const [status, setStatus] = useState<"idle" | "resetting" | "done" | "error">("idle");

  async function handleReset() {
    if (status === "resetting") return;
    if (!window.confirm("Reset your DevSignal account? This deletes all your signal memory, baseline, and snapshots. Cannot be undone.")) return;
    setStatus("resetting");
    try {
      const res = await fetch("/api/dev/reset", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) {
        const d = await res.json().catch(() => null);
        console.error("[dev/reset]", d);
        setStatus("error");
        setTimeout(() => setStatus("idle"), 2500);
        return;
      }
      setStatus("done");
      setTimeout(() => window.location.reload(), 500);
    } catch (e) {
      console.error("[dev/reset]", e);
      setStatus("error");
      setTimeout(() => setStatus("idle"), 2500);
    }
  }

  const label = status === "resetting" ? "Resetting…" : status === "done" ? "Done — reloading" : status === "error" ? "Error — see console" : "Reset account (dev)";
  return (
    <button
      onClick={handleReset}
      disabled={status === "resetting" || status === "done"}
      style={{
        height: "28px", padding: "0 10px", borderRadius: "6px",
        border: "1px dashed var(--border-strong)",
        backgroundColor: "transparent",
        color: status === "error" ? "var(--danger)" : "var(--ink-subtle)",
        fontFamily: "var(--font-geist-mono)", fontSize: "10px", letterSpacing: "0.04em",
        cursor: status === "idle" ? "pointer" : "default",
        alignSelf: "flex-start", whiteSpace: "nowrap",
      }}
    >
      {label}
    </button>
  );
}

// ─── Dev-only rescan trigger ─────────────────────────────────────────────────
// Visible only in development. Fires the rescan pipeline for the current user's
// baselined repo so the delta UI can be reached without curl. Reloads Home on
// success so the new "Since last time" state renders.

function DevRescanButton({ accessToken }: { accessToken: string }) {
  const [status, setStatus] = useState<"idle" | "running" | "done" | "error">("idle");
  const [note, setNote] = useState<string | null>(null);

  async function handleRescan() {
    if (status === "running") return;
    setStatus("running");
    setNote(null);
    try {
      const res = await fetch("/api/signal/rescan", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) {
        console.error("[dev/rescan]", d);
        setNote(res.status === 404 ? "No baseline — run the read first" : "Error — see console");
        setStatus("error");
        setTimeout(() => { setStatus("idle"); setNote(null); }, 3000);
        return;
      }
      setNote(d?.delta?.isQuiet ? "Quiet — reloading" : "Delta found — reloading");
      setStatus("done");
      setTimeout(() => window.location.reload(), 700);
    } catch (e) {
      console.error("[dev/rescan]", e);
      setNote("Error — see console");
      setStatus("error");
      setTimeout(() => { setStatus("idle"); setNote(null); }, 3000);
    }
  }

  const label = note ?? (status === "running" ? "Rescanning…" : "Rescan now (dev)");
  return (
    <button
      onClick={handleRescan}
      disabled={status === "running" || status === "done"}
      style={{
        height: "28px", padding: "0 10px", borderRadius: "6px",
        border: "1px dashed var(--border-strong)",
        backgroundColor: "transparent",
        color: status === "error" ? "var(--danger)" : "var(--ink-subtle)",
        fontFamily: "var(--font-geist-mono)", fontSize: "10px", letterSpacing: "0.04em",
        cursor: status === "running" || status === "done" ? "default" : "pointer",
        alignSelf: "flex-start", whiteSpace: "nowrap",
      }}
    >
      {label}
    </button>
  );
}

// ─── Settings ─────────────────────────────────────────────────────────────────

function SettingsView({ email, accessToken, onSignOut }: { email: string; accessToken: string; onSignOut: () => void }) {
  return (
    <div style={{ maxWidth: "560px", display: "flex", flexDirection: "column", gap: "28px" }}>
      <div>
        <h2 style={{ margin: "0 0 4px", fontFamily: "var(--font-geist-sans)", fontSize: "16px", fontWeight: 600, color: "var(--ink)" }}>Settings</h2>
        <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-subtle)" }}>Account, your GTM context, and metrics.</p>
      </div>

      <section style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
        <span style={{ fontSize: "10px", color: "var(--ink-placeholder)" }}>Account</span>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px", borderRadius: "10px", border: "1px solid var(--border)", backgroundColor: "var(--surface-2)" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
            <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500, color: "var(--ink)" }}>Signed in</span>
            {email && <span style={{ fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)" }}>{email}</span>}
          </div>
          <button onClick={onSignOut} style={signOutBtn}>Sign out</button>
        </div>
      </section>

      <GtmContextPanel accessToken={accessToken} />

      <McpAccessSection accessToken={accessToken} />

      {process.env.NODE_ENV !== "production" && (
        <section style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
          <span style={{ fontSize: "10px", color: "var(--ink-placeholder)" }}>Developer</span>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <DevResetButton accessToken={accessToken} />
            <DevRescanButton accessToken={accessToken} />
          </div>
        </section>
      )}

      <StartOverSection accessToken={accessToken} />
    </div>
  );
}

// MCP access — mint + manage the per-customer keys an agent uses to call the DevSignal
// tools. The plaintext key is shown ONCE at mint (only its hash is stored). Every call an
// agent makes with the key is attributed to this account + metered (call count, last used).
interface McpKeyItem { masked: string; label: string; createdAt: string | null; lastUsedAt: string | null; callCount: number; revoked: boolean }

function McpAccessSection({ accessToken }: { accessToken: string }) {
  const [keys, setKeys] = useState<McpKeyItem[]>([]);
  const [label, setLabel] = useState("");
  const [fresh, setFresh] = useState<string | null>(null); // the just-minted plaintext key, shown once
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const auth = { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" };

  const load = useCallback(async () => {
    try { const r = await fetch("/api/signal/mcp-key", { headers: { Authorization: `Bearer ${accessToken}` } }); const d = await r.json(); if (Array.isArray(d.keys)) setKeys(d.keys); } catch { /* optional */ }
  }, [accessToken]);
  useEffect(() => { void load(); }, [load]);

  async function mint() {
    if (busy) return; setBusy(true); setFresh(null); setCopied(false);
    try {
      const r = await fetch("/api/signal/mcp-key", { method: "POST", headers: auth, body: JSON.stringify({ label }) });
      const d = await r.json();
      if (d.key) { setFresh(d.key); setLabel(""); }
      if (Array.isArray(d.keys)) setKeys(d.keys);
    } catch { /* keep state */ }
    setBusy(false);
  }
  async function revoke(masked: string) {
    setBusy(true);
    try { const r = await fetch(`/api/signal/mcp-key?id=${encodeURIComponent(masked.slice(-6))}`, { method: "DELETE", headers: auth }); const d = await r.json(); if (Array.isArray(d.keys)) setKeys(d.keys); } catch { /* keep */ }
    setBusy(false);
  }

  const active = keys.filter((k) => !k.revoked);
  return (
    <section style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <span style={{ fontSize: "10px", color: "var(--ink-placeholder)" }}>MCP access</span>
      <div style={{ borderRadius: "10px", border: "1px solid var(--border)", backgroundColor: "var(--surface-2)", padding: "15px 16px", display: "flex", flexDirection: "column", gap: "12px" }}>
        <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "13px", color: "var(--ink-muted)", lineHeight: 1.55 }}>
          Give your agent a key so it can call your DevSignal tools (verify, qualify, find buyers) while it works. Every call is attributed to you and counted. The key is shown once, store it safely.
        </p>

        {fresh && (
          <div style={{ borderRadius: "9px", border: "1px solid var(--blue-border)", backgroundColor: "var(--blue-muted)", padding: "11px 13px", display: "flex", flexDirection: "column", gap: "7px" }}>
            <span style={{ fontSize: "11px", fontWeight: 600, color: "var(--blue)" }}>Your new key (copy it now, it will not be shown again)</span>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <code style={{ flex: 1, fontFamily: "var(--font-geist-mono)", fontSize: "12px", color: "var(--ink)", wordBreak: "break-all" }}>{fresh}</code>
              <button onClick={() => { navigator.clipboard?.writeText(fresh).then(() => setCopied(true)).catch(() => {}); }} style={{ ...signOutBtn, whiteSpace: "nowrap" }}>{copied ? "Copied" : "Copy"}</button>
            </div>
          </div>
        )}

        <div style={{ display: "flex", gap: "8px" }}>
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Label (e.g. Claude Desktop)" style={{ flex: 1, fontFamily: "var(--font-geist-sans)", fontSize: "13px", padding: "8px 11px", borderRadius: "8px", border: "1px solid var(--border)", backgroundColor: "var(--surface-1)", color: "var(--ink)" }} />
          <button onClick={mint} disabled={busy} style={{ backgroundColor: "var(--blue)", color: "#fff", border: "none", borderRadius: "8px", padding: "8px 16px", fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, cursor: busy ? "default" : "pointer", opacity: busy ? 0.6 : 1, whiteSpace: "nowrap" }}>Generate key</button>
        </div>

        {active.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            {active.map((k) => (
              <div key={k.masked} style={{ display: "flex", alignItems: "center", gap: "10px", padding: "9px 11px", borderRadius: "8px", border: "1px solid var(--border-subtle)", backgroundColor: "var(--surface-1)" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontFamily: "var(--font-geist-mono)", fontSize: "12px", color: "var(--ink)" }}>{k.masked}{k.label ? ` · ${k.label}` : ""}</div>
                  <div style={{ fontFamily: "var(--font-geist-sans)", fontSize: "11px", color: "var(--ink-subtle)" }}>{k.callCount} call{k.callCount === 1 ? "" : "s"}{k.lastUsedAt ? ` · last used ${new Date(k.lastUsedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : " · never used"}</div>
                </div>
                <button onClick={() => revoke(k.masked)} disabled={busy} style={signOutBtn}>Revoke</button>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

// Start over — wipe everything for this account and analyze a new company. Confirm-gated
// (two clicks) because it is destructive. On success the page reloads into the first-run.
function StartOverSection({ accessToken }: { accessToken: string }) {
  const [phase, setPhase] = useState<"idle" | "confirm" | "resetting" | "error">("idle");

  async function reset() {
    setPhase("resetting");
    try {
      const res = await fetch("/api/signal/reset", {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      if (!res.ok) { setPhase("error"); return; }
      window.location.reload(); // brand-new account -> the first-run read flow
    } catch {
      setPhase("error");
    }
  }

  return (
    <section style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <span style={{ fontSize: "10px", color: "var(--ink-placeholder)" }}>Start over</span>
      <div style={{ padding: "14px 16px", borderRadius: "10px", border: "1px solid var(--danger)", backgroundColor: "var(--surface-2)" }}>
        <p style={{ margin: "0 0 4px", fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 600, color: "var(--ink)" }}>
          Reset and analyze a new company
        </p>
        <p style={{ margin: "0 0 12px", fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.5 }}>
          Permanently deletes your read, accounts, scans, chat, and history for this account, then starts you fresh. This cannot be undone.
        </p>
        {phase === "idle" && (
          <button onClick={() => setPhase("confirm")} style={dangerBtn}>Start over</button>
        )}
        {phase === "confirm" && (
          <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
            <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", fontWeight: 600, color: "var(--danger)" }}>Delete everything for this account?</span>
            <button onClick={() => void reset()} style={dangerBtn}>Yes, delete it all</button>
            <button onClick={() => setPhase("idle")} style={signOutBtn}>Cancel</button>
          </div>
        )}
        {phase === "resetting" && <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", color: "var(--ink-muted)" }}>Resetting…</span>}
        {phase === "error" && (
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "12.5px", color: "var(--danger)" }}>Could not reset. Try again.</span>
            <button onClick={() => setPhase("confirm")} style={signOutBtn}>Retry</button>
          </div>
        )}
      </div>
    </section>
  );
}

const dangerBtn: CSSProperties = {
  height: "32px", padding: "0 14px", borderRadius: "8px", border: "none",
  backgroundColor: "var(--danger)", color: "#fff", fontFamily: "var(--font-geist-sans)",
  fontSize: "13px", fontWeight: 600, cursor: "pointer", alignSelf: "flex-start",
};

const signOutBtn: CSSProperties = {
  height: "32px", padding: "0 12px", borderRadius: "8px", border: "1px solid var(--border-strong)",
  backgroundColor: "transparent", color: "var(--ink-muted)", fontFamily: "var(--font-geist-sans)",
  fontSize: "13px", fontWeight: 500, cursor: "pointer", alignSelf: "flex-start",
};
