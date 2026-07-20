"use client";

// "Share this scorecard" — reveals the exact OG image that will appear in a
// LinkedIn / X preview, plus one-tap share actions. Inline (no modal): the
// preview is the point, so we show it in place rather than behind a dialog.

import { useState, useRef, useEffect } from "react";

export function ShareScorecard({ reportId, repoName }: { reportId: string; repoName: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  const url = typeof window !== "undefined" ? `${window.location.origin}/report/${reportId}` : `/report/${reportId}`;
  const ogSrc = `/report/${reportId}/opengraph-image`;
  const shareText = `${repoName} — DevTool GTM scorecard`;

  // Close on outside click / Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onClick = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    // defer so the opening click doesn't immediately close it
    const t = setTimeout(() => document.addEventListener("click", onClick), 0);
    return () => { window.removeEventListener("keydown", onKey); document.removeEventListener("click", onClick); clearTimeout(t); };
  }, [open]);

  async function copyLink() {
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div ref={panelRef} style={{ position: "relative" }}>
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        style={{
          display: "inline-flex", alignItems: "center", gap: "7px",
          height: "32px", padding: "0 12px 0 11px", borderRadius: "6px",
          border: `1px solid ${open ? "var(--blue)" : "var(--border-strong)"}`,
          backgroundColor: open ? "var(--blue-muted)" : "var(--surface-2)",
          color: open ? "var(--blue)" : "var(--ink-muted)",
          fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500,
          cursor: "pointer", whiteSpace: "nowrap",
          transition: "border-color 120ms ease-out, background-color 120ms ease-out, color 120ms ease-out",
        }}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path d="M10 4.5 5 7m5 2.5L5 7m0 0a1.6 1.6 0 1 0-3.2 0 1.6 1.6 0 0 0 3.2 0Zm6.7-3.2a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 0 1 3.2 0Zm0 6.4a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 0 1 3.2 0Z"
            stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Share this scorecard
      </button>

      {open && (
        <div
          style={{
            position: "absolute", top: "calc(100% + 8px)", right: 0, zIndex: 40,
            width: "min(420px, calc(100vw - 48px))",
            borderRadius: "12px", border: "1px solid var(--border)",
            backgroundColor: "var(--surface-1)",
            boxShadow: "var(--shadow-pop)",
            overflow: "hidden",
            animation: "share-pop 160ms cubic-bezier(0.16,1,0.3,1)",
            transformOrigin: "top right",
          }}
        >
          {/* OG preview */}
          <div style={{ position: "relative", aspectRatio: "1200 / 630", backgroundColor: "var(--canvas)" }}>
            {!imgLoaded && (
              <div style={{
                position: "absolute", inset: 0,
                background: "linear-gradient(90deg, var(--surface-2) 0%, var(--surface-3) 50%, var(--surface-2) 100%)",
                backgroundSize: "200% 100%", animation: "shimmer 1500ms linear infinite",
              }} />
            )}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={ogSrc}
              alt={`${repoName} scorecard preview`}
              onLoad={() => setImgLoaded(true)}
              style={{ display: "block", width: "100%", height: "100%", objectFit: "cover", opacity: imgLoaded ? 1 : 0, transition: "opacity 200ms ease-out" }}
            />
          </div>

          {/* Caption + actions */}
          <div style={{ padding: "12px 14px", display: "flex", flexDirection: "column", gap: "10px" }}>
            <p style={{ margin: 0, fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)" }}>
              This is the preview people will see when you share the link.
            </p>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
              <ShareAction onClick={copyLink} primary>
                {copied ? "Link copied" : "Copy link"}
              </ShareAction>
              <ShareAction href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(url)}`}>
                Post on X
              </ShareAction>
              <ShareAction href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`}>
                LinkedIn
              </ShareAction>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ShareAction({ children, href, onClick, primary = false }: { children: React.ReactNode; href?: string; onClick?: () => void; primary?: boolean }) {
  const style: React.CSSProperties = {
    display: "inline-flex", alignItems: "center", height: "30px", padding: "0 12px",
    borderRadius: "6px", fontFamily: "var(--font-geist-sans)", fontSize: "12px", fontWeight: 500,
    textDecoration: "none", cursor: "pointer", whiteSpace: "nowrap",
    border: primary ? "none" : "1px solid var(--border-strong)",
    backgroundColor: primary ? "var(--blue)" : "transparent",
    color: primary ? "#fff" : "var(--ink-muted)",
  };
  return href ? (
    <a href={href} role="button" target="_blank" rel="noopener noreferrer" style={style}>{children}</a>
  ) : (
    <button onClick={onClick} style={style}>{children}</button>
  );
}
