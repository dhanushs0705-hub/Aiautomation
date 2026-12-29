import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { rupeesToPaise } from "@/lib/ledger-calc";
import { createExpenseSchema } from "@/lib/profit-calc";

export async function GET() {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const supabase = await createServerSupabaseClient();
  const [expRes, billsRes] = await Promise.all([
    supabase
      .from("business_expenses")
      .select("*")
      .eq("user_id", context.userId)
      .order("entry_date", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("invoices")
      .select("id, vendor_name, invoice_date, total_amount, category")
      .eq("user_id", context.userId)
      .order("invoice_date", { ascending: false })
      .limit(100),
  ]);

  if (expRes.error?.message?.includes("business_expenses")) {
    return NextResponse.json({
      needsMigration: true,
      expenses: [],
      uploadedBills: [],
    });
  }
  if (expRes.error) {
    return NextResponse.json({ error: expRes.error.message }, { status: 500 });
  }

  const expenses = expRes.data ?? [];
  const linkedBillIds = new Set(
    expenses
      .map((e) => e.linked_uploaded_invoice_id)
      .filter((id): id is string => Boolean(id))
  );

  return NextResponse.json({
    expenses,
    uploadedBills: (billsRes.data ?? []).map((b) => ({
      ...b,
      already_counted: linkedBillIds.has(b.id),
    })),
  });
}

export async function POST(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const parsed = createExpenseSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid expense entry." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();

    // Prevent double-counting an uploaded bill as an expense
    if (parsed.data.linked_uploaded_invoice_id) {
      const { data: existing } = await supabase
        .from("business_expenses")
        .select("id")
        .eq("user_id", context.userId)
        .eq("linked_uploaded_invoice_id", parsed.data.linked_uploaded_invoice_id)
        .maybeSingle();

      if (existing) {
        return NextResponse.json(
          { error: "This uploaded bill has already been counted as an expense." },
          { status: 409 }
        );
      }
    }

    const { data, error } = await supabase
      .from("business_expenses")
      .insert({
        user_id: context.userId,
        category: parsed.data.category,
        amount_paise: rupeesToPaise(parsed.data.amount_rupees),
        entry_date: parsed.data.entry_date,
        note: parsed.data.note?.trim() || null,
        attachment_url: parsed.data.attachment_url?.trim() || null,
        linked_uploaded_invoice_id: parsed.data.linked_uploaded_invoice_id ?? null,
      })
      .select("*")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ expense: data }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save expense." },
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
    .from("business_expenses")
    .delete()
    .eq("id", id)
    .eq("user_id", context.userId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
