import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const productSchema = z.object({
  name: z.string().trim().min(1).max(160),
  brand: z.string().trim().max(100).optional(),
  category_id: z.string().uuid().nullable().optional(),
  sku: z.string().trim().min(2).max(64),
  barcode: z.string().trim().max(64).nullable().optional(),
  variant_name: z.string().trim().min(1).max(100),
  cost_price: z.coerce.number().min(0),
  selling_price: z.coerce.number().min(0),
  tax_rate: z.coerce.number().min(0).max(100).default(18),
  reorder_point: z.coerce.number().int().min(0).default(10),
  reorder_qty: z.coerce.number().int().min(1).default(25),
});

export async function POST(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const parsed = productSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid product payload." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const { data: prod, error: pErr } = await supabase
      .from("inv_products")
      .insert({
        user_id: context.userId,
        category_id: parsed.data.category_id || null,
        name: parsed.data.name,
        brand: parsed.data.brand || null,
      })
      .select("id")
      .single();

    if (pErr || !prod) {
      return NextResponse.json({ error: pErr?.message || "Failed to create product." }, { status: 400 });
    }

    const { data: variant, error: vErr } = await supabase
      .from("inv_variants")
      .insert({
        user_id: context.userId,
        product_id: prod.id,
        sku: parsed.data.sku.toUpperCase(),
        barcode: parsed.data.barcode || null,
        name: parsed.data.variant_name,
        cost_price: parsed.data.cost_price,
        selling_price: parsed.data.selling_price,
        tax_rate: parsed.data.tax_rate,
        reorder_point: parsed.data.reorder_point,
        reorder_qty: parsed.data.reorder_qty,
      })
      .select("*")
      .single();

    if (vErr || !variant) {
      return NextResponse.json({ error: vErr?.message || "SKU already exists." }, { status: 400 });
    }

    const { data: locs } = await supabase
      .from("inv_locations")
      .select("id")
      .eq("user_id", context.userId);

    if (locs && locs.length > 0) {
      await supabase.from("inv_levels").insert(
        locs.map((l) => ({
          user_id: context.userId,
          variant_id: variant.id,
          location_id: l.id,
          physical_qty: 0,
          reserved_qty: 0,
        }))
      );
    }

    return NextResponse.json({ variant }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Failed to create product." }, { status: 500 });
  }
}
