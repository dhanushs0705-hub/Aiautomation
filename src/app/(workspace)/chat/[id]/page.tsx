import React from "react";
import { notFound } from "next/navigation";
import { requirePageAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ChatWorkspace } from "@/components/chat/ChatWorkspace";
import type { ChatMessage, Invoice } from "@/types/database";

export default async function ChatSessionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { userId } = await requirePageAuth();
  const { id } = await params;
  const supabase = await createServerSupabaseClient();

  const { data: session } = await supabase
    .from("chat_sessions")
    .select("*")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();

  if (!session) {
    notFound();
  }

  const { data: messages } = await supabase
    .from("chat_messages")
    .select("*")
    .eq("session_id", id)
    .eq("user_id", userId)
    .order("created_at", { ascending: true });

  const typedMessages = (messages ?? []) as ChatMessage[];
  const referencedIds = Array.from(
    new Set(typedMessages.flatMap((m) => m.invoice_ids ?? []))
  );

  let referencedInvoices: Partial<Invoice>[] = [];
  if (referencedIds.length > 0) {
    const { data: invRows } = await supabase
      .from("invoices")
      .select(
        "id, vendor_name, invoice_number, invoice_date, currency, total_amount, category"
      )
      .eq("user_id", userId)
      .in("id", referencedIds);
    referencedInvoices = (invRows ?? []) as Partial<Invoice>[];
  }

  return (
    <ChatWorkspace
      initialSessionId={id}
      initialMessages={typedMessages}
      initialInvoices={referencedInvoices}
    />
  );
}
