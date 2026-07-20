"use client";

// Craft primitives shared across the cockpit.
// - Streamed / useReveal: reveal already-received text word-by-word, like the AI is
//   writing it. The design system calls streaming "the single most important motion,
//   stream never dump." This is a client-side reveal (no SSE), instant under
//   prefers-reduced-motion. No em-dashes in any copy this renders.
// - Skeleton / SkeletonText: the companion working, a calm shimmer, not a bare spinner.

import { useEffect, useMemo, useState, type CSSProperties, type ElementType } from "react";

function prefersReduced(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// Reveal `text` token-by-token (words + their whitespace). Re-streams when text changes.
export function useReveal(text: string, opts: { tokensPerTick?: number; tickMs?: number } = {}): { visible: string; done: boolean } {
  const { tokensPerTick = 4, tickMs = 28 } = opts;
  const tokens = useMemo(() => (text ? text.split(/(\s+)/) : []), [text]);
  const [shown, setShown] = useState(0);

  useEffect(() => {
    if (!text || prefersReduced()) { setShown(tokens.length); return; }
    setShown(0);
    let n = 0;
    const id = setInterval(() => {
      n += tokensPerTick;
      setShown(n);
      if (n >= tokens.length) clearInterval(id);
    }, tickMs);
    return () => clearInterval(id);
  }, [text, tokens.length, tokensPerTick, tickMs]);

  return { visible: tokens.slice(0, shown).join(""), done: shown >= tokens.length };
}

export function Streamed({ text, as, className, style, caret = true }: {
  text: string;
  as?: ElementType;
  className?: string;
  style?: CSSProperties;
  caret?: boolean;
}) {
  const Tag = (as ?? "span") as ElementType;
  const { visible, done } = useReveal(text);
  return (
    <Tag className={className} style={style}>
      {visible}
      {!done && caret && <span className="ds-caret" aria-hidden="true" />}
    </Tag>
  );
}

export function Skeleton({ w = "100%", h = 12, r = 7, style }: { w?: number | string; h?: number; r?: number; style?: CSSProperties }) {
  return <span className="ds-skeleton" style={{ display: "block", width: w, height: h, borderRadius: r, ...style }} aria-hidden="true" />;
}

export function SkeletonText({ lines = 3, gap = 9, lastWidth = "68%" }: { lines?: number; gap?: number; lastWidth?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap }} aria-hidden="true">
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} h={11} w={i === lines - 1 ? lastWidth : "100%"} />
      ))}
    </div>
  );
}
