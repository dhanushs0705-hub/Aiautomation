import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { rupeesToPaise } from "@/lib/ledger-calc";

const linkSchema = z.object({
  kind: z.enum(["created_invoice", "uploaded_bill"]),
  invoice_id: z.string().uuid(),
  party_id: z.string().uuid().optional().nullable(),
  mark_paid: z.boolean().optional().default(false),
  payment_mode: z.enum(["cash", "upi", "bank", "credit"]).optional().default("cash"),
});

export async function GET() {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const supabase = await createServerSupabaseClient();
  const [createdRes, uploadedRes, linkedRes] = await Promise.all([
    supabase
      .from("created_invoices")
      .select("id, invoice_number, invoice_date, customer, customer_phone, total_amount, status")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("invoices")
      .select("id, vendor_name, invoice_number, invoice_date, total_amount, category")
      .eq("user_id", context.userId)
      .order("invoice_date", { ascending: false })
      .limit(100),
    supabase
      .from("ledger_entries")
      .select("linked_created_invoice_id, linked_uploaded_invoice_id, amount_paise, entry_kind, status")
      .eq("user_id", context.userId)
      .eq("status", "active"),
  ]);

  const activeEntries = linkedRes.data ?? [];
  const linkedCreatedIds = new Set(
    activeEntries
      .filter((e) => e.entry_kind === "invoice_charge" && e.linked_created_invoice_id)
      .map((e) => e.linked_created_invoice_id as string)
  );
  const linkedUploadedIds = new Set(
    activeEntries
      .filter((e) => e.entry_kind === "invoice_charge" && e.linked_uploaded_invoice_id)
      .map((e) => e.linked_uploaded_invoice_id as string)
  );

  // Compute paid amount per created invoice
  const paidByCreatedId = new Map<string, number>();
  for (const e of activeEntries) {
    if (e.entry_kind === "invoice_payment" && e.linked_created_invoice_id) {
      paidByCreatedId.set(
        e.linked_created_invoice_id,
        (paidByCreatedId.get(e.linked_created_invoice_id) ?? 0) +
          Number(e.amount_paise || 0)
      );
    }
  }

  return NextResponse.json({
    createdInvoices: (createdRes.data ?? []).map((c) => ({
      ...c,
      is_linked: linkedCreatedIds.has(c.id),
      paid_paise: paidByCreatedId.get(c.id) ?? 0,
    })),
    uploadedBills: (uploadedRes.data ?? []).map((u) => ({
      ...u,
      is_linked: linkedUploadedIds.has(u.id),
    })),
  });
}

