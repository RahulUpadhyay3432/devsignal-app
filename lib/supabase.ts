// Supabase clients
// - Server client: SERVICE ROLE key. Bypasses RLS. Used for writing reports,
//   reading reports server-side, and managing the API response cache.
//   NEVER import this into a Client Component.
// - Browser client: ANON key. Used for client-side reads of public reports.
//
// Both are lazy singletons. If Supabase env vars are missing, getServiceClient()
// returns null and all persistence falls back to the in-memory store — the app
// works fully without a database (reports just won't survive a server restart).

import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Sanitize env values to printable ASCII. Defends against stray whitespace,
// CRLF, BOMs, and invisible/corrupted characters that sneak into .env files —
// a common footgun that makes createClient throw "Invalid supabaseUrl:
// malformed". Supabase URLs and JWT keys are pure printable ASCII, so this is
// lossless for valid values.
const sanitizeEnv = (v?: string): string | undefined => {
  const cleaned = v?.replace(/[^\x21-\x7E]/g, "");
  return cleaned && cleaned.length > 0 ? cleaned : undefined;
};

const SUPABASE_URL = sanitizeEnv(process.env.NEXT_PUBLIC_SUPABASE_URL);
const SERVICE_ROLE_KEY = sanitizeEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
const ANON_KEY = sanitizeEnv(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

// Table names (namespaced — this Supabase project is shared with other apps)
export const REPORTS_TABLE = "devsignal_reports";
export const CACHE_TABLE = "devsignal_cache";
export const OUTCOMES_TABLE = "devsignal_outcomes";

let serviceClient: SupabaseClient | null | undefined;
let browserClient: SupabaseClient | null | undefined;

/** True when server-side persistence is available. */
export function isSupabaseConfigured(): boolean {
  return !!(SUPABASE_URL && SERVICE_ROLE_KEY);
}

/**
 * Server-side client with the service role key. Bypasses RLS.
 * Returns null if env vars are missing (app degrades to in-memory).
 * Server-only — do not import into client components.
 */
export function getServiceClient(): SupabaseClient | null {
  if (serviceClient !== undefined) return serviceClient;

  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
    serviceClient = null;
    return null;
  }

  serviceClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return serviceClient;
}

/**
 * Browser/anon client for client-side public reads.
 * Returns null if env vars are missing.
 */
export function getBrowserClient(): SupabaseClient | null {
  if (browserClient !== undefined) return browserClient;

  if (!SUPABASE_URL || !ANON_KEY) {
    browserClient = null;
    return null;
  }

  browserClient = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return browserClient;
}
