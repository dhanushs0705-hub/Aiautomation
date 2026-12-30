import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  calculateInvoiceTotals,
  saveCreatedInvoiceItemSchema,
} from "@/lib/voice-invoice-calc";
import type { Estimate } from "@/types/database";

const createEstimateSchema = z.object({
  estimate_number: z.string().trim().min(1).max(40).optional(),
  estimate_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  valid_until: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  customer: z.string().trim().min(1, "Customer name is required").max(160),
  customer_phone: z.string().trim().max(30).nullable().optional(),
  items: z
    .array(saveCreatedInvoiceItemSchema)
    .min(1, "At least one line item is required"),
  gst_percent: z.coerce.number().finite().min(0).max(100).default(0),
  notes: z.string().trim().max(1000).nullable().optional(),
  status: z
    .enum(["draft", "sent", "accepted", "rejected", "converted"])
    .default("draft"),
});

const updateEstimateSchema = createEstimateSchema.partial().extend({
  id: z.string().uuid(),
});

async function getNextEstimateNumber(
  supabase: Awaited<ReturnType<typeof createServerSupabaseClient>>,
  userId: string
): Promise<string> {
  const { data } = await supabase
    .from("estimates")
    .select("estimate_number")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);

  let maxNum = 0;
  for (const row of data ?? []) {
    const match = String(row.estimate_number || "").match(/(\d+)$/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `EST-${String(maxNum + 1).padStart(4, "0")}`;
}

export async function GET(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const q = (request.nextUrl.searchParams.get("q") || "").trim();
  const supabase = await createServerSupabaseClient();

  let query = supabase
    .from("estimates")
    .select("*")
    .eq("user_id", context.userId)
    .order("created_at", { ascending: false })
    .limit(200);

  if (q) {
    const safe = q.replace(/[,%()]/g, " ").trim();
    if (safe) {
      query = query.or(
        `customer.ilike.%${safe}%,estimate_number.ilike.%${safe}%,notes.ilike.%${safe}%`
      );
    }
  }

  const { data, error } = await query;
  if (error?.message?.includes("estimates")) {
    return NextResponse.json({ needsMigration: true, estimates: [] });
  }
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ estimates: (data ?? []) as Estimate[] });
}

export async function POST(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const parsed = createEstimateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid estimate data." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const estimateNumber =
      parsed.data.estimate_number?.trim() ||
      (await getNextEstimateNumber(supabase, context.userId));

    const computed = calculateInvoiceTotals(
      parsed.data.items,
      parsed.data.gst_percent
    );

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
      .from("estimates")
      .insert({
        user_id: context.userId,
        estimate_number: estimateNumber,
        estimate_date: parsed.data.estimate_date,
        valid_until: parsed.data.valid_until || null,
        customer: parsed.data.customer,
        customer_phone: parsed.data.customer_phone?.trim() || null,
        items: computed.items,
        subtotal: computed.subtotal,
        gst_percent: computed.gst_percent,
        gst_amount: computed.gst_amount,
        total_amount: computed.total_amount,
        notes: parsed.data.notes?.trim() || null,
        status: parsed.data.status,
        business_snapshot: businessSnapshot,
      })
      .select("*")
      .single<Estimate>();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ estimate: data }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save estimate." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const parsed = updateEstimateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid update payload." },
        { status: 400 }
      );
    }

    const supabase = await createServerSupabaseClient();
    const updates: Record<string, unknown> = {};

    if (parsed.data.estimate_date !== undefined)
      updates.estimate_date = parsed.data.estimate_date;
    if (parsed.data.valid_until !== undefined)
      updates.valid_until = parsed.data.valid_until;
    if (parsed.data.customer !== undefined)
      updates.customer = parsed.data.customer;
    if (parsed.data.customer_phone !== undefined)
      updates.customer_phone = parsed.data.customer_phone?.trim() || null;
    if (parsed.data.notes !== undefined)
      updates.notes = parsed.data.notes?.trim() || null;
    if (parsed.data.status !== undefined) updates.status = parsed.data.status;

    if (parsed.data.items !== undefined) {
      const computed = calculateInvoiceTotals(
        parsed.data.items,
        parsed.data.gst_percent ?? 0
      );
      updates.items = computed.items;
      updates.subtotal = computed.subtotal;
      updates.gst_percent = computed.gst_percent;
      updates.gst_amount = computed.gst_amount;
      updates.total_amount = computed.total_amount;
    }

    const { data, error } = await supabase
      .from("estimates")
      .update(updates)
      .eq("id", parsed.data.id)
      .eq("user_id", context.userId)
      .select("*")
      .single<Estimate>();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ estimate: data });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update estimate." },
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
    .from("estimates")
    .delete()
    .eq("id", id)
    .eq("user_id", context.userId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}
