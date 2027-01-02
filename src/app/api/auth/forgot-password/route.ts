import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { checkAuthThrottle } from "@/lib/supabase/auth-throttle";
import { configuredAppOrigin } from "@/lib/auth-policy";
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
    const origin = configuredAppOrigin(process.env.NEXT_PUBLIC_APP_URL, process.env.NODE_ENV === "development" ? request.nextUrl.origin : undefined);
    if (!origin) return NextResponse.json({ error: "Password reset temporarily unavailable." }, { status: 503 });
    const throttle = await checkAuthThrottle("reset", identifier);
    if (throttle === "limited") return NextResponse.json({error:"Too many requests. Try again in 15 minutes."},{status:429,headers:{"Retry-After":"900"}});
    if (throttle === "unavailable") return NextResponse.json({error:"Password reset temporarily unavailable."},{status:503});
    const admin = createAdminSupabaseClient();

    const { data: profile } = await admin
      .from("profiles")
      .select("email, is_allowed")
      .eq(identifier.includes("@") ? "email" : "username", identifier)
      .maybeSingle();

    if (profile && profile.is_allowed) {

      const supabase = await createServerSupabaseClient();
      await supabase.auth.resetPasswordForEmail(profile.email, {
        redirectTo: `${origin}/auth/callback?next=/reset-password`,
      });
    }

    // Always return generic success to prevent account enumeration
    return NextResponse.json({
      success: true,
      message:
        "If an active account matches, a recovery code has been sent to its registered email.",
    });
  } catch (err) {
    console.error("[POST /api/auth/forgot-password] Error:", err);
    return NextResponse.json(
      { error: "Unable to send reset email right now." },
      { status: 500 }
    );
  }
}
