import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function GET() {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const supabase = await createServerSupabaseClient();

  const [locRes, catRes, supRes, varRes, lvlRes, movRes, poRes, soRes, trRes] =
    await Promise.all([
      supabase.from("inv_locations").select("*").eq("user_id", context.userId).order("code"),
      supabase.from("inv_categories").select("*").eq("user_id", context.userId).order("name"),
      supabase.from("inv_suppliers").select("*").eq("user_id", context.userId).order("name"),
      supabase
        .from("inv_variants")
        .select("*, product:inv_products!inv_variants_product_id_fkey(id, name, brand, category_id)")
        .eq("user_id", context.userId)
        .order("sku"),
      supabase.from("inv_levels").select("*").eq("user_id", context.userId),
      supabase
        .from("inv_movements")
        .select("*, variant:inv_variants!inv_movements_variant_id_fkey(sku, name), location:inv_locations!inv_movements_location_id_fkey(name, code)")
        .eq("user_id", context.userId)
        .order("created_at", { ascending: false })
        .limit(200),
      supabase
        .from("inv_purchase_orders")
        .select("*, supplier:inv_suppliers!inv_purchase_orders_supplier_id_fkey(name), location:inv_locations!inv_purchase_orders_location_id_fkey(name, code), items:inv_purchase_order_items(*, variant:inv_variants(sku, name))")
        .eq("user_id", context.userId)
        .order("created_at", { ascending: false }),
      supabase
        .from("inv_sales_orders")
        .select("*, location:inv_locations!inv_sales_orders_location_id_fkey(name, code), items:inv_sales_order_items(*, variant:inv_variants(sku, name))")
        .eq("user_id", context.userId)
        .order("created_at", { ascending: false }),
      supabase
        .from("inv_transfers")
        .select("*, source:inv_locations!inv_transfers_source_location_id_fkey(name, code), destination:inv_locations!inv_transfers_destination_location_id_fkey(name, code), items:inv_transfer_items(*, variant:inv_variants(sku, name))")
        .eq("user_id", context.userId)
        .order("created_at", { ascending: false }),
    ]);

  if (locRes.error?.message?.includes("inv_locations")) {
    return NextResponse.json(
      { needsMigration: true, error: "Run migration 0005_inventory_system.sql in Supabase SQL Editor." },
      { status: 200 }
    );
  }

  if ([locRes,catRes,supRes,varRes,lvlRes,movRes,poRes,soRes,trRes].some(result => result.error)) return NextResponse.json({error:"Inventory is temporarily unavailable. Please try again."},{status:503});

  const locations = locRes.data ?? [];
  const variants = varRes.data ?? [];
  const levels = lvlRes.data ?? [];
  const purchaseOrders = poRes.data ?? [];
  const salesOrders = soRes.data ?? [];

  const locMap = new Map(locations.map((l) => [l.id, l]));
  const levelByVar = new Map<string, typeof levels>();
  for (const l of levels) {
    const arr = levelByVar.get(l.variant_id) ?? [];
    arr.push(l);
    levelByVar.set(l.variant_id, arr);
  }

  let totalCostValuation = 0;
  let totalRetailValuation = 0;
  const lowStockAlerts: Array<Record<string, unknown>> = [];

  const enrichedVariants = variants.map((v) => {
    const vLevels = (levelByVar.get(v.id) ?? []).map((l) => {
      const phys = Number(l.physical_qty || 0);
      const res = Number(l.reserved_qty || 0);
      const avail = phys - res;
      totalCostValuation += phys * Number(v.cost_price || 0);
      totalRetailValuation += phys * Number(v.selling_price || 0);

      const loc = locMap.get(l.location_id);
      if (avail <= Number(v.reorder_point || 0)) {
        lowStockAlerts.push({
          variant_id: v.id,
          sku: v.sku,
          product_name: v.product?.name ?? v.name,
          variant_name: v.name,
          location_id: l.location_id,
          location_name: loc?.name ?? "",
          available_qty: avail,
          reorder_point: v.reorder_point,
          reorder_qty: v.reorder_qty,
          cost_price: Number(v.cost_price || 0),
        });
      }

      return {
        ...l,
        location_name: loc?.name ?? "",
        location_code: loc?.code ?? "",
        available_qty: avail,
      };
    });

    return { ...v, levels: vLevels };
  });

  const todayStr = new Date().toISOString().slice(0, 10);
  const todaySales = salesOrders
    .filter(
      (s) =>
        (s.status === "CONFIRMED" || s.status === "SHIPPED") &&
        String(s.created_at).startsWith(todayStr)
    )
    .reduce((sum, s) => sum + Number(s.total_amount || 0), 0);

  const pendingPoCount = purchaseOrders.filter((p) =>
    ["DRAFT", "ORDERED", "PARTIALLY_RECEIVED"].includes(p.status)
  ).length;

  return NextResponse.json({
    needsMigration: false,
    kpis: {
      totalCostValuation: Number(totalCostValuation.toFixed(2)),
      totalRetailValuation: Number(totalRetailValuation.toFixed(2)),
      lowStockCount: lowStockAlerts.length,
      pendingPoCount,
      todaySalesTotal: Number(todaySales.toFixed(2)),
    },
    locations,
    categories: catRes.data ?? [],
    suppliers: supRes.data ?? [],
    variants: enrichedVariants,
    lowStockAlerts,
    movements: movRes.data ?? [],
    purchaseOrders,
    salesOrders,
    transfers: trRes.data ?? [],
  });
}
