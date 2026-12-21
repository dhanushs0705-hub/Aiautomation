import React from "react";
import { requirePageAuth } from "@/lib/supabase/auth-guard";

export const dynamic = "force-dynamic";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { AdminDashboardClient } from "@/components/admin/AdminDashboardClient";
import type {
  AdminAuditLog,
  AdminUserMetric,
  PlatformTelemetry,
} from "@/types/database";

export default async function AdminPage() {
  const { userId } = await requirePageAuth({ ownerOnly: true });
  const admin = createAdminSupabaseClient();

  const [telemetryRes, usersRes, auditRes] = await Promise.all([
    admin.rpc("get_owner_platform_telemetry"),
    admin.rpc("get_owner_user_metrics"),
    admin
      .from("admin_audit_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(40),
  ]);

  const tRow = Array.isArray(telemetryRes.data)
    ? telemetryRes.data[0]
    : telemetryRes.data;

  const telemetry: PlatformTelemetry = {
    total_users: Number(tRow?.total_users ?? 0),
    active_now_users: Number(tRow?.active_now_users ?? 0),
    active_users_7d: Number(tRow?.active_users_7d ?? 0),
    total_invoices: Number(tRow?.total_invoices ?? 0),
    total_storage_bytes: Number(tRow?.total_storage_bytes ?? 0),
    total_ai_tokens: Number(tRow?.total_ai_tokens ?? 0),
    total_ai_calls: Number(tRow?.total_ai_calls ?? 0),
    total_credits_remaining: Number(tRow?.total_credits_remaining ?? 0),
  };

  const fifteenMinAgo = Date.now() - 15 * 60 * 1000;
  const users = ((usersRes.data ?? []) as AdminUserMetric[]).map((u) => ({
    ...u,
    plan_tier: (u.plan_tier || "lite") as AdminUserMetric["plan_tier"],
    plan_selected: Boolean(u.plan_selected),
    credits_limit: Number(u.credits_limit ?? 50),
    credits_remaining: Number(u.credits_remaining ?? 50),
    is_online:
      typeof u.is_online === "boolean"
        ? u.is_online
        : new Date(u.last_active_at).getTime() >= fifteenMinAgo,
    invoice_count: Number(u.invoice_count ?? 0),
    storage_used_bytes: Number(u.storage_used_bytes ?? 0),
    storage_quota_bytes: Number(u.storage_quota_bytes ?? 524_288_000),
    ai_calls_count: Number(u.ai_calls_count ?? 0),
    ai_tokens_used: Number(u.ai_tokens_used ?? 0),
  }));

  const emailMap = new Map(users.map((u) => [u.id, u.email]));
  const auditLogs: AdminAuditLog[] = (auditRes.data ?? []).map((log) => ({
    ...log,
    actor_email: emailMap.get(log.actor_id) ?? log.actor_id,
    target_email: log.target_user_id
      ? (emailMap.get(log.target_user_id) ?? log.target_user_id)
      : undefined,
  }));

  return (
    <AdminDashboardClient
      currentOwnerId={userId}
      initialTelemetry={telemetry}
      initialUsers={users}
      initialAuditLogs={auditLogs}
    />
  );
}
