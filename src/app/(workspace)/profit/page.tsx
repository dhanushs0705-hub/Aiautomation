import React from "react";
import { requirePageAuth } from "@/lib/supabase/auth-guard";
import { ProfitClient } from "@/components/profit/ProfitClient";

export const dynamic = "force-dynamic";

export default async function ProfitPage() {
  await requirePageAuth();
  return <ProfitClient />;
}
