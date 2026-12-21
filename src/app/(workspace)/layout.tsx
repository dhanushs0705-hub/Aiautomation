import React from "react";
import { requirePageAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/layout/AppShell";
import type { ChatSession } from "@/types/database";

export default async function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { profile, userId } = await requirePageAuth();
  const supabase = await createServerSupabaseClient();

  const { data: recentChats } = await supabase
    .from("chat_sessions")
    .select("*")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(20);

  return (
    <AppShell
      profile={profile}
      recentChats={(recentChats ?? []) as ChatSession[]}
    >
      {children}
    </AppShell>
  );
}
