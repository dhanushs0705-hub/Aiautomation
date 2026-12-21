import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { profileUpdateSchema } from "@/lib/validation";
import { normalizePhoneNumber } from "@/lib/utils";

export async function GET() {
  const { context, response } = await requireApiAuth();
  if (response) return response;
  return NextResponse.json({ profile: context.profile });
}

export async function PATCH(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const parsed = profileUpdateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid profile data." },
        { status: 400 }
      );
    }

    const admin = createAdminSupabaseClient();
    const updates: Record<string, unknown> = {};

    if (parsed.data.full_name !== undefined) {
      updates.full_name = parsed.data.full_name;
    }

    if (parsed.data.whatsapp_number !== undefined) {
      const normalized = normalizePhoneNumber(parsed.data.whatsapp_number);
      if (normalized) {
        const { data: conflict } = await admin
          .from("profiles")
          .select("id")
          .eq("whatsapp_number", normalized)
          .neq("id", context.userId)
          .maybeSingle();

        if (conflict) {
          return NextResponse.json(
            { error: "This WhatsApp number is already linked to another account." },
            { status: 409 }
          );
        }
      }
      updates.whatsapp_number = normalized;
    }

    const { data, error } = await admin
      .from("profiles")
      .update(updates)
      .eq("id", context.userId)
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ profile: data });
  } catch (err) {
    console.error("[profile PATCH] Error:", err);
    return NextResponse.json(
      { error: "Failed to update profile." },
      { status: 500 }
    );
  }
}
