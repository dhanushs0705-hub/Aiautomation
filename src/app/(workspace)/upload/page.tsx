import React from "react";

export const dynamic = "force-dynamic";
import { requirePageAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { UploadWorkspaceClient } from "@/components/invoices/UploadWorkspaceClient";
import type { Invoice } from "@/types/database";

export default async function UploadPage() {
  const { userId } = await requirePageAuth();
  const supabase = await createServerSupabaseClient();

  const { data } = await supabase
    .from("invoices")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(8);

  return <UploadWorkspaceClient recentInvoices={(data ?? []) as Invoice[]} />;
}
