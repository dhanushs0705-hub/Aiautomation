import React from "react";
import { requirePageAuth } from "@/lib/supabase/auth-guard";
import { ChatWorkspace } from "@/components/chat/ChatWorkspace";

export default async function NewChatPage() {
  await requirePageAuth();
  return (
    <ChatWorkspace
      initialSessionId={null}
      initialMessages={[]}
      initialInvoices={[]}
    />
  );
}
