import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { checkAuthThrottle } from "@/lib/supabase/auth-throttle";
import { usernameLoginSchema } from "@/lib/validation";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = usernameLoginSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid credentials." },
        { status: 400 }
      );
    }

    const identifier = parsed.data.username.trim().toLowerCase();
    const password = parsed.data.password;
    const throttle = await checkAuthThrottle("login", identifier);
    if (throttle === "limited") return NextResponse.json({error:"Too many attempts. Try again in 15 minutes."},{status:429,headers:{"Retry-After":"900"}});
    if (throttle === "unavailable") return NextResponse.json({error:"Sign-in temporarily unavailable."},{status:503});

    const admin = createAdminSupabaseClient();

    // Secure server-side resolution: username -> email (never expose lookup errors directly)
    const { data: profile } = await admin
      .from("profiles")
      .select("id, email, is_allowed, onboarding_completed, username")
      .eq(identifier.includes("@") ? "email" : "username", identifier)
      .maybeSingle();

    if (!profile) {
      return NextResponse.json(
        { error: "Invalid username or password." },
        { status: 401 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: profile.email,
      password,
    });

    if (signInError) {
      return NextResponse.json(
        { error: "Invalid username or password." },
        { status: 401 }
      );
    }

    if (!profile.is_allowed) {
      await supabase.auth.signOut();
      return NextResponse.json(
        {
          error: "Your account has been suspended by the workspace administrator.",
          code: "ACCOUNT_SUSPENDED",
        },
        { status: 403 }
      );
    }

    // Touch last_active_at
    await admin
      .from("profiles")
      .update({ last_active_at: new Date().toISOString() })
      .eq("id", profile.id);

    return NextResponse.json({
      success: true,
      redirectTo: profile.onboarding_completed ? "/upload" : "/onboarding",
    });
  } catch (err) {
    console.error("[username-login] Error:", err);
    return NextResponse.json(
      { error: "Unable to sign in right now. Please try again." },
      { status: 500 }
    );
  }
}
