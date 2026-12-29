import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const poSchema = z.object({
  supplier_id: z.string().uuid(),
  location_id: z.string().uuid(),
  status: z.enum(["DRAFT", "ORDERED"]).default("ORDERED"),
  notes: z.string().max(400).optional(),
  items: z
    .array(
      z.object({
        variant_id: z.string().uuid(),
        ordered_qty: z.coerce.number().int().min(1),
        unit_cost: z.coerce.number().min(0),
      })
    )
    .min(1),
});

export async function POST(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const parsed = poSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid PO data." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const poNumber = `PO-${new Date().getFullYear()}-${Date.now().toString().slice(-6)}`;

    const { data: po, error: poErr } = await supabase
      .from("inv_purchase_orders")
      .insert({
        user_id: context.userId,
        po_number: poNumber,
        supplier_id: parsed.data.supplier_id,
        location_id: parsed.data.location_id,
        status: parsed.data.status,
        notes: parsed.data.notes || null,
      })
      .select("*")
      .single();

    if (poErr || !po) {
      return NextResponse.json({ error: poErr?.message || "Failed to create PO." }, { status: 400 });
    }

    const { error: itemErr } = await supabase.from("inv_purchase_order_items").insert(
      parsed.data.items.map((it) => ({
        po_id: po.id,
        variant_id: it.variant_id,
        ordered_qty: it.ordered_qty,
        received_qty: 0,
        unit_cost: it.unit_cost,
      }))
    );

    if (itemErr) {
      return NextResponse.json({ error: itemErr.message }, { status: 400 });
    }

    return NextResponse.json({ po }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Failed to create PO." }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const poId = String(body?.po_id || "");
    const items = Array.isArray(body?.items) ? body.items : [];
    if (!poId || items.length === 0) {
      return NextResponse.json({ error: "po_id and items are required." }, { status: 400 });
    }

    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.rpc("inv_receive_po", {
      p_user_id: context.userId,
      p_po_id: poId,
      p_items: items,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Failed to receive goods." }, { status: 500 });
  }
}
