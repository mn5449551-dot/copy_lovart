import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabaseUrl } from "./config";

// Service-role client for trusted server-only writes (generated assets / canvas
// elements / task terminal states produced by background generation). It bypasses
// RLS, so callers MUST still scope every query by owner_id. Returns null when no
// service-role key is configured, in which case callers fall back to the
// request-scoped user client (current behavior).
export function createServiceRoleSupabaseClient(): SupabaseClient | null {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !key) {
    return null;
  }

  return createClient(supabaseUrl, key, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}
