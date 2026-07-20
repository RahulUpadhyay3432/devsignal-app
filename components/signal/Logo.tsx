"use client";

// Company logo with an honest fallback. Renders the real favicon by domain (keyless
// Google favicon service) inside a clean tile, and falls back to the coloured
// letter-avatar when there is no usable domain or the image fails to load. Never shows
// a WRONG logo: a URL that is a platform (github/linkedin/x/reddit) is ignored, and a
// domain is guessed from the name only for a single clean token (Coinbase, DoorDash).
// No em-dashes.

import { useState } from "react";

const MARK_COLORS = ["#1C2B4A", "#7A3FA8", "#3F6B8A", "#B5742A", "#2E7D6B"];
const PLATFORM_HOSTS = ["github.com", "linkedin.com", "x.com", "twitter.com", "reddit.com", "news.ycombinator.com", "ycombinator.com", "google.com", "medium.com", "gitlab.com", "youtube.com"];

function domainFromUrl(url?: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url.includes("://") ? url : `https://${url}`);
    const h = u.hostname.replace(/^www\./, "");
    if (!h.includes(".")) return null;
    if (PLATFORM_HOSTS.some((p) => h === p || h.endsWith(`.${p}`))) return null; // a platform, not the company
    return h;
  } catch { return null; }
}

function domainFromName(name: string): string | null {
  const s = (name || "").trim();
  // Guess a domain ONLY for a single clean token (no spaces, no punctuation), so a
  // multi-word or messy name never produces a wrong/globe logo, it gets the letter tile.
  if (!s || s.includes(" ") || !/^[A-Za-z0-9][A-Za-z0-9-]{1,28}$/.test(s)) return null;
  const clean = s.replace(/[^a-z0-9]/gi, "").toLowerCase();
  return clean.length >= 2 ? `${clean}.com` : null;
}

export function Logo({ name, url, size = 34, radius = 9 }: { name: string; url?: string | null; size?: number; radius?: number }) {
  const domain = domainFromUrl(url) ?? domainFromName(name);
  const [failed, setFailed] = useState(false);
  const c = MARK_COLORS[(name.charCodeAt(0) || 0) % MARK_COLORS.length];

  if (domain && !failed) {
    return (
      <span style={{ width: size, height: size, borderRadius: radius, backgroundColor: "#FFFFFF", border: "1px solid var(--border-subtle)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, overflow: "hidden", boxShadow: "0 1px 2px rgba(16,24,40,0.06)" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`}
          alt=""
          width={Math.round(size * 0.6)}
          height={Math.round(size * 0.6)}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          style={{ display: "block", objectFit: "contain" }}
        />
      </span>
    );
  }

  return (
    <span style={{ width: size, height: size, borderRadius: radius, backgroundColor: c, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 700, fontSize: Math.round(size * 0.4), flexShrink: 0 }}>
      {(name[0] || "?").toUpperCase()}
    </span>
  );
}
