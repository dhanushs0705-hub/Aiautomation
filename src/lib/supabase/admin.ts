import { createClient } from "@supabase/supabase-js";

/**
 * Service-role Supabase client (SERVER ONLY).
 * Used strictly for:
 *  - username -> email resolution during login
 *  - linking onboarding password to auth.users
 *  - WhatsApp webhook ingestion
 *  - owner governance portal telemetry & access updates
 */
export function createAdminSupabaseClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error(
      "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variable."
    );
  }

  return createClient(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
