"use client";

// Shared ICP pre-fill: a saved ICP wins; otherwise the baseline read fills repo +
// keywords + targeting. Used by the Signals workspace and the Companion tab so the
// "what are we scanning" inputs are never re-asked and never duplicated.

import { useEffect, useState } from "react";
import type { ReadResult, ReadEnrichment } from "@/lib/read/types";

const KW_STOP = new Set([
  "a", "an", "the", "for", "to", "of", "and", "or", "in", "on", "at", "with", "into", "from", "your", "via",
  "open", "source", "open-source", "tool", "tools", "tooling", "platform", "framework", "library", "libraries",
  "developer", "developers", "dev", "devs", "engine", "based", "modern", "fast", "simple", "easy",
]);

function deriveBaselineKeywords(r: ReadResult, enrichment?: ReadEnrichment): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (k: string) => {
    const v = k.trim().toLowerCase();
    if (v.length > 1 && !KW_STOP.has(v) && !seen.has(v)) { seen.add(v); out.push(v); }
  };
  const cat = r.repo.category ?? "";
  const slug = cat.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  if (slug && slug.includes("-") && slug.length <= 28) add(slug);
  for (const tok of cat.toLowerCase().split(/[^a-z0-9+#.]+/)) add(tok);
  if (r.repo.language) add(r.repo.language);
  for (const c of enrichment?.competitors ?? []) add(c);
  return out.slice(0, 8);
}

export interface IcpPrefill {
  loaded: boolean;
  /** True when a real ICP or baseline supplied targeting (so a scan can run without setup). */
  hasTargeting: boolean;
  repo: string;
  keywords: string[];
  desc: string;
}

const EMPTY: IcpPrefill = { loaded: false, hasTargeting: false, repo: "", keywords: [], desc: "" };

export function useIcpPrefill(accessToken: string): IcpPrefill {
  const [state, setState] = useState<IcpPrefill>(EMPTY);

  useEffect(() => {
    let cancelled = false;
    const headers = { Authorization: `Bearer ${accessToken}` };

    (async () => {
      // 1. Saved ICP wins.
      try {
        const res = await fetch("/api/signal/icp", { headers });
        if (res.ok) {
          const { icp } = await res.json();
          if (cancelled) return;
          if (icp && (icp.repo || (Array.isArray(icp.keywords) && icp.keywords.length))) {
            setState({
              loaded: true, hasTargeting: true,
              repo: typeof icp.repo === "string" ? icp.repo : "",
              keywords: Array.isArray(icp.keywords) ? icp.keywords : [],
              desc: typeof icp.description === "string" ? icp.description : "",
            });
            return;
          }
        }
      } catch { /* fall through to baseline */ }
      if (cancelled) return;

      // 2. Otherwise derive from the baseline read.
      try {
        const bres = await fetch("/api/signal/baseline", { headers });
        if (bres.ok) {
          const bd = await bres.json() as { baseline?: { readResult?: ReadResult; enrichment?: ReadEnrichment } };
          if (cancelled) return;
          const r = bd.baseline?.readResult;
          if (r) {
            setState({
              loaded: true, hasTargeting: true,
              repo: r.repo.fullName,
              keywords: deriveBaselineKeywords(r, bd.baseline?.enrichment),
              desc: bd.baseline?.enrichment?.icp?.trim() ?? "",
            });
            return;
          }
        }
      } catch { /* no targeting available */ }

      if (!cancelled) setState({ ...EMPTY, loaded: true });
    })();

    return () => { cancelled = true; };
  }, [accessToken]);

  return state;
}
