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
    .select("*")
    .eq("user_id", userId)
    .order("invoice_date", { ascending: false })
    .limit(200);

  return <VaultClient initialInvoices={(data ?? []) as Invoice[]} />;
}
