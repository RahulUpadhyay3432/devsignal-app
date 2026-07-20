"use client";

// /signal/read — the persisted frontdoor read, one click away from the cockpit.
// Auth-gated client page: fetches the saved baseline from /api/signal/baseline
// and renders TheRead with the stored ReadResult. Read-only (no enrichment hooks
// — those were capture-only at read time; the data is already persisted).

import { useEffect, useState } from "react";
import { getAuthClient } from "@/lib/signal/auth-client";
import { TheRead } from "@/components/read/TheRead";
import type { ReadResult } from "@/lib/read/types";

type Phase = "loading" | "ready" | "none";

export default function SavedReadPage() {
  const [result, setResult] = useState<ReadResult | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");

  useEffect(() => {
    (async () => {
      const supa = getAuthClient();
      if (!supa) { setPhase("none"); return; }

      const { data: { session } } = await supa.auth.getSession();
      if (!session) { window.location.assign("/signal"); return; }

      try {
        const res = await fetch("/api/signal/baseline", {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        if (!res.ok) { setPhase("none"); return; }
        const data = await res.json() as { baseline?: { readResult?: ReadResult } };
        if (!data.baseline?.readResult) { setPhase("none"); return; }
        setResult(data.baseline.readResult);
        setPhase("ready");
      } catch {
        setPhase("none");
      }
    })();
  }, []);

  if (phase === "loading") {
    return (
      <div style={{ maxWidth: "880px", margin: "60px auto", width: "100%", padding: "0 16px" }}>
        <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-muted)" }}>
          Loading your read…
        </span>
      </div>
    );
  }

  if (phase === "none" || !result) {
    return (
      <div style={{ maxWidth: "880px", margin: "60px auto", width: "100%", padding: "0 16px" }}>
        <p style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-muted)" }}>
          No saved read found.{" "}
          <a href="/signal" style={{ color: "var(--blue)", textDecoration: "none" }}>
            Back to DevSignal →
          </a>
        </p>
      </div>
    );
  }

  return (
    <div style={{ padding: "32px 16px 80px" }}>
      <div style={{ maxWidth: "880px", margin: "0 auto", width: "100%", display: "flex", flexDirection: "column", gap: "20px" }}>
        <a
          href="/signal"
          style={{
            alignSelf: "flex-start", fontFamily: "var(--font-geist-sans)", fontSize: "13px",
            color: "var(--ink-subtle)", textDecoration: "underline", textUnderlineOffset: "2px",
          }}
        >
          ← Back to cockpit
        </a>
        <TheRead result={result} />
      </div>
    </div>
  );
}
