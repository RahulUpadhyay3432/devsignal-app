// Slack notifier — the one LIVE integration. The daily rescan posts a concise,
// honest summary of new public signals to a user-provided incoming webhook. No
// OAuth: the user pastes an https://hooks.slack.com/... URL. Best-effort by
// construction: a bad webhook returns false and NEVER throws, so it can never
// break a rescan or the cron batch. No em-dashes in any copy.

import "server-only";
import { fetchWithRetry } from "@/lib/fetch-retry";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://devsignal-rho.vercel.app";
const SLACK_HOST = /^https:\/\/hooks\.slack\.com\//i;

export function isSlackWebhook(url: string): boolean {
  return SLACK_HOST.test((url || "").trim());
}

export interface RescanAlert {
  repo: string;
  newTriggers: { account: string; type: string; detail: string }[];
  digest: string | null;
  topAccounts: { name: string; score: number }[];
}

function triggerEmoji(type: string): string {
  return type === "funding" ? ":moneybag:" : type === "launch" ? ":rocket:" : ":zap:";
}

function triggerPhrase(t: { type: string; detail: string }): string {
  if (t.type === "funding") return t.detail.replace(/^Raised/i, "raised a");
  if (t.type === "launch") return "recently launched a product";
  return t.detail;
}

// The rescan alert, as Slack mrkdwn text.
export function buildRescanText(a: RescanAlert): string {
  const lines: string[] = [];
  const n = a.newTriggers.length;
  lines.push(`*DevSignal* found ${n ? `${n} new signal${n === 1 ? "" : "s"}` : "fresh activity"} on *${a.repo}*`);
  for (const t of a.newTriggers.slice(0, 5)) {
    lines.push(`${triggerEmoji(t.type)} *${t.account}* ${triggerPhrase(t)}`);
  }
  if (!a.newTriggers.length && a.digest) lines.push(`• ${a.digest}`);
  if (a.topAccounts.length) {
    lines.push(`Worth a look: ${a.topAccounts.slice(0, 2).map((x) => `*${x.name}* (why-now ${Math.round(x.score)})`).join(", ")}`);
  }
  lines.push(`<${APP_URL}/signal|Open your read>`);
  return lines.join("\n");
}

// The "Send test" message, so the user can confirm the webhook works.
export function sampleText(): string {
  return [
    "*DevSignal* is connected. :white_check_mark:",
    "This is what an alert looks like when the scrapers find something:",
    ":moneybag: *Keploy* raised a Seed (Mar 2022)",
    ":rocket: *Altinity* recently launched a product",
    `<${APP_URL}/signal|Open your read>`,
  ].join("\n");
}

// POST mrkdwn text to a Slack incoming webhook. Returns true on a 2xx, false on
// anything else (bad URL, network error, Slack rejection). Never throws.
export async function postSlack(webhookUrl: string, text: string): Promise<boolean> {
  if (!isSlackWebhook(webhookUrl)) return false;
  try {
    const res = await fetchWithRetry(
      webhookUrl,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) },
      { retries: 1, timeoutMs: 10_000 },
    );
    return res.ok;
  } catch {
    return false;
  }
}
