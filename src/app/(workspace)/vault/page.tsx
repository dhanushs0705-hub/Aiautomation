import React from "react";

export const dynamic = "force-dynamic";
import { requirePageAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { VaultClient } from "@/components/invoices/VaultClient";
import type { Invoice } from "@/types/database";

export default async function VaultPage() {
  const { userId } = await requirePageAuth();
  const supabase = await createServerSupabaseClient();

  const { data } = await supabase
    .from("invoices")
    .select(
      "id, user_id, md5_hash, original_filename, original_mime_type, vendor_name, invoice_number, invoice_date, currency, subtotal, tax_amount, total_amount, category, line_items, executive_summary, confidence_score, pdf_storage_path, file_size_bytes, source, created_at, updated_at"
    )
    .eq("user_id", userId)
    .order("invoice_date", { ascending: false })
    .limit(200);

  return <VaultClient initialInvoices={(data ?? []) as Invoice[]} />;
}
