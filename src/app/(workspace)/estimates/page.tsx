import React from "react";
import { requirePageAuth } from "@/lib/supabase/auth-guard";
import { EstimatesClient } from "@/components/estimates/EstimatesClient";

export const dynamic = "force-dynamic";

export default async function EstimatesPage() {
  const { profile } = await requirePageAuth();

  return (
    <EstimatesClient
      initialBusiness={{
        business_name: profile.business_name || profile.full_name || "My Business",
        business_address: profile.business_address || "",
        business_phone: profile.business_phone || "",
        business_gstin: profile.business_gstin || null,
      }}
    />
  );
}
