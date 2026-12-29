import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { rupeesToPaise } from "@/lib/ledger-calc";
import { createCapitalTxSchema } from "@/lib/profit-calc";

export async function GET() {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("capital_transactions")
    .select("*")
    .eq("user_id", context.userId)
    .order("entry_date", { ascending: false })
    .order("created_at", { ascending: false });

  if (error?.message?.includes("capital_transactions")) {
    return NextResponse.json({ needsMigration: true, transactions: [] });
  }
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ transactions: data ?? [] });
}

export async function POST(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const parsed = createCapitalTxSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid capital entry." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("capital_transactions")
      .insert({
        user_id: context.userId,
        tx_type: parsed.data.tx_type,
        source: parsed.data.source,
        amount_paise: rupeesToPaise(parsed.data.amount_rupees),
        entry_date: parsed.data.entry_date,
        purpose: parsed.data.purpose?.trim() || null,
        attachment_url: parsed.data.attachment_url?.trim() || null,
      })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ transaction: data }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save entry." },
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
    .from("capital_transactions")
    .delete()
    .eq("id", id)
    .eq("user_id", context.userId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
