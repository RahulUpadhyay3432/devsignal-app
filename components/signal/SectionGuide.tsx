"use client";

// A compact, dismissible "how this works" strip for the top of a cockpit surface.
// Numbered steps in plain language so a first-time user knows what the section does +
// what to do. Dismissed state is remembered per user in localStorage (keyed by id), so
// it shows on first visit and stays out of the way after. No em-dashes.

import { useEffect, useState } from "react";

const MONO = "var(--font-geist-mono)";

export function SectionGuide({ id, title, steps, hue = "var(--hue-indigo)" }: {
  id: string;
  title: string;
  steps: string[];
  hue?: string;
}) {
  const key = `ds:guide:${id}`;
  const [show, setShow] = useState(false);
  useEffect(() => {
    try { setShow(localStorage.getItem(key) !== "dismissed"); } catch { setShow(true); }
  }, [key]);
  if (!show) return null;

  const dismiss = () => {
    try { localStorage.setItem(key, "dismissed"); } catch { /* ignore */ }
    setShow(false);
  };

  return (
    <div style={{
      position: "relative", borderRadius: "13px", padding: "15px 18px", marginBottom: "22px",
      border: `1px solid color-mix(in srgb, ${hue} 26%, transparent)`,
      backgroundColor: `color-mix(in srgb, ${hue} 7%, var(--surface-1))`,
      animation: "rise .26s cubic-bezier(0.16, 1, 0.3, 1) both",
    }}>
      <button onClick={dismiss} aria-label="Dismiss" style={{ position: "absolute", top: "11px", right: "12px", background: "none", border: "none", cursor: "pointer", color: "var(--ink-subtle)", padding: "2px", lineHeight: 1 }}>
        <i className="ph ph-x" style={{ fontSize: "13px" }} aria-hidden="true" />
      </button>
      <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "12px" }}>
        <i className="ph-fill ph-compass-tool" style={{ fontSize: "15px", color: hue }} aria-hidden="true" />
        <span style={{ fontSize: "10.5px", fontWeight: 700, color: "var(--ink-muted)" }}>{title}</span>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "12px" }}>
        {steps.map((s, i) => (
          <div key={i} style={{ display: "flex", alignItems: "flex-start", gap: "9px", flex: "1 1 200px", minWidth: "190px" }}>
            <span style={{ flexShrink: 0, width: "20px", height: "20px", borderRadius: "999px", backgroundColor: hue, color: "#fff", fontSize: "11px", fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: MONO }}>{i + 1}</span>
            <span style={{ fontSize: "12.5px", color: "var(--ink-muted)", lineHeight: 1.5 }}>{s}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
