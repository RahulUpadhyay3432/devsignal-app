// Customer-sector lookalikes — the strongest outbound lens: "you have already won
// PhysicsWallah (edtech, millions of users), so go find OTHER companies of the SAME KIND
// AND SCALE, because they face the same problems." Derives each served customer's deep
// SIGNATURE (sector + scale/data-shape) + PINPOINT search seeds (one reasoning call,
// grounded in the customer name + the note site-intel captured + the product). The scale
// is what makes a TRUE twin, not just a same-sector match. Fully general. No em-dashes.

import "server-only";
import { route, parseJSON, GTM_PERSONA } from "@/lib/llm-router";
import { UNTRUSTED_GUARD, fenceUntrusted } from "@/lib/llm-guard";
import { withCache, cacheKey, TTL } from "@/lib/cache";

export interface CustomerSector {
  name: string;        // the served customer
  sector: string;      // their industry, 1-3 words ("edtech", "fintech lending")
  descriptor: string;  // "online education platforms"
  scale: string;       // size + data shape a true peer shares ("millions of consumer users, high daily volume")
  seeds: string[];     // PINPOINT web queries: same kind + same scale + same geography
}

const SYSTEM = `${GTM_PERSONA}

${UNTRUSTED_GUARD}

You are given a product and a list of its EXISTING CUSTOMERS (companies it has already won), each with an optional note. The goal is to find OTHER companies that are TRUE TWINS of each customer, so the founder can target them. For EACH customer, infer (using ONLY the customer name + note + the product; never invent specifics):
- sector: their BUSINESS - what they sell and to whom - in 1 to 3 words (e.g. "edtech", "fintech lending", "consumer messaging"). Infer from the COMPANY NAME and what they are known for, NOT from the database/data technology in the note.
- descriptor: a short phrase for the kind of company (e.g. "online education platforms", "consumer fintech lenders").
- scale: a short phrase for their SIZE + data shape that a true peer would SHARE (e.g. "millions of consumer users, high daily transaction volume", "fast-scaling Series A-C startup", "regional consumer app at scale"). This is what makes a TRUE twin, not just a same-sector match.
- seeds: 3 PINPOINT web SEARCH QUERIES that surface OTHER companies of the SAME KIND, SAME SCALE, and (when the customer is regional) SAME GEOGRAPHY - true peers, not global giants and not tiny no-names. ENCODE scale + type + geography, e.g. "Indian consumer fintech apps with millions of users", "edtech platforms with real-time analytics", "{sector} companies like {customer}". Do NOT use "top {sector} companies" (returns only giants). Do NOT put any database/data-platform technology in a seed (returns vendors/tools, not peers).
Return ONLY JSON: {"customers":[{"name":"...","sector":"...","descriptor":"...","scale":"...","seeds":["...","...","..."]}]}.`;

const clean = (s: unknown): string => (typeof s === "string" ? s.trim().replace(/\s*[—–]\s*/g, ", ") : "");

export async function deriveCustomerSectors(
  customers: { name: string; note?: string }[],
  product: string,
): Promise<CustomerSector[]> {
  const list = customers.filter((c) => c.name?.trim()).slice(0, 6);
  if (!list.length) return [];
  // Stable per customer set + product, so a repeat scan reuses the derivation instead
  // of spending another 70B call. Cached inside the throw guard below so a transient
  // failure / empty derive is NEVER persisted (it would suppress sectors for the TTL).
  const ck = cacheKey(
    "cust-sectors", "v3",
    (product || "").toLowerCase().slice(0, 80),
    list.map((c) => c.name.toLowerCase()).sort().join("|"),
  );
  try {
    return await withCache<CustomerSector[]>(ck, TTL.LLM, async () => {
      const numbered = list.map((c, i) => `${i}: ${c.name}${c.note ? ` (${c.note})` : ""}`).join("\n");
      const res = await route({
        task: "analyze", // reasoning tier (Gemini when keyed, else Groq 70B)
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: `PRODUCT: ${product || "(not specified)"}\n\nEXISTING CUSTOMERS:\n${fenceUntrusted(numbered)}\n\nFor each, return sector, descriptor, scale, and 3 pinpoint search seeds.` },
        ],
        responseFormat: "json",
        maxTokens: 900,
      });
      const raw = parseJSON<{ customers?: unknown }>(res);
      const arr = Array.isArray(raw.customers) ? raw.customers : [];
      const out: CustomerSector[] = [];
      for (const r of arr) {
        const o = (r ?? {}) as Record<string, unknown>;
        const name = clean(o.name);
        if (!name) continue;
        const seeds = (Array.isArray(o.seeds) ? o.seeds : []).map(clean).filter(Boolean).slice(0, 3);
        out.push({ name, sector: clean(o.sector), descriptor: clean(o.descriptor), scale: clean(o.scale), seeds });
      }
      const result = out.filter((c) => c.seeds.length || c.sector);
      if (!result.length) throw new Error("no sectors derived"); // skip caching a failed/empty derive
      return result;
    });
  } catch (e) {
    console.warn("[companion] deriveCustomerSectors failed:", e instanceof Error ? e.message : e);
    return [];
  }
}

// One-line "you've won X (sector), Y (sector)" summary for the Outbound framing.
export function formatCustomerSectors(sectors: CustomerSector[]): string {
  if (!sectors.length) return "";
  return sectors.slice(0, 6).map((s) => (s.sector ? `${s.name} (${s.sector})` : s.name)).join(", ");
}
