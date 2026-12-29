import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const soSchema = z.object({
  location_id: z.string().uuid(),
  customer_name: z.string().trim().min(1).max(160),
  notes: z.string().max(400).optional(),
  items: z
    .array(
      z.object({
        variant_id: z.string().uuid(),
        quantity: z.coerce.number().int().min(1),
      })
    )
    .min(1),
});

export async function POST(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const parsed = soSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid sales order." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.rpc("inv_create_sales_order", {
      p_user_id: context.userId,
      p_location_id: parsed.data.location_id,
      p_customer_name: parsed.data.customer_name,
      p_notes: parsed.data.notes || null,
      p_items: parsed.data.items,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }

    return NextResponse.json({ soId: data }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Failed to create sales order." }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const soId = String(body?.so_id || "");
    const action = body?.action as "confirm" | "cancel";
    if (!soId || (action !== "confirm" && action !== "cancel")) {
      return NextResponse.json({ error: "Invalid sales order action." }, { status: 400 });
    }

    const supabase = await createServerSupabaseClient();
    const rpcName =
      action === "confirm" ? "inv_confirm_sales_order" : "inv_cancel_sales_order";
    const { error } = await supabase.rpc(rpcName, {
      p_user_id: context.userId,
      p_so_id: soId,
    });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Failed to update sales order." }, { status: 500 });
  }
}
