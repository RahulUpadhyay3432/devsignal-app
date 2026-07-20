// GET   /api/signal/integrations — load the user's integration config
// PATCH /api/signal/integrations — save the Slack webhook / enabled flag / requests
// POST  /api/signal/integrations — "Send test": fire one sample Slack message
//
// Slack is the one live integration (an incoming webhook the daily rescan posts to).
// `requested` records which not-yet-built integrations the user asked for (validation).

import { NextRequest, NextResponse } from "next/server";
import { loadMemory, mutateMemory } from "@/lib/signal/memory";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { isSlackWebhook, postSlack, sampleText } from "@/lib/signal/slack";
import type { IntegrationsConfig } from "@/lib/signal/types";

export const maxDuration = 15;

// Integration keys we recognise as "request access" targets.
const KNOWN_REQUESTS = new Set([
  "hubspot", "salesforce", "attio", "posthog", "segment", "amplitude", "gmail", "apollo", "outlook", "snowflake",
]);

const str = (v: unknown, cap: number): string => (typeof v === "string" ? v.trim().slice(0, cap) : "");

export async function GET(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  const mem = await loadMemory(userId);
  return NextResponse.json({ integrations: mem.integrations ?? null });
}

export async function PATCH(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  let body: { slackWebhookUrl?: unknown; slackEnabled?: unknown; requested?: unknown };
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid request body." }, { status: 400 }); }

  const hasWebhook = "slackWebhookUrl" in body;
  const hasEnabled = "slackEnabled" in body;
  const hasRequested = "requested" in body;
  if (!hasWebhook && !hasEnabled && !hasRequested) return NextResponse.json({ error: "Nothing to save." }, { status: 400 });

  const webhook = hasWebhook ? str(body.slackWebhookUrl, 1000) : undefined;
  if (hasWebhook && webhook && !isSlackWebhook(webhook)) {
    return NextResponse.json({ error: "That does not look like a Slack incoming webhook. It should start with https://hooks.slack.com/" }, { status: 400 });
  }
  const enabled = hasEnabled ? Boolean(body.slackEnabled) : undefined;
  const requested = hasRequested && Array.isArray(body.requested)
    ? [...new Set((body.requested as unknown[]).map((r) => str(r, 40).toLowerCase()).filter((r) => KNOWN_REQUESTS.has(r)))]
    : undefined;

  const now = new Date().toISOString();
  let saved: IntegrationsConfig | null = null;
  let error: string | null = null;
  await mutateMemory(userId, (mem) => {
    const prev: IntegrationsConfig = mem.integrations ?? { updatedAt: now };
    const next: IntegrationsConfig = { ...prev, updatedAt: now };
    if (hasWebhook) next.slackWebhookUrl = webhook || undefined;
    if (requested) next.requested = requested;
    if (enabled !== undefined) {
      const effective = hasWebhook ? webhook : prev.slackWebhookUrl;
      if (enabled && !isSlackWebhook(effective || "")) { error = "Add a valid Slack webhook URL before enabling alerts."; return; }
      next.slackEnabled = enabled;
    }
    mem.integrations = next;
    saved = next;
  });

  if (error) return NextResponse.json({ error }, { status: 400 });
  return NextResponse.json({ integrations: saved });
}

// "Send test" — fire one sample message to the provided (or saved) webhook.
export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  let body: { slackWebhookUrl?: unknown };
  try { body = await req.json(); } catch { body = {}; }
  let url = str(body.slackWebhookUrl, 1000);
  if (!url) { const mem = await loadMemory(userId); url = mem.integrations?.slackWebhookUrl ?? ""; }
  if (!isSlackWebhook(url)) return NextResponse.json({ ok: false, error: "Add a valid Slack webhook URL first." }, { status: 400 });

  const ok = await postSlack(url, sampleText());
  return NextResponse.json(ok ? { ok: true } : { ok: false, error: "Slack rejected the message. Double-check the webhook URL." });
}
