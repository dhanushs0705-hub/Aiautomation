import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function POST() {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const supabase = await createServerSupabaseClient();
  const userId = context.userId;

  const { count } = await supabase
    .from("inv_locations")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId);

  if ((count ?? 0) > 0) {
    return NextResponse.json(
      { error: "Inventory already has locations/products." },
      { status: 400 }
    );
  }

  const { data: locs, error: locErr } = await supabase
    .from("inv_locations")
    .insert([
      {
        user_id: userId,
        code: "WH-BLR-01",
        name: "Central Warehouse",
        type: "WAREHOUSE",
        address: "Peenya Industrial Area, Bengaluru",
      },
      {
        user_id: userId,
        code: "ST-IND-01",
        name: "Flagship Retail Store",
        type: "RETAIL_STORE",
        address: "100 Feet Road, Indiranagar",
      },
    ])
    .select("*");

  if (locErr || !locs || locs.length < 2) {
    return NextResponse.json(
      { error: locErr?.message || "Failed to seed locations." },
      { status: 500 }
    );
  }

  const [wh, store] = locs;

  const { data: cats } = await supabase
    .from("inv_categories")
    .insert([
      { user_id: userId, name: "Apparel" },
      { user_id: userId, name: "Footwear" },
      { user_id: userId, name: "Electronics" },
      { user_id: userId, name: "Accessories" },
    ])
    .select("*");

  const catMap = new Map((cats ?? []).map((c) => [c.name, c.id]));

  const { data: sups } = await supabase
    .from("inv_suppliers")
    .insert([
      { user_id: userId, name: "Kaveri Looms & Apparel", email: "orders@kaverilooms.in", payment_terms: "Net 30", lead_time_days: 5 },
      { user_id: userId, name: "StrideCraft Footwear", email: "supply@stridecraft.in", payment_terms: "Net 15", lead_time_days: 7 },
      { user_id: userId, name: "VoltEdge Distributors", email: "b2b@voltedge.in", payment_terms: "Net 7", lead_time_days: 3 },
    ])
    .select("*");

  const seedItems = [
    { prod: "Supima Cotton Tee", brand: "Apex", cat: "Apparel", sku: "APX-TEE-NVY-M", vname: "Navy / M", cost: 420, price: 899, tax: 12, rp: 15, rq: 40, wh: 65, st: 18 },
    { prod: "Supima Cotton Tee", brand: "Apex", cat: "Apparel", sku: "APX-TEE-NVY-L", vname: "Navy / L", cost: 420, price: 899, tax: 12, rp: 15, rq: 40, wh: 8, st: 4 },
    { prod: "Slim Tapered Chino", brand: "Apex", cat: "Apparel", sku: "APX-CHN-KAK-32", vname: "Khaki / 32", cost: 980, price: 2199, tax: 12, rp: 10, rq: 25, wh: 35, st: 12 },
    { prod: "AeroStride Sneaker", brand: "StrideCraft", cat: "Footwear", sku: "STR-RUN-BLK-9", vname: "Obsidian / UK 9", cost: 1950, price: 4299, tax: 18, rp: 8, rq: 20, wh: 28, st: 9 },
    { prod: "AeroStride Sneaker", brand: "StrideCraft", cat: "Footwear", sku: "STR-RUN-GRY-10", vname: "Slate / UK 10", cost: 1950, price: 4299, tax: 18, rp: 8, rq: 20, wh: 5, st: 2 },
    { prod: "VoltANC Earbuds", brand: "VoltEdge", cat: "Electronics", sku: "VLT-ANC-BLK-01", vname: "Matte Black", cost: 1800, price: 3499, tax: 18, rp: 12, rq: 30, wh: 50, st: 16 },
    { prod: "VoltCharge 65W GaN", brand: "VoltEdge", cat: "Electronics", sku: "VLT-GAN-WHT-65", vname: "White / 65W", cost: 950, price: 1999, tax: 18, rp: 15, rq: 35, wh: 9, st: 5 },
    { prod: "Leather Wallet", brand: "Apex", cat: "Accessories", sku: "APX-WLT-BRN-01", vname: "Chestnut", cost: 620, price: 1499, tax: 18, rp: 10, rq: 25, wh: 32, st: 11 },
  ];

  for (const s of seedItems) {
    const { data: prod } = await supabase
      .from("inv_products")
      .insert({
        user_id: userId,
        category_id: catMap.get(s.cat) ?? null,
        name: s.prod,
        brand: s.brand,
      })
      .select("id")
      .single();
    if (!prod) continue;

    const { data: variant } = await supabase
      .from("inv_variants")
      .insert({
        user_id: userId,
        product_id: prod.id,
        sku: s.sku,
        name: s.vname,
        cost_price: s.cost,
        selling_price: s.price,
        tax_rate: s.tax,
        reorder_point: s.rp,
        reorder_qty: s.rq,
      })
      .select("id")
      .single();
    if (!variant) continue;

    await supabase.from("inv_levels").insert([
      { user_id: userId, variant_id: variant.id, location_id: wh.id, physical_qty: s.wh, reserved_qty: 0 },
      { user_id: userId, variant_id: variant.id, location_id: store.id, physical_qty: s.st, reserved_qty: 0 },
    ]);

    await supabase.from("inv_movements").insert([
      {
        user_id: userId,
        variant_id: variant.id,
        location_id: wh.id,
        type: "PURCHASE_RECEIPT",
        quantity_delta: s.wh,
        reference_type: "PO",
        reference_id: "OPENING-STOCK",
        reason: "Opening warehouse stock",
      },
      {
        user_id: userId,
        variant_id: variant.id,
        location_id: store.id,
        type: "TRANSFER_IN",
        quantity_delta: s.st,
        reference_type: "TRANSFER",
        reference_id: "INIT-STORE",
        reason: "Initial store stock",
      },
    ]);
  }

  if (sups && sups[0]) {
    await supabase.from("inv_purchase_orders").insert({
      user_id: userId,
      po_number: "PO-2026-0001",
      supplier_id: sups[0].id,
      location_id: wh.id,
      status: "RECEIVED",
      notes: "Opening stock receipt",
    });
  }

  return NextResponse.json({ success: true });
}
