// GET   /api/signal/context — load the user's GTM playbook + imported metrics
// PATCH /api/signal/context — save the playbook and/or metrics
// All optional. These deepen the chat + the read; nothing breaks when absent.

import { NextRequest, NextResponse } from "next/server";
import { loadMemory, mutateMemory, removeLearning } from "@/lib/signal/memory";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import type { UserMetrics } from "@/lib/signal/types";

export const maxDuration = 15;

export async function GET(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const mem = await loadMemory(userId);
  return NextResponse.json({
    playbook: mem.playbook ?? null,
    metrics: mem.metrics ?? null,
    learnings: mem.learnings?.items ?? [],
    funding: mem.funding ?? null,
    customers: mem.customers ?? [],          // companies mined from their site (the outbound seed)
    sitePositioning: mem.sitePositioning ?? null,
  });
}

// DELETE /api/signal/context?learning=<text> — forget one distilled learning.
export async function DELETE(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const text = new URL(req.url).searchParams.get("learning") ?? "";
  if (!text.trim()) return NextResponse.json({ error: "learning is required." }, { status: 400 });

  await mutateMemory(userId, (mem) => removeLearning(mem, text));
  return NextResponse.json({ ok: true });
}

const num = (v: unknown): number | undefined => {
  if (v === "" || v === null || v === undefined) return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};
const str = (v: unknown, cap: number): string => (typeof v === "string" ? v.trim().slice(0, cap) : "");

export async function PATCH(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  let body: { playbook?: Record<string, unknown>; metrics?: Record<string, unknown>; funding?: Record<string, unknown>; customers?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const now = new Date().toISOString();
  let playbookFields: { worked: string; notWorked: string; motion: string; goal?: string } | undefined;
  let metrics: UserMetrics | undefined;
  let fundingFields: { series?: string; when?: string } | undefined;

  // Customers (companies already won) — the user can add the ones site-intel missed.
  // Drives outbound lookalikes. Undefined = not in this PATCH; an array replaces the list.
  let customers: { name: string; note?: string }[] | undefined;
  if (Array.isArray(body.customers)) {
    customers = (body.customers as unknown[])
      .map((c) => ({ name: str((c as Record<string, unknown>)?.name ?? c, 80), note: str((c as Record<string, unknown>)?.note, 200) || undefined }))
      .filter((c) => c.name)
      .slice(0, 20);
  }

  if (body.funding && typeof body.funding === "object") {
    const f = body.funding;
    const series = str(f.series, 40);
    const when = str(f.when, 40);
    fundingFields = { series: series || undefined, when: when || undefined };
  }

  if (body.playbook && typeof body.playbook === "object") {
    const p = body.playbook;
    const worked = str(p.worked, 4000);
    const notWorked = str(p.notWorked, 4000);
    const motion = str(p.motion, 200);
    const goal = str(p.goal, 500);
    if (worked || notWorked || motion || goal) playbookFields = { worked, notWorked, motion, goal: goal || undefined };
  }

  if (body.metrics && typeof body.metrics === "object") {
    const m = body.metrics;
    const custom = Array.isArray(m.custom)
      ? (m.custom as unknown[])
          .map((c) => {
            const o = c && typeof c === "object" ? (c as Record<string, unknown>) : {};
            return { label: str(o.label, 80), value: str(o.value, 80) };
          })
          .filter((c) => c.label || c.value)
          .slice(0, 12)
      : [];
    metrics = {
      signups: num(m.signups), activationPct: num(m.activationPct), wauMau: num(m.wauMau),
      mrr: num(m.mrr), conversionPct: num(m.conversionPct), churnPct: num(m.churnPct),
      custom, updatedAt: now,
    };
  }

  if (!playbookFields && !metrics && !fundingFields && !customers) {
    return NextResponse.json({ error: "Nothing to save." }, { status: 400 });
  }

  await mutateMemory(userId, (mem) => {
    if (playbookFields) {
      // Merge so a Settings edit keeps the challenges seeded from the intake.
      mem.playbook = {
        ...(mem.playbook ?? { worked: "", notWorked: "", motion: "", updatedAt: now }),
        worked: playbookFields.worked,
        notWorked: playbookFields.notWorked,
        motion: playbookFields.motion,
        goal: playbookFields.goal,
        updatedAt: now,
      };
    }
    if (metrics) mem.metrics = metrics;
    // A user correction always wins over the auto guess (source "user").
    if (fundingFields) mem.funding = { ...fundingFields, source: "user", updatedAt: now };
    if (customers) mem.customers = customers;
  });

  return NextResponse.json({ playbook: playbookFields ?? null, metrics: metrics ?? null, funding: fundingFields ?? null, customers: customers ?? null });
}
