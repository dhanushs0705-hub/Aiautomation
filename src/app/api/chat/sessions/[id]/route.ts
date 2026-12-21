import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const { id } = await params;
  const supabase = await createServerSupabaseClient();

  const { data: session } = await supabase
    .from("chat_sessions")
    .select("*")
    .eq("id", id)
    .eq("user_id", context.userId)
    .maybeSingle();

  if (!session) {
    return NextResponse.json({ error: "Chat session not found." }, { status: 404 });
  }

  const { data: messages, error } = await supabase
    .from("chat_messages")
    .select("*")
    .eq("session_id", id)
    .eq("user_id", context.userId)
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Hydrate referenced invoice metadata for clickable citation pills
  const referencedIds = Array.from(
    new Set(
      (messages ?? []).flatMap((m) =>
        Array.isArray(m.invoice_ids) ? (m.invoice_ids as string[]) : []
      )
    )
  );

  let referencedInvoices: Record<string, unknown>[] = [];
  if (referencedIds.length > 0) {
    const { data: invData } = await supabase
      .from("invoices")
      .select("id, vendor_name, invoice_date, invoice_number, total_amount, currency, category")
      .eq("user_id", context.userId)
      .in("id", referencedIds);
    referencedInvoices = invData ?? [];
  }

  return NextResponse.json({
    session,
    messages: messages ?? [],
    invoices: referencedInvoices,
  });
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
    .from("chat_sessions")
    .delete()
    .eq("id", id)
    .eq("user_id", context.userId);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
