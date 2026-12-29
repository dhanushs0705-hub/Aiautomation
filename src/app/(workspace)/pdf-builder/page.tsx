import React from "react";
import { requirePageAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { PdfBuilderClient } from "@/components/invoices/PdfBuilderClient";

export const dynamic = "force-dynamic";

export default async function PdfBuilderPage() {
  const { userId } = await requirePageAuth();
  const supabase = await createServerSupabaseClient();

  const { data } = await supabase
    .from("invoices")
    .select("id, vendor_name, invoice_number, invoice_date, total_amount, currency")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(30);

  return <PdfBuilderClient vaultInvoices={data ?? []} />;
}
