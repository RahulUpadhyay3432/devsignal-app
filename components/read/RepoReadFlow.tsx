"use client";

// The first-run experience (spec §7 Stage 0) — one inline flow, three screens:
//   input → scan → read
// No route hops: the screens swap in place. The scan checklist ticks on real
// stage completion (driven by the /api/read SSE stream); when it finishes the
// checklist fades down and the read fades up in its place. Reused on two mount
// points: the public /analyze page (mode="public") and the cockpit's signed-out
// front door (mode="frontdoor"), which appends a "Sign in to act on this" CTA.
//
// The scan ticks on REAL stage completion, driven by the /api/read SSE stream.

import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { READ_STAGES, type ReadEvent, type ReadResult, type ReadChallenge, type ReadEnrichment } from "@/lib/read/types";
import { IntakeForm, type IntakeValue } from "./IntakeForm";
import { ScanChecklist, type ScanLine } from "./ScanChecklist";
import { TheRead } from "./TheRead";

type Phase = "input" | "validating" | "scanning" | "read";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function freshLines(): ScanLine[] {
  return READ_STAGES.map((s) => ({ id: s.id, label: s.label, status: "pending" }));
}

export function RepoReadFlow({
  mode = "public",
  onSignIn,
  accessToken,
  onComplete,
}: {
  mode?: "public" | "frontdoor" | "signedin";
  onSignIn?: () => void;
  accessToken?: string;
  onComplete?: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("input");
  const [repoInput, setRepoInput] = useState("");
  const [normalized, setNormalized] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<ScanLine[]>(freshLines);
  const [result, setResult] = useState<ReadResult | null>(null);
  const [handoff, setHandoff] = useState(false);   // scan → read fade
  // selectedChallenges: multi-select. [0] = primary (AI's inference). Persisted on sign-in.
  const [selectedChallenges, setSelectedChallenges] = useState<ReadChallenge[]>([]);
  // enrichment: website, competitors, roles, deck — all persist to the account on sign-in.
  const [enrichment, setEnrichment] = useState<ReadEnrichment>({ competitors: [], icp: "", deckUrl: "", roles: [], competitorRepos: [], competitorWebsites: [], productLine: "", website: "", deckText: "" });
  const runId = useRef(0);                           // guards against stale async writes

  const setLine = useCallback((id: string, patch: Partial<ScanLine>) => {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }, []);

  // ── The scan driver — parse the /api/read SSE stream, tick lines on real
  //    stage completion, then hand off to the read. ─────────────────────────────
  const runScan = useCallback(async (payload: IntakeValue, repoNorm: string, id: number) => {
    try {
      const res = await fetch("/api/read", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          website: payload.website || undefined,
          repo: repoNorm || undefined,
          productLine: payload.productLine || undefined,
          roles: payload.roles.length ? payload.roles : undefined,
          competitors: payload.competitors.length ? payload.competitors : undefined,
          deckText: payload.deckText || undefined,
          deckUrl: payload.deckUrl || undefined,
          challenges: payload.challenges.length ? payload.challenges : undefined,
          worked: payload.worked || undefined,
          notWorked: payload.notWorked || undefined,
          goal: payload.goal || undefined,
        }),
      });
      if (!res.ok || !res.body) {
        const d = await res.json().catch(() => null);
        throw new Error((d && d.message) || "The read failed to start.");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let got: ReadResult | null = null;
      let streamError: string | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split("\n\n"); // SSE events split on blank lines
        buffer = chunks.pop() ?? "";
        for (const chunk of chunks) {
          const line = chunk.trim();
          if (!line.startsWith("data: ")) continue;
          let ev: ReadEvent;
          try { ev = JSON.parse(line.slice(6)) as ReadEvent; } catch { continue; }
          if (runId.current !== id) return; // a newer run superseded this one
          if (ev.kind === "stage") {
            setLine(ev.id, ev.status === "active" ? { status: "active" } : { status: "complete", fragment: ev.fragment });
          } else if (ev.kind === "result") {
            got = ev.result;
          } else if (ev.kind === "error") {
            streamError = ev.message;
          }
        }
      }

      if (runId.current !== id) return;
      if (streamError) { setPhase("input"); setError(streamError); return; }
      if (!got) { setPhase("input"); setError("The read didn't complete. Give it another go."); return; }

      setResult(got);
      setSelectedChallenges([got.diagnosis.challenge]);
      await sleep(420);                            // let the final check read before the handoff
      if (runId.current !== id) return;
      setHandoff(true);
      await sleep(320);                            // fade the checklist down
      if (runId.current !== id) return;
      setPhase("read");
    } catch (e) {
      if (runId.current !== id) return;
      setPhase("input");
      setError(e instanceof Error ? e.message : "The read stopped partway through. Try again.");
    }
  }, [setLine]);

  // ── Signedin mode: persist baseline immediately when scan completes ──────────
  // Fires once when phase becomes "read". The values captured at that moment
  // are the ones persisted — enrichment/challenge changes after won't re-save,
  // which is fine; the read captures the state at completion.
  useEffect(() => {
    if (phase !== "read" || mode !== "signedin" || !result || !accessToken) return;
    fetch("/api/signal/baseline", {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        readResult: result,
        challenges: selectedChallenges.length ? selectedChallenges : [result.diagnosis.challenge],
        enrichment,
      }),
    }).catch(() => { /* save failed silently; user can still continue */ });
    // Intentional stale capture: selectedChallenges/enrichment at scan time are correct.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, mode, result, accessToken]);

  // ── Intake: capture every field, then run the read. Website is the anchor; the
  //    GitHub repo is optional (no blocking existence check — a bad repo just means
  //    no GitHub signals, the read still runs from the website + everything else).
  const handleIntake = useCallback((v: IntakeValue) => {
    const repoNorm = v.repo ? normalizeRepoInput(v.repo) : "";
    if (v.repo && repoNorm.split("/").filter(Boolean).length < 2) {
      setError("That GitHub repo looks off. Use github.com/owner/repo, or leave it blank.");
      return;
    }
    setRepoInput(repoNorm);
    setEnrichment({
      competitors: v.competitors.map((c) => c.name).filter(Boolean),
      competitorRepos: v.competitors.map((c) => c.repo).filter(Boolean),
      competitorWebsites: v.competitors.map((c) => c.website).filter(Boolean),
      roles: v.roles,
      productLine: v.productLine,
      website: v.website,
      icp: "",
      deckUrl: v.deckUrl,
      deckText: v.deckText,
      challenges: v.challenges,
      worked: v.worked,
      notWorked: v.notWorked,
      goal: v.goal,
    });
    // If the founder named a challenge, lead the read's selector with it.
    if (v.challenges.length) setSelectedChallenges(v.challenges);
    setError(null);
    setNormalized(repoNorm || hostLabel(v.website));
    const id = ++runId.current;
    setLines(freshLines());
    setResult(null);
    setHandoff(false);
    setPhase("scanning");
    void runScan(v, repoNorm, id);
  }, [runScan]);

  function reset() {
    runId.current++;
    setPhase("input");
    setError(null);
    setResult(null);
    setHandoff(false);
    setLines(freshLines());
    setSelectedChallenges([]);
    setEnrichment({ competitors: [], icp: "", deckUrl: "", roles: [], competitorRepos: [], competitorWebsites: [], productLine: "", website: "", deckText: "" });
  }

  function handleSignIn() {
    // Persist the read + selections to sessionStorage before the OAuth redirect.
    // SignalApp's boot-read effect picks this up after sign-in and writes it to
    // the account as a baseline. The key is cleared only after a successful POST
    // so a failed write is automatically retried on the next boot.
    if (result) {
      try {
        sessionStorage.setItem("ds:pending_read", JSON.stringify({
          readResult: result,
          challenges: selectedChallenges.length ? selectedChallenges : [result.diagnosis.challenge],
          enrichment,
        }));
      } catch { /* sessionStorage unavailable — baseline won't persist */ }
    }
    if (onSignIn) onSignIn();
    else if (typeof window !== "undefined") window.location.assign("/signal");
  }

  // ── Render ────────────────────────────────────────────────────────────────────
  if (phase === "read" && result) {
    return (
      <div style={{ animation: "card-enter 320ms cubic-bezier(0.16,1,0.3,1) both" }}>
        <TheRead result={result} onChallengeSelect={setSelectedChallenges} />
        <ReadFooter mode={mode} onSignIn={handleSignIn} onReset={reset} onContinue={onComplete} />
      </div>
    );
  }

  if (phase === "scanning") {
    return (
      <div style={{
        opacity: handoff ? 0 : 1,
        transform: handoff ? "translateY(10px)" : "none",
        transition: "opacity 300ms ease-out, transform 300ms ease-out",
      }}>
        <ScanChecklist repo={normalized} lines={lines} />
      </div>
    );
  }

  // input / validating — the SAME one-page intake on every entry point (landing
  // frontdoor, public /analyze, signed-in first-run). Repo is the only required
  // field; everything else is optional and folds into this read. Whatever was
  // given persists to the account on sign-in.
  return <IntakeForm busy={false} error={error} onSubmit={handleIntake} />;
}

