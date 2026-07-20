// Pure formatters that turn the user's manually-provided context (GTM playbook,
// metrics, distilled learnings) into compact prompt blocks. No LLM, no Date.now.
// Reused by the chat (ask.ts) and the read (synthesis.ts) so both reason from the
// same self-reported truth.

import type { GtmPlaybook, UserMetrics, UserLearnings, UserFunding } from "./types";

export function formatPlaybook(p?: GtmPlaybook): string {
  if (!p) return "";
  const parts: string[] = [];
  if (p.challenges?.length) parts.push(`Challenges they say they're facing: ${p.challenges.join(", ")}`);
  if (p.goal) parts.push(`Their goal: ${p.goal}`);
  if (p.motion) parts.push(`GTM motion: ${p.motion}`);
  if (p.worked) parts.push(`What has worked: ${p.worked}`);
  if (p.notWorked) parts.push(`What has not worked: ${p.notWorked}`);
  return parts.join("\n");
}

export function formatMetrics(m?: UserMetrics): string {
  if (!m) return "";
  const rows: string[] = [];
  const add = (label: string, v: number | undefined, suffix = "") => {
    if (typeof v === "number" && Number.isFinite(v)) rows.push(`${label}: ${v}${suffix}`);
  };
  add("Signups", m.signups);
  add("Activation", m.activationPct, "%");
  add("WAU/MAU", m.wauMau);
  add("MRR", m.mrr);
  add("Conversion", m.conversionPct, "%");
  add("Churn", m.churnPct, "%");
  for (const c of m.custom ?? []) if (c.label && c.value) rows.push(`${c.label}: ${c.value}`);
  return rows.join("\n");
}

export function formatLearnings(l?: UserLearnings, limit = 30): string {
  if (!l?.items?.length) return "";
  return l.items.slice(0, limit).map((it) => `- ${it.text}`).join("\n");
}

export function formatFunding(f?: UserFunding): string {
  if (!f || (!f.series && !f.when)) return "";
  const parts: string[] = [];
  if (f.series) parts.push(f.series);
  if (f.when) parts.push(`funded ${f.when}`);
  return `Funding stage: ${parts.join(", ")}`;
}

// Companies the user has already won (mined from their site), and their own
// positioning. Customers are the best lookalike seed for outbound; positioning grounds
// the read + the competitor-positioning feature in their real words.
export function formatCustomers(customers?: { name: string; note?: string }[]): string {
  if (!customers?.length) return "";
  return `Companies they have already won (their customers, the best lookalike seed for outbound): ${customers.slice(0, 12).map((c) => c.name).join(", ")}`;
}

export function formatSitePositioning(p?: string): string {
  return p ? `Their own positioning (from their website): ${p}` : "";
}

// One combined block for the read synthesis (stage + playbook + metrics + customers +
// positioning). Learnings are a chat-session concept and stay out. Empty when nothing set.
export function formatReadContext(
  playbook?: GtmPlaybook,
  metrics?: UserMetrics,
  funding?: UserFunding,
  customers?: { name: string; note?: string }[],
  sitePositioning?: string,
): string {
  const sections: string[] = [];
  const fn = formatFunding(funding);
  const pb = formatPlaybook(playbook);
  const mt = formatMetrics(metrics);
  const cu = formatCustomers(customers);
  const sp = formatSitePositioning(sitePositioning);
  if (fn) sections.push(fn);
  if (pb) sections.push(pb);
  if (mt) sections.push(`Self-reported metrics:\n${mt}`);
  if (cu) sections.push(cu);
  if (sp) sections.push(sp);
  return sections.join("\n");
}
