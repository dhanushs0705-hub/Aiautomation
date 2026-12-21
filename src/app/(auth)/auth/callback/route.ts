import { NextResponse, type NextRequest } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const oauthError = searchParams.get("error_description") || searchParams.get("error");
  const next = searchParams.get("next") || "/upload";

  if (oauthError) {
    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent(oauthError)}`
    );
  }

  if (!code) {
    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent("Google OAuth did not return an authorization code. Check your Supabase Redirect URLs and Google provider settings.")}`
    );
  }

  const supabase = await createServerSupabaseClient();
  const { data: sessionData, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !sessionData.user) {
    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent(error?.message || "oauth_failed")}`
    );
  }

  const user = sessionData.user;
  const email = (user.email ?? "").toLowerCase().trim();
  const provider = user.app_metadata?.provider;
  const identities = user.identities ?? [];
  const hasGoogleIdentity =
    provider === "google" ||
    identities.some((id) => id.provider === "google");

  // Enforce Gmail/Google OAuth for initial sign-up
  if (!hasGoogleIdentity) {
    await supabase.auth.signOut();
    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent("New accounts must verify with Google (Gmail OAuth) first.")}`
    );
  }

  const admin = createAdminSupabaseClient();
  const ownerEmail = (process.env.OWNER_EMAIL ?? "").toLowerCase().trim();
  const isOwnerEmail = Boolean(ownerEmail && email === ownerEmail);

  const { data: existingProfile } = await admin
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (!existingProfile) {
    await admin.from("profiles").insert({
      id: user.id,
      email,
      full_name:
        user.user_metadata?.full_name ??
        user.user_metadata?.name ??
        email.split("@")[0] ??
        "User",
      avatar_url: user.user_metadata?.avatar_url ?? null,
      role: isOwnerEmail ? "owner" : "user",
      is_allowed: true,
      onboarding_completed: false,
      last_active_at: new Date().toISOString(),
    });
  } else {
    const updates: Record<string, unknown> = {
      last_active_at: new Date().toISOString(),
    };
    if (isOwnerEmail && existingProfile.role !== "owner") {
      updates.role = "owner";
    }
    if (!existingProfile.avatar_url && user.user_metadata?.avatar_url) {
      updates.avatar_url = user.user_metadata.avatar_url;
    }
    await admin.from("profiles").update(updates).eq("id", user.id);

    if (existingProfile.is_allowed === false) {
      return NextResponse.redirect(`${origin}/account-suspended`);
    }

    if (existingProfile.onboarding_completed && existingProfile.username) {
      const safeNext = next.startsWith("/") ? next : "/upload";
      return NextResponse.redirect(`${origin}${safeNext}`);
    }
  }

  // First-time Google OAuth users MUST complete /onboarding
  return NextResponse.redirect(`${origin}/onboarding`);
}
