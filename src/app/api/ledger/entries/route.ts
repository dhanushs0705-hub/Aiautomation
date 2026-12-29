import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  computeRunningLedger,
  createLedgerEntrySchema,
  rupeesToPaise,
  updateLedgerEntrySchema,
} from "@/lib/ledger-calc";
import type { LedgerEntry, LedgerParty } from "@/types/database";

export async function GET(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const partyId = request.nextUrl.searchParams.get("partyId");
  if (!partyId) {
    return NextResponse.json({ error: "partyId is required." }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();
  const [partyRes, entriesRes, auditsRes] = await Promise.all([
    supabase
      .from("ledger_parties")
      .select("*")
      .eq("id", partyId)
      .eq("user_id", context.userId)
      .maybeSingle<LedgerParty>(),
    supabase
      .from("ledger_entries")
      .select("*")
      .eq("party_id", partyId)
      .eq("user_id", context.userId)
      .order("entry_date", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("ledger_entry_audits")
      .select("*")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(100),
  ]);

  if (!partyRes.data) {
    return NextResponse.json({ error: "Party not found." }, { status: 404 });
  }

  const entries = (entriesRes.data ?? []) as LedgerEntry[];
  const entryIds = new Set(entries.map((e) => e.id));
  const runningRows = computeRunningLedger(partyRes.data, entries);
  const audits = (auditsRes.data ?? []).filter((a) => entryIds.has(a.entry_id));

  return NextResponse.json({
    party: partyRes.data,
    rows: runningRows,
    audits,
  });
}

export async function POST(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const parsed = createLedgerEntrySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid ledger entry." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const amountPaise = rupeesToPaise(parsed.data.amount_rupees);

    const { data: entry, error } = await supabase
      .from("ledger_entries")
      .insert({
        user_id: context.userId,
        party_id: parsed.data.party_id,
        direction: parsed.data.direction,
        amount_paise: amountPaise,
        entry_date: parsed.data.entry_date,
        payment_mode: parsed.data.payment_mode,
        note: parsed.data.note || null,
        attachment_url: parsed.data.attachment_url || null,
        linked_created_invoice_id: parsed.data.linked_created_invoice_id || null,
        linked_uploaded_invoice_id: parsed.data.linked_uploaded_invoice_id || null,
        entry_kind: parsed.data.entry_kind,
      })
      .select("*")
      .single<LedgerEntry>();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    // If payment is linked to a created invoice, check if invoice is now fully paid
    if (
      parsed.data.linked_created_invoice_id &&
      parsed.data.entry_kind === "invoice_payment"
    ) {
      await syncCreatedInvoiceStatus(
        supabase,
        context.userId,
        parsed.data.linked_created_invoice_id
      );
    }

    return NextResponse.json({ entry }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Failed to record ledger entry." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const entryId = typeof body?.id === "string" ? body.id : "";
    if (!entryId) {
      return NextResponse.json({ error: "Entry id is required." }, { status: 400 });
    }

    const parsed = updateLedgerEntrySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid update payload." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const { data: existing } = await supabase
      .from("ledger_entries")
      .select("*")
      .eq("id", entryId)
      .eq("user_id", context.userId)
      .maybeSingle<LedgerEntry>();

    if (!existing) {
      return NextResponse.json({ error: "Entry not found." }, { status: 404 });
    }

    if (existing.status === "cancelled") {
      return NextResponse.json(
        { error: "Cancelled entries cannot be modified." },
        { status: 400 }
      );
    }

    const updates: Record<string, unknown> = {};
    if (parsed.data.action === "cancel") {
      updates.status = "cancelled";
    } else {
      if (parsed.data.direction) updates.direction = parsed.data.direction;
      if (parsed.data.amount_rupees !== undefined) {
        updates.amount_paise = rupeesToPaise(parsed.data.amount_rupees);
      }
      if (parsed.data.entry_date) updates.entry_date = parsed.data.entry_date;
      if (parsed.data.payment_mode) updates.payment_mode = parsed.data.payment_mode;
      if (parsed.data.note !== undefined) updates.note = parsed.data.note;
    }

    const { data: updated, error } = await supabase
      .from("ledger_entries")
      .update(updates)
      .eq("id", entryId)
      .eq("user_id", context.userId)
      .select("*")
      .single<LedgerEntry>();

    if (error || !updated) {
      return NextResponse.json(
        { error: error?.message || "Failed to update entry." },
        { status: 400 }
      );
    }

    // Write immutable audit history record
    await supabase.from("ledger_entry_audits").insert({
      user_id: context.userId,
      entry_id: entryId,
      action: parsed.data.action === "cancel" ? "cancelled" : "edited",
      previous_state: existing,
      new_state: updated,
      reason: parsed.data.reason || null,
    });

    if (updated.linked_created_invoice_id) {
      await syncCreatedInvoiceStatus(
        supabase,
        context.userId,
        updated.linked_created_invoice_id
      );
    }

    return NextResponse.json({ entry: updated });
  } catch {
    return NextResponse.json(
      { error: "Failed to update entry." },
      { status: 500 }
    );
  }
}

async function syncCreatedInvoiceStatus(
  supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>,
  userId: string,
  createdInvoiceId: string
) {
  const [{ data: inv }, { data: payEntries }] = await Promise.all([
    supabase
      .from("created_invoices")
      .select("id, total_amount")
      .eq("id", createdInvoiceId)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("ledger_entries")
      .select("amount_paise, status")
      .eq("user_id", userId)
      .eq("linked_created_invoice_id", createdInvoiceId)
      .eq("entry_kind", "invoice_payment")
      .eq("status", "active"),
  ]);

  if (!inv) return;
  const totalPaise = rupeesToPaise(Number(inv.total_amount || 0));
  const paidPaise = (payEntries ?? []).reduce(
    (sum, p) => sum + Number(p.amount_paise || 0),
    0
  );
  const nextStatus = paidPaise >= totalPaise && totalPaise > 0 ? "paid" : "unpaid";

  await supabase
    .from("created_invoices")
    .update({ status: nextStatus })
    .eq("id", createdInvoiceId)
    .eq("user_id", userId);
}
