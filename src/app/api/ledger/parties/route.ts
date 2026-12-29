import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  computePartyBalancePaise,
  createPartySchema,
  getOverdueDays,
  rupeesToPaise,
  updatePartySchema,
} from "@/lib/ledger-calc";
import type { LedgerEntry, LedgerParty } from "@/types/database";

export async function GET(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const includeArchived =
    request.nextUrl.searchParams.get("archived") === "1";
  const supabase = await createServerSupabaseClient();

  let partyQuery = supabase
    .from("ledger_parties")
    .select("*")
    .eq("user_id", context.userId)
    .order("name", { ascending: true });

  if (!includeArchived) {
    partyQuery = partyQuery.eq("is_archived", false);
  }

  const [partiesRes, entriesRes] = await Promise.all([
    partyQuery,
    supabase
      .from("ledger_entries")
      .select("id, party_id, direction, amount_paise, status")
      .eq("user_id", context.userId),
  ]);

  if (partiesRes.error?.message?.includes("ledger_parties")) {
    return NextResponse.json({
      needsMigration: true,
      parties: [],
      summary: {
        totalToReceivePaise: 0,
        totalToPayPaise: 0,
        netBalancePaise: 0,
        overduePaise: 0,
      },
    });
  }

  const parties = (partiesRes.data ?? []) as LedgerParty[];
  const entries = (entriesRes.data ?? []) as Array<
    Pick<LedgerEntry, "id" | "party_id" | "direction" | "amount_paise" | "status">
  >;

  const entriesByParty = new Map<string, typeof entries>();
  for (const e of entries) {
    const arr = entriesByParty.get(e.party_id) ?? [];
    arr.push(e);
    entriesByParty.set(e.party_id, arr);
  }

  let totalToReceivePaise = 0;
  let totalToPayPaise = 0;
  let overduePaise = 0;

  const enriched = parties.map((p) => {
    const pEntries = entriesByParty.get(p.id) ?? [];
    const { balancePaise, totalGavePaise, totalGotPaise } =
      computePartyBalancePaise(p, pEntries);
    const overdueDays = getOverdueDays(p.due_date, balancePaise);

    if (!p.is_archived) {
      if (balancePaise > 0) {
        totalToReceivePaise += balancePaise;
        if (overdueDays > 0) overduePaise += balancePaise;
      } else if (balancePaise < 0) {
        totalToPayPaise += Math.abs(balancePaise);
      }
    }

    return {
      ...p,
      balance_paise: balancePaise,
      total_gave_paise: totalGavePaise,
      total_got_paise: totalGotPaise,
      overdue_days: overdueDays,
      entry_count: pEntries.filter((x) => x.status === "active").length,
    };
  });

  return NextResponse.json({
    needsMigration: false,
    parties: enriched,
    summary: {
      totalToReceivePaise,
      totalToPayPaise,
      netBalancePaise: totalToReceivePaise - totalToPayPaise,
      overduePaise,
    },
  });
}

export async function POST(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const parsed = createPartySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid party data." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("ledger_parties")
      .insert({
        user_id: context.userId,
        type: parsed.data.type,
        name: parsed.data.name,
        phone: parsed.data.phone || null,
        address: parsed.data.address || null,
        gstin: parsed.data.gstin || null,
        opening_balance_paise: rupeesToPaise(parsed.data.opening_balance_rupees),
        opening_direction: parsed.data.opening_direction,
        due_date: parsed.data.due_date || null,
      })
      .select("*")
      .single<LedgerParty>();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ party: data }, { status: 201 });
  } catch {
    return NextResponse.json(
      { error: "Failed to create party." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const id = typeof body?.id === "string" ? body.id : "";
    if (!id) {
      return NextResponse.json({ error: "Party id is required." }, { status: 400 });
    }

    const parsed = updatePartySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid party update." },
        { status: 400 }
      );
    }

    const updates: Record<string, unknown> = {};
    if (parsed.data.type !== undefined) updates.type = parsed.data.type;
    if (parsed.data.name !== undefined) updates.name = parsed.data.name;
    if (parsed.data.phone !== undefined) updates.phone = parsed.data.phone || null;
    if (parsed.data.address !== undefined) updates.address = parsed.data.address || null;
    if (parsed.data.gstin !== undefined) updates.gstin = parsed.data.gstin || null;
    if (parsed.data.opening_balance_rupees !== undefined) {
      updates.opening_balance_paise = rupeesToPaise(
        parsed.data.opening_balance_rupees
      );
    }
    if (parsed.data.opening_direction !== undefined) {
      updates.opening_direction = parsed.data.opening_direction;
    }
    if (parsed.data.due_date !== undefined) updates.due_date = parsed.data.due_date || null;
    if (parsed.data.is_archived !== undefined) updates.is_archived = parsed.data.is_archived;

    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("ledger_parties")
      .update(updates)
      .eq("id", id)
      .eq("user_id", context.userId)
      .select("*")
      .single<LedgerParty>();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ party: data });
  } catch {
    return NextResponse.json(
      { error: "Failed to update party." },
      { status: 500 }
    );
  }
}
