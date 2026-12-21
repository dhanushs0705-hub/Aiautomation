import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { PLAN_TIERS } from "@/lib/constants";
import { planSelectionSchema } from "@/lib/validation";
import type { PlanTier } from "@/types/database";

export async function PATCH(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const parsed = planSelectionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid plan selection." },
        { status: 400 }
      );
    }

    const tier: PlanTier = parsed.data.plan_tier;
    const plan = PLAN_TIERS[tier];
    const admin = createAdminSupabaseClient();

    const { data, error } = await admin
      .from("profiles")
      .update({
        plan_tier: tier,
        plan_selected: true,
        storage_quota_bytes: plan.storageQuotaBytes,
        credits_limit: plan.creditsLimit,
        credits_remaining: plan.creditsLimit,
        last_active_at: new Date().toISOString(),
      })
      .eq("id", context.userId)
      .select("*")
      .single();

    if (error) {
      const msg = error.message.includes("schema cache")
        ? "Database migration 0002_plans_credits_active_users.sql needs to be run in Supabase SQL Editor."
        : error.message;
      return NextResponse.json({ error: msg }, { status: 500 });
    }

    return NextResponse.json({ profile: data, plan });
  } catch (err) {
    console.error("[PATCH /api/profile/plan] Error:", err);
    return NextResponse.json(
      { error: "Unable to update plan right now." },
      { status: 500 }
    );
  }
}
