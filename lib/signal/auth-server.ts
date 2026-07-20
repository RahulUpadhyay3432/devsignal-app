// Server-side: derive the authenticated user id from a request's Bearer token.
// The signal APIs key all memory to this id, so each user's data is private.
// (Token verification here is the gate; Supabase RLS is a later hardening step.)

import { getServiceClient } from "@/lib/supabase";

export async function userIdFromRequest(req: Request): Promise<string | null> {
  // LOCAL-ONLY auth bypass for testing. Gated on NODE_ENV !== "production" AND an
  // explicit DEV_USER_ID env var. Vercel builds every deployment (prod + preview)
  // with NODE_ENV="production", so this can NEVER activate on a deploy. It only
  // works under local `next dev`. Never set DEV_USER_ID in any hosted environment.
  if (process.env.NODE_ENV !== "production" && process.env.DEV_USER_ID) {
    return process.env.DEV_USER_ID;
  }

  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return null;

  const supa = getServiceClient();
  if (!supa) return null;
  try {
    const { data, error } = await supa.auth.getUser(token);
    if (error || !data.user) return null;
    return data.user.id;
  } catch (err) {
    // A thrown error here is NOT a bad token (that returns a non-throwing error
    // above) but an auth-service failure (down, misconfigured, rate-limited).
    // Log it so it does not masquerade as "unauthorized" with no trace.
    console.error("[auth] userIdFromRequest token check threw:", err instanceof Error ? err.message : err);
    return null;
  }
}
