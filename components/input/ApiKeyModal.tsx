"use client";

// ApiKeyModal — BYO API key configuration.
// Keys are stored in sessionStorage (cleared when the tab closes) and sent
// per-request to /api/analyze. They are NEVER written to the database.

import { useEffect, useState, useCallback } from "react";
import type { ApiKeys } from "@/lib/types";
import {
  KEY_REGISTRY, GROUP_LABELS, loadKeys, saveKeys, clearKeys, configuredCount,
  type KeyDef,
} from "@/lib/api-keys";

interface ApiKeyModalProps {
  open: boolean;
  onClose: () => void;
  onSaved?: (keys: ApiKeys) => void;
}

export function ApiKeyModal({ open, onClose, onSaved }: ApiKeyModalProps) {
  const [keys, setKeys] = useState<ApiKeys>({});
  const [revealed, setRevealed] = useState<Set<string>>(new Set());

  // Load on open
  useEffect(() => {
    if (open) {
      setKeys(loadKeys());
      setRevealed(new Set());
    }
  }, [open]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose]);

  const setField = useCallback((id: keyof ApiKeys, value: string) => {
    setKeys((prev) => ({ ...prev, [id]: value }));
  }, []);

  const handleSave = useCallback(() => {
    saveKeys(keys);
    onSaved?.(keys);
    onClose();
  }, [keys, onSaved, onClose]);

  const handleClear = useCallback(() => {
    clearKeys();
    setKeys({});
  }, []);

  if (!open) return null;

  const count = configuredCount(keys);
  const groups: KeyDef["group"][] = ["llm", "search", "data"];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="API key configuration"
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, zIndex: 60,
        backgroundColor: "rgba(10,10,11,0.8)",
        backdropFilter: "blur(4px)",
        display: "flex", alignItems: "flex-start", justifyContent: "center",
        padding: "24px", overflowY: "auto",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "100%", maxWidth: "540px", marginTop: "5vh", marginBottom: "5vh",
          borderRadius: "12px",
          border: "1px solid var(--border)",
          backgroundColor: "var(--surface-1)",
          animation: "card-enter 200ms ease-out forwards",
          overflow: "hidden",
        }}
      >
        {/* Header */}
        <div style={{
          display: "flex", alignItems: "flex-start", justifyContent: "space-between",
          padding: "20px 24px", borderBottom: "1px solid var(--border-subtle)",
        }}>
          <div>
            <h2 style={{ margin: 0, fontFamily: "var(--font-geist-sans)", fontSize: "17px", fontWeight: 600, letterSpacing: "-0.02em", color: "var(--ink)" }}>
              API keys
            </h2>
            <p style={{ margin: "4px 0 0", fontFamily: "var(--font-geist-mono)", fontSize: "11px", color: "var(--ink-subtle)" }}>
              {count} configured · stored in this tab only · never sent to our DB
            </p>
          </div>
          <button onClick={onClose} aria-label="Close" style={{
            background: "none", border: "none", cursor: "pointer",
            color: "var(--ink-subtle)", fontSize: "20px", lineHeight: 1, padding: "0 4px",
          }}>×</button>
        </div>

        {/* Body */}
        <div style={{ padding: "16px 24px", display: "flex", flexDirection: "column", gap: "20px", maxHeight: "60vh", overflowY: "auto" }}>
          {groups.map((group) => (
            <div key={group}>
              <p style={{ margin: "0 0 10px", fontSize: "10px", color: "var(--ink-subtle)" }}>
                {GROUP_LABELS[group]}
              </p>
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {KEY_REGISTRY.filter((d) => d.group === group).map((def) => {
                  const value = (keys[def.id] as string) ?? "";
                  const configured = value.trim().length > 0;
                  const show = revealed.has(def.id);
                  return (
                    <div key={def.id}>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                        {/* Status dot */}
                        <span style={{
                          width: "6px", height: "6px", borderRadius: "50%", flexShrink: 0,
                          backgroundColor: configured ? "var(--success)" : "var(--border-strong)",
                        }} />
                        <span style={{ fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500, color: "var(--ink)" }}>
                          {def.label}
                        </span>
                        {def.recommended && !configured && (
                          <span style={{
                            padding: "0 5px", height: "15px", display: "inline-flex", alignItems: "center",
                            borderRadius: "3px", backgroundColor: "var(--blue-muted)", border: "1px solid var(--blue-border)",
                            fontFamily: "var(--font-geist-mono)", fontSize: "9px", color: "var(--blue)",
                          }}>
                            recommended
                          </span>
                        )}
                        <a href={def.getUrl} target="_blank" rel="noopener noreferrer" style={{
                          marginLeft: "auto", fontFamily: "var(--font-geist-mono)", fontSize: "10px",
                          color: "var(--ink-subtle)", textDecoration: "none",
                        }}>
                          get key ↗
                        </a>
                      </div>
                      <div style={{ display: "flex", gap: "6px" }}>
                        <input
                          type={show ? "text" : "password"}
                          value={value}
                          onChange={(e) => setField(def.id, e.target.value)}
                          placeholder={def.placeholder}
                          autoComplete="off"
                          spellCheck={false}
                          style={{
                            flex: 1, height: "34px", padding: "0 10px",
                            borderRadius: "6px", border: "1px solid var(--border)",
                            backgroundColor: "var(--surface-2)", color: "var(--ink)",
                            fontFamily: "var(--font-geist-mono)", fontSize: "12px", outline: "none",
                            transition: "border-color 150ms ease-out",
                          }}
                          onFocus={(e) => (e.currentTarget.style.borderColor = "var(--blue)")}
                          onBlur={(e) => (e.currentTarget.style.borderColor = "var(--border)")}
                        />
                        {value && (
                          <button
                            type="button"
                            onClick={() => setRevealed((prev) => {
                              const next = new Set(prev);
                              next.has(def.id) ? next.delete(def.id) : next.add(def.id);
                              return next;
                            })}
                            style={{
                              width: "34px", height: "34px", flexShrink: 0,
                              borderRadius: "6px", border: "1px solid var(--border)",
                              backgroundColor: "var(--surface-2)", color: "var(--ink-subtle)",
                              cursor: "pointer", fontSize: "11px",
                            }}
                            aria-label={show ? "Hide" : "Show"}
                          >
                            {show ? "hide" : "show"}
                          </button>
                        )}
                      </div>
                      <p style={{ margin: "3px 0 0", fontFamily: "var(--font-geist-sans)", fontSize: "11px", color: "var(--ink-subtle)" }}>
                        {def.unlocks}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div style={{
          display: "flex", alignItems: "center", justifyContent: "space-between",
          padding: "14px 24px", borderTop: "1px solid var(--border-subtle)",
          backgroundColor: "var(--surface-2)",
        }}>
          <button onClick={handleClear} style={{
            background: "none", border: "none", cursor: "pointer",
            fontFamily: "var(--font-geist-sans)", fontSize: "12px", color: "var(--ink-subtle)",
            textDecoration: "underline", textUnderlineOffset: "2px", padding: 0,
          }}>
            Clear all
          </button>
          <div style={{ display: "flex", gap: "8px" }}>
            <button onClick={onClose} style={{
              height: "34px", padding: "0 14px", borderRadius: "6px",
              border: "1px solid var(--border-strong)", backgroundColor: "transparent",
              color: "var(--ink-muted)", fontFamily: "var(--font-geist-sans)", fontSize: "13px",
              fontWeight: 500, cursor: "pointer",
            }}>
              Cancel
            </button>
            <button onClick={handleSave} style={{
              height: "34px", padding: "0 18px", borderRadius: "6px", border: "none",
              backgroundColor: "var(--blue)", color: "#fff",
              fontFamily: "var(--font-geist-sans)", fontSize: "13px", fontWeight: 500, cursor: "pointer",
              transition: "background-color 100ms ease-out",
            }}
              onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = "var(--blue-hover)")}
              onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = "var(--blue)")}
            >
              Save keys
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
