import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

const forgotSchema = z.object({
  identifier: z.string().trim().min(2, "Enter your username or Gmail address.").max(120),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = forgotSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input." },
        { status: 400 }
      );
    }

    const identifier = parsed.data.identifier.toLowerCase().trim();
    const admin = createAdminSupabaseClient();

    const { data: profile } = await admin
      .from("profiles")
      .select("email, is_allowed")
      .eq(identifier.includes("@") ? "email" : "username", identifier)
      .maybeSingle();

    if (profile && profile.is_allowed) {
      const origin =
        process.env.NEXT_PUBLIC_APP_URL ||
        request.headers.get("origin") ||
        "http://localhost:3000";

      const supabase = await createServerSupabaseClient();
      await supabase.auth.resetPasswordForEmail(profile.email, {
        redirectTo: `${origin}/auth/callback?next=/reset-password`,
      });
    }

    // Always return generic success to prevent account enumeration
    return NextResponse.json({
      success: true,
      message:
        "If an active account matches that username or Gmail, a password reset link has been sent.",
    });
  } catch (err) {
    console.error("[POST /api/auth/forgot-password] Error:", err);
    return NextResponse.json(
      { error: "Unable to send reset email right now." },
      { status: 500 }
    );
  }
}
