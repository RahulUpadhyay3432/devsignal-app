"use client";

import { useState } from "react";
import type { DeveloperPersona } from "@/lib/types";

const PERSONAS: { value: DeveloperPersona; label: string; sub: string }[] = [
  { value: "backend", label: "Backend Developers", sub: "Go, Rust, Java, Node.js" },
  { value: "frontend", label: "Frontend Developers", sub: "React, Vue, CSS, TypeScript" },
  { value: "devops", label: "DevOps / Platform Engineers", sub: "Kubernetes, Docker, Terraform" },
  { value: "data-engineer", label: "Data Engineers", sub: "Spark, dbt, Airflow, pipelines" },
  { value: "ml-engineer", label: "ML Engineers", sub: "PyTorch, HuggingFace, LLMs" },
  { value: "fullstack", label: "Full-Stack Developers", sub: "Next.js, Rails, Laravel" },
  { value: "platform", label: "Platform Teams", sub: "Distributed systems, SRE" },
  { value: "security", label: "Security Engineers", sub: "Auth, encryption, compliance" },
];

interface PersonaSelectProps {
  value: DeveloperPersona;
  onChange: (value: DeveloperPersona) => void;
}

export function PersonaSelect({ value, onChange }: PersonaSelectProps) {
  const [focused, setFocused] = useState(false);
  const current = PERSONAS.find((p) => p.value === value);

  return (
    <div style={{ position: "relative" }}>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as DeveloperPersona)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{
          width: "100%",
          height: "36px",
          paddingLeft: "12px",
          paddingRight: "36px",
          borderRadius: "6px",
          border: `1px solid ${focused ? "var(--blue)" : "var(--border)"}`,
          backgroundColor: "var(--surface-2)",
          color: "var(--ink)",
          fontSize: "14px",
          fontFamily: "var(--font-geist-sans)",
          outline: "none",
          appearance: "none",
          cursor: "pointer",
          transition: "border-color 150ms ease-out",
        }}
      >
        {PERSONAS.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </select>

      {/* Sub-label */}
      {current?.sub && (
        <div
          style={{
            marginTop: "4px",
            fontSize: "11px",
            fontFamily: "var(--font-geist-mono)",
            color: "var(--ink-subtle)",
            paddingLeft: "2px",
          }}
        >
          {current.sub}
        </div>
      )}

      {/* Custom chevron */}
      <div
        style={{
          pointerEvents: "none",
          position: "absolute",
          top: "50%",
          right: "12px",
          transform: "translateY(-60%)", // -60% to compensate for sub-label shift
          display: "flex",
          alignItems: "center",
        }}
      >
        <svg width="11" height="7" viewBox="0 0 11 7" fill="none">
          <path
            d="M1 1L5.5 5.5L10 1"
            stroke="var(--ink-subtle)"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </div>
  );
}
