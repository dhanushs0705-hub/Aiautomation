import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { onboardingSchema } from "@/lib/validation";
import { hasVerifiedGoogleIdentity } from "@/lib/auth-policy";
import { normalizePhoneNumber } from "@/lib/utils";

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Please sign in with Google first." },
        { status: 401 }
      );
    }

    const body = await request.json();
    const parsed = onboardingSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid onboarding data." },
        { status: 400 }
      );
    }

    const { username, password, fullName, whatsappNumber } = parsed.data;
    const normalizedPhone = normalizePhoneNumber(whatsappNumber || null);
    const admin = createAdminSupabaseClient();

    // Check current profile & suspension status
    const { data: currentProfile, error: profileLookupError } = await admin
      .from("profiles")
      .select("id, is_allowed, onboarding_completed, username")
      .eq("id", user.id)
      .maybeSingle();

    if (profileLookupError) return NextResponse.json({ error: "Profile unavailable." }, { status: 503 });
    if (currentProfile?.onboarding_completed && currentProfile.username) {
      return NextResponse.json({ error: "Onboarding is already complete." }, { status: 409 });
    }
    if (!hasVerifiedGoogleIdentity(user)) {
      return NextResponse.json({ error: "First sign in with a verified Google account." }, { status: 403 });
    }
    if (currentProfile && currentProfile.is_allowed === false) {
      return NextResponse.json(
        { error: "Your account has been suspended." },
        { status: 403 }
      );
    }

    // Ensure username uniqueness
    const { data: usernameTaken } = await admin
      .from("profiles")
      .select("id")
      .eq("username", username)
      .neq("id", user.id)
      .maybeSingle();

    if (usernameTaken) {
      return NextResponse.json(
        { error: "That username is already taken. Please choose another." },
        { status: 409 }
      );
    }

    // Ensure WhatsApp phone uniqueness if provided
    if (normalizedPhone) {
      const { data: phoneTaken } = await admin
        .from("profiles")
        .select("id")
        .eq("whatsapp_number", normalizedPhone)
        .neq("id", user.id)
        .maybeSingle();

      if (phoneTaken) {
        return NextResponse.json(
          { error: "That WhatsApp number is already linked to another account." },
          { status: 409 }
        );
      }
    }

    const rawEmail = (user.email ?? "").toLowerCase().trim();
    const userEmail = rawEmail || `phone-${user.id}@phone.folio.local`;

    // Link email/password credential to the SAME unified Supabase Auth user.id
    const { error: pwError } = await supabase.auth.updateUser({ password });

    if (pwError) {
      return NextResponse.json(
        { error: "Unable to set password. Please sign in again." },
        { status: 500 }
      );
    }

    const ownerEmail = (process.env.OWNER_EMAIL ?? "").toLowerCase().trim();
    const promoteOwner = Boolean(ownerEmail && rawEmail === ownerEmail && hasVerifiedGoogleIdentity(user));

    const profilePayload: Record<string, unknown> = {
      id: user.id,
      email: userEmail,
      username,
      full_name:
        fullName ||
        user.user_metadata?.full_name ||
        user.user_metadata?.name ||
        username,
      whatsapp_number: normalizedPhone || user.phone || null,
      onboarding_completed: true,
      last_active_at: new Date().toISOString(),
    };

    if (promoteOwner) {
      profilePayload.role = "owner";
    }

    const { error: profileError } = await admin
      .from("profiles")
      .upsert(profilePayload, { onConflict: "id" });

    if (profileError) {
      return NextResponse.json(
        { error: `Failed to save profile: ${profileError.message}` },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, redirectTo: "/upload" });
  } catch (err) {
    console.error("[onboarding] Error:", err);
    return NextResponse.json(
      { error: "Unable to complete onboarding right now." },
      { status: 500 }
    );
  }
}
