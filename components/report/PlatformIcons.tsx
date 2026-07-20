// Platform glyphs for the "Where developers find you" infographic.
// Clean monochrome marks in a 16-unit viewBox, drawn with currentColor so each
// inherits its row's state colour (blue = present, amber = gap, muted = locked).

import type { ReactNode } from "react";

export type PlatformKey =
  | "github" | "stackoverflow" | "hackernews" | "youtube" | "devto"
  | "medium" | "substack" | "hashnode" | "freecodecamp" | "kaggle"
  | "reddit" | "producthunt";

function Svg({ children, label }: { children: ReactNode; label: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" role="img" aria-label={label}>
      {children}
    </svg>
  );
}

// A consistent lettermark tile for platforms without a simple iconic glyph.
function LetterMark({ text, label, size = 6.5 }: { text: string; label: string; size?: number }) {
  return (
    <Svg label={label}>
      <rect x="1" y="1" width="14" height="14" rx="3.5" stroke="currentColor" strokeWidth="1.2" />
      <text
        x="8" y="8.5" textAnchor="middle" dominantBaseline="central"
        fontFamily="var(--font-geist-sans), sans-serif" fontWeight="600"
        fontSize={size} fill="currentColor" letterSpacing="-0.04em"
      >
        {text}
      </text>
    </Svg>
  );
}

export function PlatformIcon({ platform }: { platform: PlatformKey }) {
  switch (platform) {
    case "github":
      return (
        <Svg label="GitHub">
          <path
            fill="currentColor"
            d="M8 .2A8 8 0 0 0 5.47 15.8c.4.07.55-.17.55-.38v-1.34c-2.23.49-2.7-.95-2.7-.95-.36-.92-.89-1.17-.89-1.17-.73-.5.06-.49.06-.49.8.06 1.23.83 1.23.83.71 1.23 1.87.87 2.33.67.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.83-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.22 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.52.56.82 1.28.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 8 .2Z"
          />
        </Svg>
      );
    case "youtube":
      return (
        <Svg label="YouTube">
          <rect x="0.5" y="3" width="15" height="10" rx="3" stroke="currentColor" strokeWidth="1.3" />
          <path d="M6.5 6.2v3.6L9.7 8 6.5 6.2Z" fill="currentColor" />
        </Svg>
      );
    case "hackernews":
      return (
        <Svg label="Hacker News">
          <rect x="1" y="1" width="14" height="14" rx="2.5" stroke="currentColor" strokeWidth="1.2" />
          <path d="M8 4.2 6 7.6m2-3.4 2 3.4M8 7.6v3.6" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      );
    case "stackoverflow":
      return (
        <Svg label="Stack Overflow">
          <path d="M11 10.5v2.8H4v-2.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
          <path d="M5.4 9.6l4.7 1m-4.4-3 4.3 2m-3.6-3.8 3.6 2.6m-2.7-4.3 2.9 3.2" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        </Svg>
      );
    case "reddit":
      return (
        <Svg label="Reddit">
          <circle cx="8" cy="9" r="5.2" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="6.1" cy="8.6" r="0.95" fill="currentColor" />
          <circle cx="9.9" cy="8.6" r="0.95" fill="currentColor" />
          <path d="M6 11c.6.5 1.3.7 2 .7s1.4-.2 2-.7" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
          <circle cx="11.4" cy="3.4" r="1.1" stroke="currentColor" strokeWidth="1.1" />
          <path d="M8 4.4 10.6 3.6" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
        </Svg>
      );
    case "substack":
      return (
        <Svg label="Substack">
          <path d="M3 3.5h10M3 6.6h10M3 9.7l5 2.8 5-2.8v3.3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      );
    case "devto":
      return <LetterMark text="DEV" label="Dev.to" size={4.6} />;
    case "hashnode":
      return (
        <Svg label="Hashnode">
          <rect x="1" y="1" width="14" height="14" rx="4" stroke="currentColor" strokeWidth="1.2" />
          <path d="M6 5.2 5.4 7m1.2 0H10m-.2 0-.6 3.6m-.8-3.6-.7 3.6M5 10.6h3.8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </Svg>
      );
    case "medium":
      return (
        <Svg label="Medium">
          <circle cx="4.6" cy="8" r="3.4" stroke="currentColor" strokeWidth="1.2" />
          <ellipse cx="10.2" cy="8" rx="1.5" ry="3.2" stroke="currentColor" strokeWidth="1.1" />
          <path d="M13.6 5v6" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
        </Svg>
      );
    case "freecodecamp":
      return <LetterMark text="fCC" label="freeCodeCamp" size={4.4} />;
    case "kaggle":
      return <LetterMark text="K" label="Kaggle" size={7} />;
    case "producthunt":
      return (
        <Svg label="Product Hunt">
          <circle cx="8" cy="8" r="6.4" stroke="currentColor" strokeWidth="1.2" />
          <path d="M6.3 11.3V4.7h2.4a2 2 0 1 1 0 4H6.3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      );
    default:
      return <LetterMark text="•" label="platform" />;
  }
}