export async function POST(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const parsed = linkSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid link payload." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const { kind, invoice_id, mark_paid, payment_mode } = parsed.data;

    if (kind === "created_invoice") {
      // Check duplicate link
      const { data: existingLink } = await supabase
        .from("ledger_entries")
        .select("id")
        .eq("user_id", context.userId)
        .eq("linked_created_invoice_id", invoice_id)
        .eq("entry_kind", "invoice_charge")
        .eq("status", "active")
        .maybeSingle();

      if (existingLink) {
        return NextResponse.json(
          { error: "This invoice is already linked to the ledger." },
          { status: 409 }
        );
      }

      const { data: inv } = await supabase
        .from("created_invoices")
        .select("*")
        .eq("id", invoice_id)
        .eq("user_id", context.userId)
        .maybeSingle();

      if (!inv) {
        return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
      }

      let partyId = parsed.data.party_id || null;
      if (!partyId) {
        const { data: foundParty } = await supabase
          .from("ledger_parties")
          .select("id")
          .eq("user_id", context.userId)
          .eq("is_archived", false)
          .ilike("name", inv.customer)
          .limit(1)
          .maybeSingle();

        if (foundParty) {
          partyId = foundParty.id;
        } else {
          const { data: newParty } = await supabase
            .from("ledger_parties")
            .insert({
              user_id: context.userId,
              type: "customer",
              name: inv.customer,
              phone: inv.customer_phone || null,
            })
            .select("id")
            .single();
          partyId = newParty?.id ?? null;
        }
      }

      if (!partyId) {
        return NextResponse.json({ error: "Could not resolve customer party." }, { status: 500 });
      }

      const amountPaise = rupeesToPaise(Number(inv.total_amount || 0));
      if (amountPaise <= 0) {
        return NextResponse.json({ error: "Invoice total must be greater than ₹0." }, { status: 400 });
      }

      const { error: insErr } = await supabase.from("ledger_entries").insert({
        user_id: context.userId,
        party_id: partyId,
        direction: "you_gave",
        amount_paise: amountPaise,
        entry_date: inv.invoice_date,
        payment_mode: "credit",
        note: `Invoice ${inv.invoice_number}`,
        linked_created_invoice_id: inv.id,
        entry_kind: "invoice_charge",
      });

      if (insErr) {
        return NextResponse.json({ error: insErr.message }, { status: 400 });
      }

      return NextResponse.json({ success: true, partyId }, { status: 201 });
    }

    // Uploaded Bill -> Supplier Payable (or Already Paid)
    const { data: existingBillLink } = await supabase
      .from("ledger_entries")
      .select("id")
      .eq("user_id", context.userId)
      .eq("linked_uploaded_invoice_id", invoice_id)
      .eq("entry_kind", "invoice_charge")
      .eq("status", "active")
      .maybeSingle();

    if (existingBillLink) {
      return NextResponse.json(
        { error: "This uploaded bill is already linked to the ledger." },
        { status: 409 }
      );
    }

    const { data: bill } = await supabase
      .from("invoices")
      .select("*")
      .eq("id", invoice_id)
      .eq("user_id", context.userId)
      .maybeSingle();

    if (!bill) {
      return NextResponse.json({ error: "Uploaded bill not found." }, { status: 404 });
    }

    let partyId = parsed.data.party_id || null;
    if (!partyId) {
      const { data: foundSup } = await supabase
        .from("ledger_parties")
        .select("id")
        .eq("user_id", context.userId)
        .eq("is_archived", false)
        .ilike("name", bill.vendor_name)
        .limit(1)
        .maybeSingle();

      if (foundSup) {
        partyId = foundSup.id;
      } else {
        const { data: newSup } = await supabase
          .from("ledger_parties")
          .insert({
            user_id: context.userId,
            type: "supplier",
            name: bill.vendor_name,
          })
          .select("id")
          .single();
        partyId = newSup?.id ?? null;
      }
    }

    if (!partyId) {
      return NextResponse.json({ error: "Could not resolve supplier party." }, { status: 500 });
    }

    const amountPaise = rupeesToPaise(Number(bill.total_amount || 0));
    if (amountPaise <= 0) {
      return NextResponse.json({ error: "Bill total must be greater than ₹0." }, { status: 400 });
    }

    const rowsToInsert: Array<Record<string, unknown>> = [
      {
        user_id: context.userId,
        party_id: partyId,
        direction: "you_got",
        amount_paise: amountPaise,
        entry_date: bill.invoice_date,
        payment_mode: "credit",
        note: `Bill ${bill.invoice_number ? `#${bill.invoice_number}` : bill.vendor_name} (${bill.category})`,
        linked_uploaded_invoice_id: bill.id,
        entry_kind: "invoice_charge",
      },
    ];

    if (mark_paid) {
      rowsToInsert.push({
        user_id: context.userId,
        party_id: partyId,
        direction: "you_gave",
        amount_paise: amountPaise,
        entry_date: bill.invoice_date,
        payment_mode,
        note: `Paid bill ${bill.invoice_number ? `#${bill.invoice_number}` : bill.vendor_name}`,
        linked_uploaded_invoice_id: bill.id,
        entry_kind: "invoice_payment",
      });
    }

    const { error: billInsErr } = await supabase
      .from("ledger_entries")
      .insert(rowsToInsert);

    if (billInsErr) {
      return NextResponse.json({ error: billInsErr.message }, { status: 400 });
    }

    return NextResponse.json({ success: true, partyId }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Failed to link invoice to ledger." },
      { status: 500 }
    );
  }
}
