"use client";

// "Your read" cockpit tab — shows the persisted baseline read (TheRead) when
// a baseline exists; falls back to the signed-in read flow when it does not.
// Stays mounted once visited so the read survives nav switches.

import { useEffect, useState } from "react";
import { TheRead } from "@/components/read/TheRead";
import { RepoReadFlow } from "@/components/read/RepoReadFlow";
import type { ReadResult } from "@/lib/read/types";

type Phase = "loading" | "read" | "run-read";

export function YourReadView({
  accessToken,
  hasBaseline,
  onBaselineSaved,
}: {
  accessToken: string;
  hasBaseline: boolean;
  onBaselineSaved: () => void;
}) {
  const [phase, setPhase] = useState<Phase>(hasBaseline ? "loading" : "run-read");
  const [result, setResult] = useState<ReadResult | null>(null);

  useEffect(() => {
    if (!hasBaseline) {
      setPhase("run-read");
      setResult(null);
      return;
    }
    let cancelled = false;
    setPhase("loading");
    (async () => {
      try {
        const res = await fetch("/api/signal/baseline", {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) { if (!cancelled) setPhase("run-read"); return; }
        const d = await res.json() as { baseline?: { readResult?: ReadResult } };
        if (cancelled) return;
        if (d.baseline?.readResult) {
          setResult(d.baseline.readResult);
          setPhase("read");
        } else {
          setPhase("run-read");
        }
      } catch {
        if (!cancelled) setPhase("run-read");
      }
    })();
    return () => { cancelled = true; };
  }, [hasBaseline, accessToken]);

  if (phase === "loading") {
    return (
      <div style={{ display: "flex", justifyContent: "center", paddingTop: "80px" }}>
        <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "14px", color: "var(--ink-muted)" }}>
          Loading your read…
        </span>
      </div>
    );
  }

  if (phase === "read" && result) {
    return (
      <div style={{ padding: "0 0 80px" }}>
        <TheRead result={result} />
      </div>
    );
  }

  return (
    <RepoReadFlow
      mode="signedin"
      accessToken={accessToken}
      onComplete={onBaselineSaved}
    />
  );
}