// ─── Read footer (CTA after the read) ─────────────────────────────────────────────

function ReadFooter({ mode, onSignIn, onReset, onContinue }: {
  mode: "public" | "frontdoor" | "signedin";
  onSignIn: () => void;
  onReset: () => void;
  onContinue?: () => void;
}) {
  if (mode === "signedin") {
    return (
      <div style={{ maxWidth: "880px", margin: "28px auto 0", width: "100%" }}>
        <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "20px 24px", width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "14px", flexWrap: "wrap" }}>
          <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-muted)" }}>
            Your baseline is set. We&apos;re now watching what changes.
          </p>
          <div style={{ display: "flex", gap: "10px", flexShrink: 0 }}>
            <button onClick={onReset} className="ds-press" style={footerSecondaryBtn}>Run another read</button>
            <button onClick={onContinue} className="ds-press" style={footerPrimaryBtn}>Continue to your cockpit →</button>
          </div>
        </div>
      </div>
    );
  }

  const blurb = mode === "frontdoor"
    ? "This is the read. Sign in to act on it. Work the accounts, track what changes, get your weekly move."
    : "That's the read. Sign in and DevSignal remembers every account, surfaces who's warm, and gives you the one move each week.";
  return (
    <div style={{ maxWidth: "880px", margin: "28px auto 0", width: "100%" }}>
      <div className="ds-soft-card" style={{ borderRadius: "12px", padding: "20px 24px", width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "14px", flexWrap: "wrap" }}>
        <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-muted)", flex: "1 1 240px", minWidth: 0 }}>
          {blurb}
        </p>
        <div style={{ display: "flex", gap: "10px", flexShrink: 0 }}>
          <button onClick={onReset} className="ds-press" style={footerSecondaryBtn}>Read another repo</button>
          <button onClick={onSignIn} className="ds-press" style={footerPrimaryBtn}>Sign in to act on this →</button>
        </div>
      </div>
    </div>
  );
}

