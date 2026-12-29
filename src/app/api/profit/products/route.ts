import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { rupeesToPaise } from "@/lib/ledger-calc";
import { upsertProductSchema } from "@/lib/profit-calc";

export async function GET() {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("product_catalog")
    .select("*")
    .eq("user_id", context.userId)
    .order("name", { ascending: true });

  if (error?.message?.includes("product_catalog")) {
    return NextResponse.json({ needsMigration: true, products: [] });
  }
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ products: data ?? [] });
}

export async function POST(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const parsed = upsertProductSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid product." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const payload = {
      user_id: context.userId,
      name: parsed.data.name,
      sku: parsed.data.sku?.trim() || null,
      cost_price_paise: rupeesToPaise(parsed.data.cost_price_rupees),
      selling_price_paise: rupeesToPaise(parsed.data.selling_price_rupees),
      stock_qty: parsed.data.stock_qty,
    };

    const { data, error } = parsed.data.id
      ? await supabase
          .from("product_catalog")
          .update(payload)
          .eq("id", parsed.data.id)
          .eq("user_id", context.userId)
          .select("*")
          .single()
      : await supabase
          .from("product_catalog")
          .insert(payload)
          .select("*")
          .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ product: data }, { status: parsed.data.id ? 200 : 201 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save product." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const id = request.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id is required." }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();
  const { error } = await supabase
    .from("product_catalog")
    .delete()
    .eq("id", id)
    .eq("user_id", context.userId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
