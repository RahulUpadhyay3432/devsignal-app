"use client";

import { useState, useRef, type KeyboardEvent } from "react";

interface KeywordTagsProps {
  keywords: string[];
  onChange: (keywords: string[]) => void;
  maxKeywords?: number;
}

export function KeywordTags({ keywords, onChange, maxKeywords = 10 }: KeywordTagsProps) {
  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);

  function addKeyword(raw: string) {
    const trimmed = raw.trim().toLowerCase().replace(/,+$/, "");
    if (!trimmed || trimmed.length < 2) return;
    if (keywords.includes(trimmed)) {
      setInput("");
      return;
    }
    if (keywords.length >= maxKeywords) return;
    onChange([...keywords, trimmed]);
    setInput("");
  }

  function removeKeyword(kw: string) {
    onChange(keywords.filter((k) => k !== kw));
  }

  function handleKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addKeyword(input);
    } else if (e.key === "Backspace" && !input && keywords.length > 0) {
      onChange(keywords.slice(0, -1));
    }
  }

  return (
    <div
      onClick={() => inputRef.current?.focus()}
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: "6px",
        minHeight: "40px",
        padding: "8px 10px",
        borderRadius: "6px",
        border: `1px solid ${focused ? "var(--blue)" : "var(--border)"}`,
        backgroundColor: "var(--surface-2)",
        cursor: "text",
        transition: "border-color 150ms ease-out",
        alignItems: "flex-start",
      }}
    >
      {keywords.map((kw) => (
        <span
          key={kw}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "4px",
            height: "22px",
            padding: "0 6px",
            borderRadius: "4px",
            backgroundColor: "var(--surface-4)",
            border: "1px solid var(--border)",
            fontSize: "12px",
            fontFamily: "var(--font-geist-mono)",
            color: "var(--ink-muted)",
            flexShrink: 0,
          }}
        >
          {kw}
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); removeKeyword(kw); }}
            aria-label={`Remove ${kw}`}
            style={{
              background: "none",
              border: "none",
              padding: 0,
              cursor: "pointer",
              color: "var(--ink-subtle)",
              fontSize: "13px",
              lineHeight: 1,
              display: "flex",
              alignItems: "center",
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = "var(--ink)")}
            onMouseLeave={(e) => (e.currentTarget.style.color = "var(--ink-subtle)")}
          >
            ×
          </button>
        </span>
      ))}

      {keywords.length < maxKeywords && (
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            if (input.trim()) addKeyword(input);
          }}
          placeholder={keywords.length === 0 ? "Type keyword, press Enter" : "Add…"}
          style={{
            flex: "1 1 80px",
            minWidth: "80px",
            background: "transparent",
            border: "none",
            outline: "none",
            fontSize: "12px",
            fontFamily: "var(--font-geist-mono)",
            color: "var(--ink)",
            height: "22px",
          }}
        />
      )}

      {keywords.length >= maxKeywords && (
        <span
          style={{
            fontSize: "11px",
            fontFamily: "var(--font-geist-mono)",
            color: "var(--ink-subtle)",
            alignSelf: "center",
            padding: "0 4px",
          }}
        >
          max {maxKeywords}
        </span>
      )}
    </div>
  );
}