const footerPrimaryBtn: CSSProperties = {
  height: "40px", padding: "0 18px", borderRadius: "8px", border: "none",
  backgroundColor: "var(--blue)", color: "#fff", fontFamily: "var(--font-geist-sans)",
  fontSize: "14px", fontWeight: 500, cursor: "pointer",
};

const footerSecondaryBtn: CSSProperties = {
  height: "40px", padding: "0 16px", borderRadius: "8px", border: "1px solid var(--border-strong)",
  backgroundColor: "var(--surface-1)", color: "var(--ink-muted)", fontFamily: "var(--font-geist-sans)",
  fontSize: "14px", fontWeight: 600, cursor: "pointer",
};

// ─── Input normalization + validation ─────────────────────────────────────────────

// Accept org/repo, a full URL, or a pasted github.com link; strip to "owner/repo".
export function normalizeRepoInput(raw: string): string {
  return raw
    .trim()
    .replace(/^[a-z]+:\/\//i, "")
    .replace(/^(?:www\.)?github\.com\//i, "")
    .replace(/[?#].*$/, "")
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "")
    .split("/")
    .filter(Boolean)
    .slice(0, 2)
    .join("/");
}

// The scan-checklist title when there's no repo: the website host (e.g. "keploy.io").
function hostLabel(website: string): string {
  try {
    return new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`).hostname.replace(/^www\./, "");
  } catch {
    return website.trim();
  }
}
