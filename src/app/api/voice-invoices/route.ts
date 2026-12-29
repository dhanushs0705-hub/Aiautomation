import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  calculateInvoiceTotals,
  saveCreatedInvoiceSchema,
} from "@/lib/voice-invoice-calc";
import { rupeesToPaise } from "@/lib/ledger-calc";
import type { CreatedInvoice } from "@/types/database";

async function getNextInvoiceNumber(
  supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>,
  userId: string
): Promise<string> {
  const { data } = await supabase
    .from("created_invoices")
    .select("invoice_number")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);

  let maxNum = 0;
  for (const row of data ?? []) {
    const match = String(row.invoice_number || "").match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `INV-${String(maxNum + 1).padStart(4, "0")}`;
}

export async function GET(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const q = (request.nextUrl.searchParams.get("q") || "").trim();
  const supabase = await createServerSupabaseClient();

  let query = supabase
    .from("created_invoices")
    .select("*")
    .eq("user_id", context.userId)
    .order("created_at", { ascending: false })
    .limit(200);

  if (q) {
    const safe = q.replace(/[,%()]/g, " ").trim();
    if (safe) {
      query = query.or(
        `customer.ilike.%${safe}%,invoice_number.ilike.%${safe}%,notes.ilike.%${safe}%`
      );
    }
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ invoices: (data ?? []) as CreatedInvoice[] });
}

export async function POST(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const parsed = saveCreatedInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid invoice data." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const invoiceNumber =
      parsed.data.invoice_number?.trim() ||
      (await getNextInvoiceNumber(supabase, context.userId));

    // Recalculate all totals strictly on the server
    const computed = calculateInvoiceTotals(
      parsed.data.items,
      parsed.data.gst_percent
    );

    // Snapshot product cost_price_paise at the time of sale so future price edits
    // never alter historical profit.
    let itemsWithCost = computed.items as Array<
      (typeof computed.items)[number] & { cost_price_paise?: number | null }
    >;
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
      // Non-blocking if product_catalog migration not yet run
    }

    const businessSnapshot = {
      business_name:
        context.profile.business_name ||
        context.profile.full_name ||
        "My Business",
      business_address: context.profile.business_address || "",
      business_phone: context.profile.business_phone || "",
      business_gstin: context.profile.business_gstin || null,
    };

    const { data, error } = await supabase
      .from("created_invoices")
      .insert({
        user_id: context.userId,
        invoice_number: invoiceNumber,
        invoice_date: parsed.data.invoice_date,
        customer: parsed.data.customer,
        customer_phone: parsed.data.customer_phone?.trim() || null,
        items: itemsWithCost,
        subtotal: computed.subtotal,
        gst_percent: computed.gst_percent,
        gst_amount: computed.gst_amount,
        total_amount: computed.total_amount,
        notes: parsed.data.notes?.trim() || null,
        status: parsed.data.status,
        transcript: parsed.data.transcript || null,
        business_snapshot: businessSnapshot,
      })
      .select("*")
      .single<CreatedInvoice>();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // Auto-add confirmed invoice as a customer receivable in Ledger (idempotent)
    if (data && computed.total_amount > 0) {
      try {
        const { data: existingParty } = await supabase
          .from("ledger_parties")
          .select("id")
          .eq("user_id", context.userId)
          .eq("is_archived", false)
          .ilike("name", data.customer)
          .limit(1)
          .maybeSingle();

        let partyId = existingParty?.id ?? null;
        if (!partyId) {
          const { data: createdParty } = await supabase
            .from("ledger_parties")
            .insert({
              user_id: context.userId,
              type: "customer",
              name: data.customer,
              phone: data.customer_phone || null,
            })
            .select("id")
            .single();
          partyId = createdParty?.id ?? null;
        }

        if (partyId) {
          const totalPaise = rupeesToPaise(computed.total_amount);
          await supabase.from("ledger_entries").insert({
            user_id: context.userId,
            party_id: partyId,
            direction: "you_gave",
            amount_paise: totalPaise,
            entry_date: data.invoice_date,
            payment_mode: "credit",
            note: `Invoice ${data.invoice_number}`,
            linked_created_invoice_id: data.id,
            entry_kind: "invoice_charge",
          });

          if (data.status === "paid") {
            await supabase.from("ledger_entries").insert({
              user_id: context.userId,
              party_id: partyId,
              direction: "you_got",
              amount_paise: totalPaise,
              entry_date: data.invoice_date,
              payment_mode: "cash",
              note: `Paid Invoice ${data.invoice_number}`,
              linked_created_invoice_id: data.id,
              entry_kind: "invoice_payment",
            });
          }
        }
      } catch {
        // Non-blocking if migration 0006 hasn't been run yet
      }
    }

    return NextResponse.json({ invoice: data }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/voice-invoices] Error:", err);
    return NextResponse.json(
      { error: "Failed to save created invoice." },
      { status: 500 }
    );
  }
}
