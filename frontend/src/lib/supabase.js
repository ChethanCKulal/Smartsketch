/**
 * The one Supabase browser client.
 *
 * Only the publishable (anon) key is used here — it is designed to be shipped
 * to browsers, and Row Level Security decides what it may read or write. The
 * service-role key must never appear in frontend code or in a VITE_ variable.
 *
 * The project already spells the public key `VITE_SUPABASE_PUBLISHABLE_KEY`;
 * `VITE_SUPABASE_ANON_KEY` is accepted as well because most Supabase docs and
 * dashboards use that name.
 */

import { createClient } from "@supabase/supabase-js";

const env = import.meta.env || {};

export const SUPABASE_URL = String(env.VITE_SUPABASE_URL || "").trim();
export const SUPABASE_KEY = String(
  env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY || ""
).trim();

/** False when the project has no Supabase credentials compiled in. */
export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_KEY);

let client = null;

/** The shared client, or null when Supabase is not configured. */
export function getSupabase() {
  if (!isSupabaseConfigured) return null;
  if (client) return client;
  client = createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      // Recovery / confirmation links carry tokens in the URL fragment.
      detectSessionInUrl: true,
      flowType: "implicit",
    },
  });
  return client;
}

export const THUMBNAIL_BUCKET = "diagram-thumbnails";
export const IMAGE_BUCKET = "diagram-images";

/** Where Supabase should send the browser back after an email link. */
export function authRedirectUrl() {
  if (typeof window === "undefined") return undefined;
  // No hash: the auth library needs the fragment to read the tokens it adds,
  // and the app routes to #/reset-password from its PASSWORD_RECOVERY event.
  return `${window.location.origin}${window.location.pathname}`;
}
