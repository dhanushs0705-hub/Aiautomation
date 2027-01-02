import { cache } from "react";
import { NextResponse } from "next/server";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { hasVerifiedGoogleIdentity } from "@/lib/auth-policy";
import type { Profile } from "@/types/database";

export interface AuthContext {
  userId: string;
  email: string;
  profile: Profile;
}

/**
 * Fetches the authenticated user and profile, enforcing `is_allowed` and
 * updating `last_active_at` (throttled silently).
 */
export const getCurrentAuthContext = cache(async (): Promise<{
  context: AuthContext | null;
  reason?: "unauthenticated" | "suspended" | "needs_onboarding";
}> => {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { context: null, reason: "unauthenticated" };
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle<Profile>();

  if (profileError) return { context: null, reason: "unauthenticated" };

  // If profile somehow doesn't exist yet, create it cleanly from Google or Phone metadata
  let resolvedProfile = profile;
  if (!resolvedProfile) {
    const admin = createAdminSupabaseClient();
    const rawEmail = (user.email ?? "").toLowerCase().trim();
    const email = rawEmail || `phone-${user.id}@phone.folio.local`;
    const ownerEmail = (process.env.OWNER_EMAIL ?? "").toLowerCase().trim();
    const isOwner = Boolean(ownerEmail && rawEmail === ownerEmail && hasVerifiedGoogleIdentity(user));

    const { data: created } = await admin
      .from("profiles")
      .insert(
        {
          id: user.id,
          email,
          full_name:
            user.user_metadata?.full_name ??
            user.user_metadata?.name ??
            (rawEmail ? rawEmail.split("@")[0] : user.phone) ??
            "User",
          whatsapp_number: user.phone ?? null,
          avatar_url: user.user_metadata?.avatar_url ?? null,
          role: isOwner ? "owner" : "user",
          is_allowed: true,
          onboarding_completed: false,
        }
      )
      .select("*")
      .single<Profile>();

    resolvedProfile = created ?? null;
  }

  if (!resolvedProfile) {
    return { context: null, reason: "unauthenticated" };
  }

  if (!resolvedProfile.is_allowed) {
    return {
      context: { userId: user.id, email: resolvedProfile.email, profile: resolvedProfile },
      reason: "suspended",
    };
  }

  if (!resolvedProfile.onboarding_completed || !resolvedProfile.username) {
    return {
      context: { userId: user.id, email: resolvedProfile.email, profile: resolvedProfile },
      reason: "needs_onboarding",
    };
  }

  // Opportunistic activity ping (at most every 2 minutes)
  const lastActiveMs = new Date(resolvedProfile.last_active_at).getTime();
  if (Number.isNaN(lastActiveMs) || Date.now() - lastActiveMs > 120_000) {
    supabase
      .from("profiles")
      .update({ last_active_at: new Date().toISOString() })
      .eq("id", user.id)
      .then(() => undefined);
  }

  return {
    context: {
      userId: user.id,
      email: resolvedProfile.email,
      profile: resolvedProfile,
    },
  };
});

/**
 * For protected Server Component pages.
 */
export async function requirePageAuth(options?: {
  ownerOnly?: boolean;
}): Promise<AuthContext> {
  const { context, reason } = await getCurrentAuthContext();

  if (reason === "unauthenticated" || !context) {
    redirect("/login");
  }
  if (reason === "suspended") {
    redirect("/account-suspended");
  }
  if (reason === "needs_onboarding") {
    redirect("/onboarding");
  }
  if (options?.ownerOnly && context.profile.role !== "owner") {
    redirect("/vault");
  }

  return context;
}

/**
 * For protected Next.js API routes. Returns either { context } or { response }.
 */
export async function requireApiAuth(options?: {
  ownerOnly?: boolean;
  allowPreOnboarding?: boolean;
}): Promise<
  | { context: AuthContext; response: null }
  | { context: null; response: NextResponse }
> {
  const { context, reason } = await getCurrentAuthContext();

  if (reason === "unauthenticated" || !context) {
    return {
      context: null,
      response: NextResponse.json(
        { error: "Authentication required. Please sign in." },
        { status: 401 }
      ),
    };
  }

  if (reason === "suspended") {
    return {
      context: null,
      response: NextResponse.json(
        {
          error:
            "Your account has been suspended by the workspace administrator.",
          code: "ACCOUNT_SUSPENDED",
        },
        { status: 403 }
      ),
    };
  }

  if (reason === "needs_onboarding" && !options?.allowPreOnboarding) {
    return {
      context: null,
      response: NextResponse.json(
        {
          error: "Please complete username and password setup first.",
          code: "ONBOARDING_REQUIRED",
        },
        { status: 403 }
      ),
    };
  }

  if (options?.ownerOnly && context.profile.role !== "owner") {
    return {
      context: null,
      response: NextResponse.json(
        { error: "Owner privileges required to access this resource." },
        { status: 403 }
      ),
    };
  }

  return { context, response: null };
}
