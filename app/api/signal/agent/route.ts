// POST /api/signal/agent — run a grounded GTM job, STREAMED over SSE. The body is a
// CONFIRMED plan { templateId, params } (the planner + the user picked it; see
// /api/signal/agent/plan). The stream carries REAL stage events as the engine completes
// each grounded step, then a terminal `done` event with the receipted result + what was
// persisted. Mirrors the import SSE route: every claim is grounded or absent, every stage
// count is real, and any failure surfaces as an honest, generic error.

import { NextRequest, NextResponse } from "next/server";
import { userIdFromRequest } from "@/lib/signal/auth-server";
import { loadMemory, mutateMemory } from "@/lib/signal/memory";
import { authedLlmLimiter, checkLimit } from "@/lib/ratelimit";
import { resolveUserTool } from "@/lib/companion/accounts";
import { deriveIcpProfileFromInputs } from "@/lib/companion/icp-profile";
import { segmentOf, syncOutcomes } from "@/lib/signal/outcomes";
import { persistImported } from "@/lib/companion/import";
import { runJob, getTemplate, type JobContext } from "@/lib/signal/orchestrate";
import type { IcpProfile } from "@/lib/signal/types";

export const maxDuration = 120;

const enc = new TextEncoder();
function emit(ctrl: ReadableStreamDefaultController<Uint8Array>, ev: Record<string, unknown>): void {
  try { ctrl.enqueue(enc.encode(`data: ${JSON.stringify(ev)}\n\n`)); } catch { /* stream closed */ }
}

export async function POST(req: NextRequest): Promise<Response> {
  const userId = await userIdFromRequest(req);
  if (!userId) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const limited = await checkLimit(authedLlmLimiter, userId);
  if (limited) return limited;

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const templateId = typeof body.templateId === "string" ? body.templateId : "";
  const params = (body.params && typeof body.params === "object") ? body.params as Record<string, unknown> : {};
  if (!templateId || !getTemplate(templateId)) {
    return NextResponse.json({ error: "Pick a job to run." }, { status: 400 });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(ctrl) {
      try {
        const mem = await loadMemory(userId);
        const userTool = resolveUserTool(mem);
        const segment = segmentOf(mem);

        // Ground the job in the user's own fit definition (stored ICP, else derive one).
        let icpProfile: IcpProfile | null = mem.icpProfile ?? null;
        if (!icpProfile) {
          icpProfile = await deriveIcpProfileFromInputs({
            productName: mem.baseline?.readResult?.repo?.displayName || userTool,
            description: mem.icp?.description || mem.baseline?.readResult?.repo?.category || "",
            category: mem.baseline?.readResult?.repo?.category || "",
            positioning: mem.sitePositioning || "",
            keywords: mem.icp?.keywords ?? [],
            competitors: (mem.icp?.competitorRepos ?? []),
            customers: mem.customers ?? [],
          }).catch(() => null);
        }

        const ctx: JobContext = {
          userId, mem, userTool, icpProfile, icpRubric: mem.icpRubric ?? null,
          icpDescription: mem.icp?.description || userTool, segment,
          serperKey: process.env.SERPER_API_KEY,
        };

        const { result, accounts } = await runJob(templateId, params, ctx, (ev) => emit(ctrl, { type: "stage", ...ev }));

        // REMEMBER: persist researched/verified companies so the cockpit + outcome loop keep them.
        let persisted = { added: 0, merged: 0 };
        if (accounts.length) {
          persisted = await mutateMemory(userId, (m) => persistImported(m, accounts));
          syncOutcomes(userId).catch(() => {});
        }
        result.persistedCount = persisted.added + persisted.merged;

        emit(ctrl, { type: "done", result, persisted });
      } catch (err) {
        // Log detail server-side only; stream a GENERIC message so no provider body leaks.
        console.error("[signal/agent]", err instanceof Error ? err.message : err);
        emit(ctrl, { type: "error", error: "The job could not finish. Please try again." });
      } finally {
        ctrl.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
