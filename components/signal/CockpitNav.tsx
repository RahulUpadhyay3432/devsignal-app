"use client";

// The ONE cockpit navigation, shared by every full-bleed surface (was re-declared
// as a 238px sidebar in eight views). A slim ClickUp-style icon rail (logo, the
// primary sections as icon + short label, profile + gear) plus an OPTIONAL
// contextual panel a view fills with its own sub-nav (filters / siblings / threads).
// Tames the sprawl and gives every surface an identical, calm left edge.

import type { ReactNode } from "react";
import { LogoTile } from "@/components/brand/LogoMark";

const SANS = "var(--font-geist-sans)";

// The primary sections. Keys match SignalApp's TabKey. `short` is the rail label;
// `label` is the tooltip (full name preserved for recognition).
export type CockpitTab =
  | "companion" | "import" | "agent" | "accounts" | "customers" | "ask" | "playbook" | "signals"
  | "competitor-signals" | "integrations" | "settings";

// Each section carries its own hue so the rail reads colourful but calm (idle icon in
// its hue, active adds a tinted pill of the same hue). Founder-approved step past the
// strict single-accent rule; the hues are the shared data palette from globals.css.
const ITEMS: { key: CockpitTab; short: string; label: string; icon: string; hue: string }[] = [
  { key: "companion", short: "Read", label: "Your read", icon: "ph-house", hue: "var(--hue-clay)" },
  { key: "import", short: "Import", label: "Import & verify", icon: "ph-shield-check", hue: "var(--hue-green)" },
  { key: "agent", short: "Agent", label: "GTM agent", icon: "ph-robot", hue: "var(--hue-indigo)" },
  { key: "accounts", short: "Accounts", label: "Accounts", icon: "ph-buildings", hue: "var(--hue-blue)" },
  { key: "customers", short: "Customers", label: "Customers & contacts", icon: "ph-address-book", hue: "var(--hue-rose)" },
  { key: "ask", short: "Chat", label: "Chat", icon: "ph-chat-circle", hue: "var(--hue-violet)" },
  { key: "playbook", short: "Playbook", label: "GTM playbook", icon: "ph-book-open", hue: "var(--hue-amber)" },
  { key: "signals", short: "Signals", label: "Signals", icon: "ph-broadcast", hue: "var(--hue-teal)" },
  { key: "competitor-signals", short: "Competitors", label: "Competitor signals", icon: "ph-crosshair", hue: "var(--hue-red)" },
  { key: "integrations", short: "Integrations", label: "Integrations", icon: "ph-plugs-connected", hue: "var(--hue-slate)" },
];

export function CockpitNav({
  active, email, onNavigate, context, contextWidth = 236,
}: {
  active: CockpitTab | string;
  email: string;
  onNavigate: (tab: CockpitTab) => void;
  context?: ReactNode;      // the view's own contextual sub-nav (optional)
  contextWidth?: number;
}) {
  return (
    <div style={{ display: "flex", flexShrink: 0, alignSelf: "stretch" }}>
      {/* Icon rail */}
      <aside
        className="cockpit-rail"
        style={{
          width: "84px", flexShrink: 0, backgroundColor: "var(--surface-2)",
          borderRight: "1px solid var(--border-subtle)", padding: "16px 8px",
          display: "flex", flexDirection: "column", alignItems: "center", gap: "3px",
          position: "sticky", top: 0, alignSelf: "stretch", minHeight: "100vh",
        }}
      >
        <LogoTile size={44} radius={12} style={{ marginBottom: "12px" }} />

        {ITEMS.map((it) => (
          <RailItem key={it.key} it={it} active={active === it.key} onClick={() => onNavigate(it.key)} />
        ))}

        <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", alignItems: "center", gap: "9px", paddingTop: "12px" }}>
          <button
            onClick={() => onNavigate("settings")}
            title="Settings" aria-label="Settings"
            style={{ background: "none", border: "none", cursor: "pointer", padding: "6px", display: "flex", color: active === "settings" ? "var(--blue)" : "var(--ink-subtle)" }}
          >
            <i className="ph ph-gear" style={{ fontSize: "18px" }} aria-hidden />
          </button>
          <div
            title={email || "Signed in"}
            style={{ width: "30px", height: "30px", borderRadius: "8px", background: "var(--accent-grad)", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 700, fontSize: "12px", flexShrink: 0 }}
          >
            {(email[0] || "?").toUpperCase()}
          </div>
        </div>
      </aside>

      {/* Contextual panel — a view fills this with its own sub-nav when it has one.
          Hidden below 768px (see .cockpit-context in globals.css) so main gets the width. */}
      {context && (
        <aside
          className="cockpit-context"
          style={{
            width: contextWidth, flexShrink: 0, backgroundColor: "var(--surface-1)",
            borderRight: "1px solid var(--border-subtle)", padding: "20px 16px",
            display: "flex", flexDirection: "column",
            position: "sticky", top: 0, alignSelf: "stretch", minHeight: "100vh", overflowY: "auto",
          }}
        >
          {context}
        </aside>
      )}
    </div>
  );
}

function RailItem({ it, active, onClick }: {
  it: { key: CockpitTab; short: string; label: string; icon: string; hue: string };
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      title={it.label}
      className="ws-row"
      style={{
        display: "flex", flexDirection: "column", alignItems: "center", gap: "5px",
        width: "100%", padding: "9px 2px", borderRadius: "10px", cursor: "pointer",
        border: active ? `1px solid color-mix(in srgb, ${it.hue} 32%, transparent)` : "1px solid transparent",
        backgroundColor: active ? `color-mix(in srgb, ${it.hue} 13%, transparent)` : "transparent",
        transition: "background-color 140ms ease-out, border-color 140ms ease-out",
      }}
    >
      <i className={`${active ? "ph-fill" : "ph"} ${it.icon}`} style={{ fontSize: "19px", color: it.hue }} aria-hidden />
      <span style={{ fontFamily: SANS, fontSize: "9px", fontWeight: active ? 700 : 500, color: active ? "var(--ink)" : "var(--ink-muted)", lineHeight: 1, whiteSpace: "nowrap" }}>{it.short}</span>
    </button>
  );
}

// A titled group for the contextual panel, matching the old sidebar section style.
export function NavGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
      <div style={{ fontSize: "10px", fontWeight: 600, color: "var(--ink-placeholder)" }}>{title}</div>
      {children}
    </div>
  );
}
