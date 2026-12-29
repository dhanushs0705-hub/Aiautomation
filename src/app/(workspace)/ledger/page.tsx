import React from "react";
import { requirePageAuth } from "@/lib/supabase/auth-guard";
import { LedgerClient } from "@/components/ledger/LedgerClient";

export const dynamic = "force-dynamic";

export default async function LedgerPage() {
  const { profile } = await requirePageAuth();

  return (
    <LedgerClient
      initialBusinessName={profile.business_name ?? profile.full_name ?? ""}
      initialUpiId={profile.business_upi_id ?? ""}
    />
  );
}
