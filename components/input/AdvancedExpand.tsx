"use client";

import { useState } from "react";
import type { AdvancedInput, AutoDetectResult } from "@/lib/types";

interface AdvancedExpandProps {
  autoDetect: AutoDetectResult | null;
  value: AdvancedInput;
  onChange: (patch: Partial<AdvancedInput>) => void;
}

export function AdvancedExpand({ autoDetect, value, onChange }: AdvancedExpandProps) {
  const [open, setOpen] = useState(false);
  const overrideCount = countOverrides(value);
  void autoDetect; // reserved for future pre-fill hints

  return (
    <div>
      {/* Trigger */}
      <button
        type="button"
        onClick={() => setOpen(!open)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: "6px",
          padding: "4px 0",
          background: "none",
          border: "none",
          cursor: "pointer",
          fontSize: "13px",
          fontFamily: "var(--font-geist-sans)",
          color: "var(--ink-subtle)",
          transition: "color 100ms ease-out",
        }}
        onMouseEnter={(e) => (e.currentTarget.style.color = "var(--ink)")}
        onMouseLeave={(e) => (e.currentTarget.style.color = "var(--ink-subtle)")}
      >
        {/* Animated chevron */}
        <svg
          width="10"
          height="10"
          viewBox="0 0 10 10"
          fill="none"
          style={{
            transform: open ? "rotate(90deg)" : "rotate(0deg)",
            transition: "transform 150ms ease-out",
            flexShrink: 0,
          }}
        >
          <path
            d="M3 1L7 5L3 9"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>

        Advanced options

        {/* Override count badge */}
        {!open && overrideCount > 0 && (
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              height: "16px",
              padding: "0 6px",
              borderRadius: "4px",
              backgroundColor: "var(--blue-muted)",
              border: "1px solid var(--blue-border)",
              fontSize: "10px",
              fontFamily: "var(--font-geist-mono)",
              color: "var(--blue)",
            }}
          >
            {overrideCount} set
          </span>
        )}
      </button>

      {/* Expanded fields */}
      {open && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "10px",
            paddingTop: "12px",
            animation: "card-enter 200ms ease-out forwards",
          }}
        >
          <AdvancedRow
            label="Package name"
            value={value.packageName ?? ""}
            onChange={(v) => onChange({ packageName: v || undefined })}
            placeholder="@scope/package or package-name"
            mono
          />
          <AdvancedRow
            label="Website / Docs"
            value={value.websiteUrl ?? ""}
            onChange={(v) => onChange({ websiteUrl: v || undefined })}
            placeholder="https://docs.example.com"
          />
          <AdvancedRow
            label="Twitter / X"
            value={value.twitterHandle ?? ""}
            onChange={(v) => onChange({ twitterHandle: v || undefined })}
            placeholder="@handle"
          />
          <AdvancedRow
            label="Discord invite"
            value={value.discordInvite ?? ""}
            onChange={(v) => onChange({ discordInvite: v || undefined })}
            placeholder="discord.gg/..."
          />
          <AdvancedRow
            label="LinkedIn page"
            value={value.linkedinCompanyPage ?? ""}
            onChange={(v) => onChange({ linkedinCompanyPage: v || undefined })}
            placeholder="linkedin.com/company/..."
          />

          {/* Competitor repos — textarea, one per line */}
          <div
            style={{
              display: "flex",
              gap: "12px",
              alignItems: "flex-start",
            }}
          >
            <span
              style={{
                width: "120px",
                flexShrink: 0,
                fontSize: "12px",
                color: "var(--ink-subtle)",
                fontFamily: "var(--font-geist-sans)",
                paddingTop: "8px",
              }}
            >
              Competitor repos
            </span>
            <textarea
              value={(value.competitorRepoUrls ?? []).join("\n")}
              onChange={(e) =>
                onChange({
                  competitorRepoUrls: e.target.value
                    .split("\n")
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
              rows={2}
              placeholder="github.com/owner/repo (one per line)"
              style={{
                flex: 1,
                padding: "7px 10px",
                borderRadius: "6px",
                border: "1px solid var(--border)",
                backgroundColor: "var(--surface-2)",
                color: "var(--ink)",
                fontSize: "12px",
                fontFamily: "var(--font-geist-mono)",
                resize: "none",
                outline: "none",
                transition: "border-color 150ms ease-out",
              }}
              onFocus={(e) => (e.currentTarget.style.borderColor = "var(--blue)")}
              onBlur={(e) => (e.currentTarget.style.borderColor = "var(--border)")}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// ── Helper field ─────────────────────────────────────────────────────────────

function AdvancedRow({
  label,
  value,
  onChange,
  placeholder,
  mono = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  mono?: boolean;
}) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
      <span
        style={{
          width: "120px",
          flexShrink: 0,
          fontSize: "12px",
          color: "var(--ink-subtle)",
          fontFamily: "var(--font-geist-sans)",
        }}
      >
        {label}
      </span>
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        style={{
          flex: 1,
          height: "32px",
          padding: "0 10px",
          borderRadius: "6px",
          border: "1px solid var(--border)",
          backgroundColor: "var(--surface-2)",
          color: "var(--ink)",
          fontSize: "13px",
          fontFamily: mono ? "var(--font-geist-mono)" : "var(--font-geist-sans)",
          outline: "none",
          transition: "border-color 150ms ease-out",
        }}
        onFocus={(e) => (e.currentTarget.style.borderColor = "var(--blue)")}
        onBlur={(e) => (e.currentTarget.style.borderColor = "var(--border)")}
      />
    </div>
  );
}

// ── Utilities ─────────────────────────────────────────────────────────────────

function countOverrides(v: AdvancedInput): number {
  return [
    v.packageName,
    v.websiteUrl,
    v.twitterHandle,
    v.discordInvite,
    v.linkedinCompanyPage,
    ...(v.competitorRepoUrls ?? []),
  ].filter(Boolean).length;
}
