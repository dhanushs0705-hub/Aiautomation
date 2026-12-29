import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { invoiceUpdateSchema } from "@/lib/validation";
import { STORAGE_BUCKET } from "@/lib/constants";
import {
  buildInvoiceEmbeddingText,
  generateEmbedding,
} from "@/lib/ai/embeddings";
import type { Invoice } from "@/types/database";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const { id } = await params;
  const supabase = await createServerSupabaseClient();

  let query = supabase
    .from("invoices")
    .select("*")
    .eq("id", id);

  if (context.profile.role !== "owner") {
    query = query.eq("user_id", context.userId);
  }

  const { data, error } = await query.maybeSingle<Invoice>();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  if (!data) {
    return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
  }

  return NextResponse.json({ invoice: data });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const { id } = await params;
    const body = await request.json();
    const parsed = invoiceUpdateSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid update payload." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const { data: existing } = await supabase
      .from("invoices")
      .select("*")
      .eq("id", id)
      .eq("user_id", context.userId)
      .maybeSingle<Invoice>();

    if (!existing) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }

    const merged = {
      vendor_name: parsed.data.vendor_name ?? existing.vendor_name,
      invoice_number:
        parsed.data.invoice_number !== undefined
          ? parsed.data.invoice_number
          : existing.invoice_number,
      invoice_date: parsed.data.invoice_date ?? existing.invoice_date,
      currency: parsed.data.currency ?? existing.currency,
      subtotal: parsed.data.subtotal ?? existing.subtotal,
      tax_amount: parsed.data.tax_amount ?? existing.tax_amount,
      total_amount: parsed.data.total_amount ?? existing.total_amount,
      category: parsed.data.category ?? existing.category,
      line_items: parsed.data.line_items ?? existing.line_items,
      executive_summary:
        parsed.data.executive_summary ?? existing.executive_summary,
      ...(parsed.data.transaction_type !== undefined
        ? { transaction_type: parsed.data.transaction_type }
        : {}),
      ...(parsed.data.counterparty_name !== undefined
        ? { counterparty_name: parsed.data.counterparty_name }
        : {}),
    };

    const updatePayload: Record<string, unknown> = { ...merged };

    // Re-embed so semantic search reflects manual edits immediately
    const emb = await generateEmbedding(buildInvoiceEmbeddingText(merged));
    if (emb.vector) {
      updatePayload.embedding = `[${emb.vector.join(",")}]`;
    }

    let { data: updated, error } = await supabase
      .from("invoices")
      .update(updatePayload)
      .eq("id", id)
      .eq("user_id", context.userId)
      .select("*")
      .single<Invoice>();

    if (
      error &&
      (error.message.includes("transaction_type") ||
        error.message.includes("counterparty_name"))
    ) {
      delete updatePayload.transaction_type;
      delete updatePayload.counterparty_name;
      const retry = await supabase
        .from("invoices")
        .update(updatePayload)
        .eq("id", id)
        .eq("user_id", context.userId)
        .select("*")
        .single<Invoice>();
      updated = retry.data;
      error = retry.error;
    }

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ invoice: updated });
  } catch (err) {
    console.error("[PATCH /api/invoices/[id]] Error:", err);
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

  const { data: existing } = await supabase
    .from("invoices")
    .select("id, pdf_storage_path, user_id")
    .eq("id", id)
    .eq("user_id", context.userId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
  }

  const admin = createAdminSupabaseClient();
  if (existing.pdf_storage_path) {
    await admin.storage.from(STORAGE_BUCKET).remove([existing.pdf_storage_path]);
  }

  const { error } = await supabase
    .from("invoices")
    .delete()
    .eq("id", id)
    .eq("user_id", context.userId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
