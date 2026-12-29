import React from "react";
import { requirePageAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { CreatedInvoicesClient } from "@/components/invoices/CreatedInvoicesClient";
import type { CreatedInvoice } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function CreatedInvoicesPage() {
  const { userId } = await requirePageAuth();
  const supabase = await createServerSupabaseClient();

  const { data } = await supabase
    .from("created_invoices")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(200);

  return <CreatedInvoicesClient initialInvoices={(data ?? []) as CreatedInvoice[]} />;
}
