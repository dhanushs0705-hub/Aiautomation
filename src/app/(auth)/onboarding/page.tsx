import React from "react";
import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { OnboardingForm } from "@/components/auth/OnboardingForm";

export default async function OnboardingPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("onboarding_completed, username, is_allowed, full_name")
    .eq("id", user.id)
    .maybeSingle();

  if (profile && profile.is_allowed === false) {
    redirect("/account-suspended");
  }
  if (profile?.onboarding_completed && profile?.username) {
    redirect("/upload");
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#FAF9F5] px-4 py-12">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_top,_rgba(217,119,87,0.08),_transparent_52%)]" />
      <OnboardingForm
        email={user.email || user.phone || ""}
        defaultFullName={
          profile?.full_name ??
          user.user_metadata?.full_name ??
          user.user_metadata?.name ??
          ""
        }
      />
    </main>
  );
}
