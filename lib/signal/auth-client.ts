"use client";

// Browser-side Supabase client for auth only (Google OAuth + session). Separate
// from lib/supabase.ts's browser client because auth needs sessions persisted
// and the URL session detected after the OAuth redirect.

import { createClient, type SupabaseClient, type Session } from "@supabase/supabase-js";

const clean = (v?: string) => v?.replace(/[^\x21-\x7E]/g, "") || "";

let client: SupabaseClient | null | undefined;

export function getAuthClient(): SupabaseClient | null {
  if (client !== undefined) return client;
  const url = clean(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const anon = clean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
  if (!url || !anon) { client = null; return null; }
  client = createClient(url, anon, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  return client;
}

// Warm the client as soon as this module loads on the client, so its async
// init (session detection, lock acquisition) is already underway before the
// user can click — part of the dead-first-click fix.
if (typeof window !== "undefined") getAuthClient();

export async function signInWithGoogle(): Promise<{ error?: string }> {
  const supa = getAuthClient();
  if (!supa) return { error: "Auth isn't configured." };
  // skipBrowserRedirect + an explicit assign() so the FIRST click always
  // navigates. (Relying on Supabase's internal auto-redirect was racing the
  // client's first-use initialization, so the first click sometimes no-op'd.)
  const { data, error } = await supa.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${window.location.origin}/signal`, skipBrowserRedirect: true },
  });
  if (error) return { error: error.message };
  if (data?.url) { window.location.assign(data.url); return {}; }
  return { error: "Couldn't start Google sign-in." };
}

export async function signOut(): Promise<void> {
  await getAuthClient()?.auth.signOut();
}

export type { Session };
