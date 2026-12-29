import React from "react";
import { requirePageAuth } from "@/lib/supabase/auth-guard";
import { InventoryClient } from "@/components/inventory/InventoryClient";

export const dynamic = "force-dynamic";

export default async function InventoryPage() {
  await requirePageAuth();
  return <InventoryClient />;
}
