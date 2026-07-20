"use client";

// Cockpit light/dark toggle. Flips `ds-dark` on <html> (the dark tokens are scoped to
// `html.ds-dark .theme-app` in globals.css) and persists to localStorage. A tiny inline
// script in the root layout applies the saved choice before paint, so there is no flash.

import { useEffect, useState } from "react";

export function ThemeToggle() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const apply = () => {
      let wantDark = document.documentElement.classList.contains("ds-dark");
      try { const saved = localStorage.getItem("ds-theme"); if (saved) wantDark = saved === "dark"; } catch { /* private mode */ }
      document.documentElement.classList.toggle("ds-dark", wantDark);
      setDark(wantDark);
    };
    apply();
    // Sync across tabs: another tab toggling the theme fires a "storage" event here.
    const onStorage = (e: StorageEvent) => { if (e.key === "ds-theme") apply(); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  function toggle() {
    const next = !document.documentElement.classList.contains("ds-dark");
    document.documentElement.classList.toggle("ds-dark", next);
    try { localStorage.setItem("ds-theme", next ? "dark" : "light"); } catch { /* private mode */ }
    setDark(next);
  }

  return (
    <button
      onClick={toggle}
      aria-label="Toggle dark mode"
      title={dark ? "Switch to light" : "Switch to dark"}
      style={{ background: "none", border: "none", cursor: "pointer", padding: "4px", display: "flex", color: "var(--ink-subtle)" }}
    >
      <i className={`ph ${dark ? "ph-sun" : "ph-moon"}`} style={{ fontSize: "15px" }} aria-hidden="true" />
    </button>
  );
}
