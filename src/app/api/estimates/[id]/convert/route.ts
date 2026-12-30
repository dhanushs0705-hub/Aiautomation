import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { calculateInvoiceTotals } from "@/lib/voice-invoice-calc";
import { rupeesToPaise } from "@/lib/ledger-calc";
import type { CreatedInvoice, Estimate } from "@/types/database";

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const { id } = await params;
  const supabase = await createServerSupabaseClient();

  const { data: estimate, error: estErr } = await supabase
    .from("estimates")
    .select("*")
    .eq("id", id)
    .eq("user_id", context.userId)
    .maybeSingle<Estimate>();

  if (estErr || !estimate) {
    return NextResponse.json({ error: "Estimate not found." }, { status: 404 });
  }

  if (estimate.status === "converted" && estimate.converted_invoice_id) {
    return NextResponse.json(
      { error: "This estimate has already been converted to an invoice." },
      { status: 409 }
    );
  }

  // Generate next sequential INV-xxxx
  const { data: invRows } = await supabase
    .from("created_invoices")
    .select("invoice_number")
    .eq("user_id", context.userId)
    .order("created_at", { ascending: false })
    .limit(50);

  let maxNum = 0;
  for (const row of invRows ?? []) {
    const m = String(row.invoice_number || "").match(/(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  const invoiceNumber = `INV-${String(maxNum + 1).padStart(4, "0")}`;

  const computed = calculateInvoiceTotals(
    estimate.items.map((i) => ({
      name: i.name,
      qty: i.qty,
      unit_price: i.unit_price,
    })),
    Number(estimate.gst_percent || 0)
  );

  // Snapshot product cost_price_paise at conversion time
  let itemsWithCost: Array<
    (typeof computed.items)[number] & { cost_price_paise?: number | null }
  > = computed.items;
  try {
    const { data: catalog } = await supabase
      .from("product_catalog")
      .select("name, cost_price_paise")
      .eq("user_id", context.userId);
    if (catalog && catalog.length > 0) {
      const costMap = new Map(
        catalog.map((p) => [p.name.trim().toLowerCase(), Number(p.cost_price_paise)])
      );
      itemsWithCost = computed.items.map((item) => {
        const matchedCost = costMap.get(item.name.trim().toLowerCase());
        return matchedCost !== undefined
          ? { ...item, cost_price_paise: matchedCost }
          : item;
      });
    }
  } catch {
    // Non-blocking
  }

  const { data: created, error: invErr } = await supabase
    .from("created_invoices")
    .insert({
      user_id: context.userId,
      invoice_number: invoiceNumber,
      invoice_date: new Date().toISOString().slice(0, 10),
      customer: estimate.customer,
      customer_phone: estimate.customer_phone,
      items: itemsWithCost,
      subtotal: computed.subtotal,
      gst_percent: computed.gst_percent,
      gst_amount: computed.gst_amount,
      total_amount: computed.total_amount,
      notes: estimate.notes,
      status: "unpaid",
      business_snapshot: estimate.business_snapshot,
    })
    .select("*")
    .single<CreatedInvoice>();

  if (invErr || !created) {
    return NextResponse.json(
      { error: invErr?.message || "Failed to convert estimate to invoice." },
      { status: 500 }
    );
  }

  // Mark estimate as converted
  await supabase
    .from("estimates")
    .update({ status: "converted", converted_invoice_id: created.id })
    .eq("id", estimate.id)
    .eq("user_id", context.userId);

  // Auto-add receivable to Ledger (non-blocking if Ledger not migrated)
  if (computed.total_amount > 0) {
    try {
      const { data: existingParty } = await supabase
        .from("ledger_parties")
        .select("id")
        .eq("user_id", context.userId)
        .eq("is_archived", false)
        .ilike("name", estimate.customer.trim())
        .limit(1)
        .maybeSingle();

      let partyId = existingParty?.id;
      if (!partyId) {
        const { data: newParty } = await supabase
          .from("ledger_parties")
          .insert({
            user_id: context.userId,
            type: "customer",
            name: estimate.customer.trim(),
            phone: estimate.customer_phone,
          })
          .select("id")
          .single();
        partyId = newParty?.id;
      }

      if (partyId) {
        await supabase.from("ledger_entries").insert({
          user_id: context.userId,
          party_id: partyId,
          direction: "you_gave",
          amount_paise: rupeesToPaise(computed.total_amount),
          entry_date: created.invoice_date,
          payment_mode: "credit",
          note: `Invoice ${created.invoice_number} (from ${estimate.estimate_number})`,
          entry_kind: "invoice_charge",
          linked_created_invoice_id: created.id,
        });
      }
    } catch {
      // Non-blocking
    }
  }

  return NextResponse.json({ invoice: created }, { status: 201 });
}
