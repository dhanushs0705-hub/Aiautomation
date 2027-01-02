import { NextResponse, type NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

import { configuredAppOrigin, hasVerifiedGoogleIdentity, safeNextPath } from "@/lib/auth-policy";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const origin = configuredAppOrigin(process.env.NEXT_PUBLIC_APP_URL, process.env.NODE_ENV === "development" ? request.nextUrl.origin : undefined);
  if (!origin) return NextResponse.json({ error: "Application origin is not configured." }, { status: 503 });
  const code = searchParams.get("code");
  const oauthError =
    searchParams.get("error_description") || searchParams.get("error");
  const next = safeNextPath(searchParams.get("next"));

  if (oauthError) {
    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent("Google sign-in was not completed. Please try again.")}`
    );
  }

  if (!code) {
    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent(
        "Google OAuth did not return an authorization code. Check your Supabase Redirect URLs and Google provider settings."
      )}`
    );
  }

  // Buffer cookies set by Supabase SSR so we can attach them directly to NextResponse.redirect
  const pendingCookies: Array<{
    name: string;
    value: string;
    options?: CookieOptions;
  }> = [];

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(
          cookiesToSet: Array<{
            name: string;
            value: string;
            options?: CookieOptions;
          }>
        ) {
          cookiesToSet.forEach((c) => pendingCookies.push(c));
        },
      },
    }
  );

  const redirectWithCookies = (targetUrl: string) => {
    const res = NextResponse.redirect(targetUrl);
    for (const { name, value, options } of pendingCookies) {
      res.cookies.set(name, value, options);
    }
    return res;
  };

  const { data: sessionData, error } =
    await supabase.auth.exchangeCodeForSession(code);

  if (error || !sessionData.user) {
    return NextResponse.redirect(
      `${origin}/login?error=${encodeURIComponent(
        "Unable to complete sign-in. Please try again."
      )}`
    );
  }

  const user = sessionData.user;
  const email = (user.email ?? "").toLowerCase().trim();
  const hasGoogleIdentity = hasVerifiedGoogleIdentity(user);

  // Enforce Gmail/Google OAuth for initial sign-up
  if (!hasGoogleIdentity) {
    await supabase.auth.signOut();
    return redirectWithCookies(
      `${origin}/login?error=${encodeURIComponent(
        "New accounts must verify with Google (Gmail OAuth) first."
      )}`
    );
  }

  const admin = createAdminSupabaseClient();
  const ownerEmail = (process.env.OWNER_EMAIL ?? "").toLowerCase().trim();
  const isOwnerEmail = Boolean(ownerEmail && email === ownerEmail);

  const { data: existingProfile, error: profileLookupError } = await admin
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (profileLookupError) return redirectWithCookies(`${origin}/login?error=Profile%20unavailable`);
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
      return redirectWithCookies(`${origin}/account-suspended`);
    }

    if (existingProfile.onboarding_completed && existingProfile.username) {
      return redirectWithCookies(`${origin}${next}`);
    }
  }

  // First-time Google OAuth users MUST complete /onboarding (username + password setup)
  return redirectWithCookies(`${origin}/onboarding`);
}
