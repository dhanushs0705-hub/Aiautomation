import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  calculateInvoiceTotals,
  updateCreatedInvoiceSchema,
} from "@/lib/voice-invoice-calc";
import type { CreatedInvoice } from "@/types/database";

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const { id } = await params;
    const body = await request.json();
    const parsed = updateCreatedInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid update payload." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const { data: existing } = await supabase
      .from("created_invoices")
      .select("*")
      .eq("id", id)
      .eq("user_id", context.userId)
      .maybeSingle<CreatedInvoice>();

    if (!existing) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }

    const items = parsed.data.items ?? existing.items;
    const gstPercent =
      parsed.data.gst_percent !== undefined
        ? parsed.data.gst_percent
        : Number(existing.gst_percent);

    const computed = calculateInvoiceTotals(items, gstPercent);

    const { data: updated, error } = await supabase
      .from("created_invoices")
      .update({
        invoice_number: parsed.data.invoice_number ?? existing.invoice_number,
        invoice_date: parsed.data.invoice_date ?? existing.invoice_date,
        customer: parsed.data.customer ?? existing.customer,
        customer_phone:
          parsed.data.customer_phone !== undefined
            ? parsed.data.customer_phone
            : existing.customer_phone,
        items: computed.items,
        subtotal: computed.subtotal,
        gst_percent: computed.gst_percent,
        gst_amount: computed.gst_amount,
        total_amount: computed.total_amount,
        notes:
          parsed.data.notes !== undefined ? parsed.data.notes : existing.notes,
        status: parsed.data.status ?? existing.status,
      })
      .eq("id", id)
      .eq("user_id", context.userId)
      .select("*")
      .single<CreatedInvoice>();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ invoice: updated });
  } catch (err) {
    console.error("[PATCH /api/voice-invoices/[id]] Error:", err);
    return NextResponse.json(
      { error: "Failed to update invoice." },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const { id } = await params;
  const supabase = await createServerSupabaseClient();

  const { error } = await supabase
    .from("created_invoices")
    .delete()
    .eq("id", id)
    .eq("user_id", context.userId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
