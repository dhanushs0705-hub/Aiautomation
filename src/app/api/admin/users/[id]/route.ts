import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { PLAN_TIERS, STORAGE_BUCKET } from "@/lib/constants";
import { adminUpdateUserSchema } from "@/lib/validation";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { context, response } = await requireApiAuth({ ownerOnly: true });
  if (response) return response;

  try {
    const { id: targetUserId } = await params;
    const body = await request.json();
    const parsed = adminUpdateUserSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid update payload." },
        { status: 400 }
      );
    }

    const admin = createAdminSupabaseClient();

    const { data: targetUser } = await admin
      .from("profiles")
      .select("id, email, role, is_allowed, storage_quota_bytes")
      .eq("id", targetUserId)
      .maybeSingle();

    if (!targetUser) {
      return NextResponse.json({ error: "User not found." }, { status: 404 });
    }

    // Prevent owner from accidentally locking themselves out
    if (
      targetUser.id === context.userId &&
      parsed.data.is_allowed === false
    ) {
      return NextResponse.json(
        { error: "You cannot suspend your own owner account." },
        { status: 400 }
      );
    }

    const updates: Record<string, unknown> = {};
    const auditEntries: Array<Record<string, unknown>> = [];

    if (
      parsed.data.is_allowed !== undefined &&
      parsed.data.is_allowed !== targetUser.is_allowed
    ) {
      updates.is_allowed = parsed.data.is_allowed;
      auditEntries.push({
        actor_id: context.userId,
        target_user_id: targetUserId,
        action: parsed.data.is_allowed ? "user_allowed" : "user_blocked",
        previous_value: { is_allowed: targetUser.is_allowed },
        new_value: { is_allowed: parsed.data.is_allowed },
        note: parsed.data.note ?? null,
      });
    }

    if (
      parsed.data.storage_quota_bytes !== undefined &&
      parsed.data.storage_quota_bytes !== Number(targetUser.storage_quota_bytes)
    ) {
      updates.storage_quota_bytes = parsed.data.storage_quota_bytes;
      auditEntries.push({
        actor_id: context.userId,
        target_user_id: targetUserId,
        action: "quota_updated",
        previous_value: { storage_quota_bytes: Number(targetUser.storage_quota_bytes) },
        new_value: { storage_quota_bytes: parsed.data.storage_quota_bytes },
        note: parsed.data.note ?? null,
      });
    }

    if (parsed.data.plan_tier !== undefined) {
      const plan = PLAN_TIERS[parsed.data.plan_tier];
      updates.plan_tier = parsed.data.plan_tier;
      updates.plan_selected = true;
      updates.storage_quota_bytes = plan.storageQuotaBytes;
      updates.credits_limit = plan.creditsLimit;
      updates.credits_remaining = plan.creditsLimit;
      auditEntries.push({
        actor_id: context.userId,
        target_user_id: targetUserId,
        action: "plan_updated",
        previous_value: null,
        new_value: { plan_tier: parsed.data.plan_tier },
        note: parsed.data.note ?? null,
      });
    }

    if (parsed.data.credits_remaining !== undefined) {
      updates.credits_remaining = parsed.data.credits_remaining;
      auditEntries.push({
        actor_id: context.userId,
        target_user_id: targetUserId,
        action: "credits_updated",
        previous_value: null,
        new_value: { credits_remaining: parsed.data.credits_remaining },
        note: parsed.data.note ?? null,
      });
    }

    if (parsed.data.reset_to_google === true) {
      if (targetUser.id === context.userId) {
        return NextResponse.json(
          { error: "You cannot reset your own owner account." },
          { status: 400 }
        );
      }
      updates.onboarding_completed = false;
      updates.username = null;
      updates.plan_selected = false;
      updates.is_allowed = true;

      // Revoke active sessions so the user must sign in with Google from the start
      await admin.auth.admin.signOut(targetUserId, "global").catch(() => undefined);

      auditEntries.push({
        actor_id: context.userId,
        target_user_id: targetUserId,
        action: "reset_to_google_login",
        previous_value: { email: targetUser.email },
        new_value: { onboarding_completed: false, username: null },
        note: parsed.data.note ?? "Forced fresh Google sign-in & onboarding",
      });
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ user: targetUser });
    }

    const { data: updatedUser, error: updateError } = await admin
      .from("profiles")
      .update(updates)
      .eq("id", targetUserId)
      .select("*")
      .single();

    if (updateError) {
      const msg = updateError.message.includes("schema cache")
        ? "Database migration 0002_plans_credits_active_users.sql needs to be run in Supabase SQL Editor (then run NOTIFY pgrst, 'reload schema')."
        : updateError.message;
      return NextResponse.json({ error: msg }, { status: 500 });
    }

    if (auditEntries.length > 0) {
      await admin.from("admin_audit_logs").insert(auditEntries);
    }

    return NextResponse.json({ user: updatedUser });
  } catch (err) {
    console.error("[PATCH /api/admin/users/[id]] Error:", err);
    return NextResponse.json(
      { error: "Failed to update user governance settings." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { context, response } = await requireApiAuth({ ownerOnly: true });
  if (response) return response;

  try {
    const { id: targetUserId } = await params;

    if (targetUserId === context.userId) {
      return NextResponse.json(
        { error: "You cannot remove your own owner account." },
        { status: 400 }
      );
    }

    const admin = createAdminSupabaseClient();
    const { data: targetUser } = await admin
      .from("profiles")
      .select("id, email, role")
      .eq("id", targetUserId)
      .maybeSingle();

    if (!targetUser) {
      return NextResponse.json({ error: "User not found." }, { status: 404 });
    }

    if (targetUser.role === "owner") {
      return NextResponse.json(
        { error: "Cannot remove another owner account." },
        { status: 400 }
      );
    }

    // 1. Delete all archived invoice PDFs from private storage
    const { data: invFiles } = await admin
      .from("invoices")
      .select("pdf_storage_path")
      .eq("user_id", targetUserId);

    const paths = (invFiles ?? [])
      .map((r) => r.pdf_storage_path)
      .filter((p): p is string => Boolean(p));

    if (paths.length > 0) {
      await admin.storage.from(STORAGE_BUCKET).remove(paths);
    }

    // 2. Log removal before deleting auth user (target_user_id becomes NULL via ON DELETE SET NULL)
    await admin.from("admin_audit_logs").insert({
      actor_id: context.userId,
      target_user_id: targetUserId,
      action: "user_removed",
      previous_value: { email: targetUser.email, deleted_pdfs: paths.length },
      new_value: null,
      note: `Removed user ${targetUser.email}`,
    });

    // 3. Delete user from Supabase Auth (cascades to profiles, invoices, chats, AI logs)
    const { error: deleteErr } = await admin.auth.admin.deleteUser(targetUserId);
    if (deleteErr) {
      return NextResponse.json(
        { error: `Failed to delete user: ${deleteErr.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[DELETE /api/admin/users/[id]] Error:", err);
    return NextResponse.json(
      { error: "Failed to remove user." },
      { status: 500 }
    );
  }
}
