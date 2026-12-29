import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { businessProfileSchema } from "@/lib/voice-invoice-calc";

export async function PATCH(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const parsed = businessProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid business details." },
        { status: 400 }
      );
    }

    const admin = createAdminSupabaseClient();
    const { data, error } = await admin
      .from("profiles")
      .update({
        business_name: parsed.data.business_name,
        business_address: parsed.data.business_address,
        business_phone: parsed.data.business_phone,
        business_gstin: parsed.data.business_gstin?.trim() || null,
        ...(typeof body?.business_upi_id === "string"
          ? { business_upi_id: body.business_upi_id.trim() || null }
          : {}),
      })
      .eq("id", context.userId)
      .select("business_name, business_address, business_phone, business_gstin, business_upi_id")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ business: data });
  } catch (err) {
    console.error("[PATCH /api/profile/business] Error:", err);
    return NextResponse.json(
      { error: "Failed to save business settings." },
      { status: 500 }
    );
  }
}
