import React from "react";
import { notFound } from "next/navigation";
import { requirePageAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { InvoiceSplitReview } from "@/components/invoices/InvoiceSplitReview";
import type { Invoice } from "@/types/database";

export default async function VaultDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { userId, profile } = await requirePageAuth();
  const { id } = await params;
  const supabase = await createServerSupabaseClient();

  let query = supabase.from("invoices").select("*").eq("id", id);
  if (profile.role !== "owner") {
    query = query.eq("user_id", userId);
  }

  const { data: invoice } = await query.maybeSingle<Invoice>();
  if (!invoice) {
    notFound();
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-6 py-8">
      <InvoiceSplitReview invoice={invoice} showBackToVault />
    </div>
  );
}
