import React from "react";
import { requirePageAuth } from "@/lib/supabase/auth-guard";
import { PdfBuilderClient } from "@/components/invoices/PdfBuilderClient";

export default async function PdfBuilderPage() {
  await requirePageAuth();
  return <PdfBuilderClient />;
}
