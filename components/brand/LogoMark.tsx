// The DevSignal brand mark: "Signal from Noise". Scattered noise dots (neutral,
// driven by currentColor) resolve into one clean forward triangle (the verified
// signal, clay). The two-tone carries the thesis. One shared vector for the nav,
// the landing, and the favicon. No em-dashes.

import type { CSSProperties } from "react";

const CLAY = "var(--blue)"; // the brand clay accent token

// The bare mark. Dots inherit `currentColor` (set the surrounding color: white on
// a dark background, ink on light); the resolved triangle is clay.
export function LogoMark({ size = 22, triangle = CLAY, style }: { size?: number; triangle?: string; style?: CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" role="img" aria-label="DevSignal" style={style}>
      <g fill="currentColor">
        <circle cx="5" cy="9" r="1.4" opacity="0.6" />
        <circle cx="5.6" cy="23" r="1.4" opacity="0.6" />
        <circle cx="9.6" cy="14" r="1.6" opacity="0.82" />
        <circle cx="10.1" cy="20" r="1.6" opacity="0.82" />
        <circle cx="13.6" cy="16.5" r="2" opacity="1" />
      </g>
      <path d="M18 8.6 L28.4 16 L18 23.4 Z" fill={triangle} />
    </svg>
  );
}

// The mark inside a rounded CLAY tile (the app-icon lockup): a crisp white mark
// (white noise dots resolving into a white forward triangle) on the brand clay
// square. Clay is bold + visible on both light and dark surfaces, unlike the old
// dark tile. For the bare mark on a dark hero, use LogoMark directly.
export function LogoTile({ size = 34, radius, bg = "var(--blue)", style }: { size?: number; radius?: number; bg?: string; style?: CSSProperties }) {
  const r = radius ?? Math.round(size * 0.26);
  return (
    <div
      title="DevSignal"
      style={{ width: size, height: size, borderRadius: r, backgroundColor: bg, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, color: "#fff", ...style }}
    >
      <LogoMark size={Math.round(size * 0.62)} triangle="#fff" />
    </div>
  );
}
