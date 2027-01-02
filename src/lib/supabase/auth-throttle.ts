import { createHmac } from "node:crypto";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

type AuthAction = "login" | "reset" | "verify";
export async function checkAuthThrottle(action: AuthAction, identifier: string): Promise<"allowed" | "limited" | "unavailable"> {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return "unavailable";
  // Never persist an email, username, IP address, or credential in the throttle table.
  const fingerprint = createHmac("sha256",key).update(action + ":" + identifier.trim().toLowerCase()).digest("hex");
  const admin = createAdminSupabaseClient();
  const {data,error} = await admin.rpc("consume_auth_attempt",{p_action:action,p_key:fingerprint});
  if (error || typeof data !== "boolean") return "unavailable";
  return data ? "allowed" : "limited";
}
