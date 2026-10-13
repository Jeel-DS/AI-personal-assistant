import { createClient as createSupabaseClient } from "@supabase/supabase-js";
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("Reminder processing requires the server-only SUPABASE_SERVICE_ROLE_KEY.");
  return createSupabaseClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}
