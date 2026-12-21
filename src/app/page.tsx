import { redirect } from "next/navigation";
import { getCurrentAuthContext } from "@/lib/supabase/auth-guard";

export default async function RootPage() {
  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    redirect("/login");
  }

  const { reason } = await getCurrentAuthContext();
  if (reason === "unauthenticated") redirect("/login");
  if (reason === "suspended") redirect("/account-suspended");
  if (reason === "needs_onboarding") redirect("/onboarding");
  redirect("/upload");
}
