import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const transferSchema = z.object({
  mode: z.literal("transfer"),
  source_location_id: z.string().uuid(),
  destination_location_id: z.string().uuid(),
  variant_id: z.string().uuid(),
  quantity: z.coerce.number().int().min(1),
  notes: z.string().max(400).optional(),
});

const adjustmentSchema = z.object({
  mode: z.literal("adjustment"),
  variant_id: z.string().uuid(),
  location_id: z.string().uuid(),
  type: z.enum(["DAMAGE", "RETURN", "ADJUSTMENT"]),
  quantity_delta: z.coerce.number().int().refine((n) => n !== 0),
  reason: z.string().trim().min(3, "Mandatory reason note is required").max(400),
});

export async function POST(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const supabase = await createServerSupabaseClient();

    if (body?.mode === "transfer") {
      const parsed = transferSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid transfer." },
          { status: 400 }
        );
      }
      const { data, error } = await supabase.rpc("inv_transfer_stock", {
        p_user_id: context.userId,
        p_src_id: parsed.data.source_location_id,
        p_dst_id: parsed.data.destination_location_id,
        p_var_id: parsed.data.variant_id,
        p_qty: parsed.data.quantity,
        p_notes: parsed.data.notes || null,
      });
      if (error) return NextResponse.json({ error: error.message }, { status: 409 });
      return NextResponse.json({ transferNumber: data }, { status: 201 });
    }

    const parsed = adjustmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid adjustment." },
        { status: 400 }
      );
    }

    const { error } = await supabase.rpc("inv_adjust_stock", {
      p_user_id: context.userId,
      p_var_id: parsed.data.variant_id,
      p_loc_id: parsed.data.location_id,
      p_type: parsed.data.type,
      p_delta: parsed.data.quantity_delta,
      p_reason: parsed.data.reason,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 409 });
    return NextResponse.json({ success: true }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Operation failed." }, { status: 500 });
  }
}
