import React from "react";
import { requirePageAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { CreateInvoiceClient } from "@/components/invoices/CreateInvoiceClient";
import type { CreatedInvoice } from "@/types/database";

export const dynamic = "force-dynamic";

export default async function CreateInvoicePage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string }>;
}) {
  const { userId, profile } = await requirePageAuth();
  const { edit } = await searchParams;
  const supabase = await createServerSupabaseClient();

  const { data } = await supabase
    .from("created_invoices")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(100);

  const invoices = (data ?? []) as CreatedInvoice[];
  const initialEditInvoice = edit
    ? invoices.find((inv) => inv.id === edit) ?? null
    : null;

  const maxNum = invoices.reduce((max, inv) => {
    const m = String(inv.invoice_number || "").match(/(\d+)$/);
    const n = m ? parseInt(m[1], 10) : 0;
    return n > max ? n : max;
  }, 0);

  return (
    <CreateInvoiceClient
      initialBusiness={{
        business_name: profile.business_name || profile.full_name || "My Business",
        business_address: profile.business_address || "",
        business_phone: profile.business_phone || "",
        business_gstin: profile.business_gstin || null,
      }}
      initialInvoices={invoices}
      initialEditInvoice={initialEditInvoice}
      nextInvoiceNumber={`INV-${String(maxNum + 1).padStart(4, "0")}`}
    />
  );
}
