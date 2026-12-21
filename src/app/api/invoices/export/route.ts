import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { INVOICE_CATEGORIES } from "@/lib/constants";
import {
  generateInvoicesCsv,
  generateInvoicesXlsxBuffer,
} from "@/lib/csv-export";
import type { Invoice } from "@/types/database";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const sp = request.nextUrl.searchParams;
  const format = (sp.get("format") || "csv").toLowerCase();
  const q = (sp.get("q") || "").trim();
  const category = (sp.get("category") || "").trim();
  const startDate = (sp.get("startDate") || "").trim();
  const endDate = (sp.get("endDate") || "").trim();

  const supabase = await createServerSupabaseClient();
  let query = supabase
    .from("invoices")
    .select("*")
    .eq("user_id", context.userId)
    .order("invoice_date", { ascending: false });

  if (category && category !== "all" && (INVOICE_CATEGORIES as readonly string[]).includes(category)) {
    query = query.eq("category", category);
  }
  if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    query = query.gte("invoice_date", startDate);
  }
  if (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    query = query.lte("invoice_date", endDate);
  }
  if (q) {
    const safe = q.replace(/[,%()]/g, " ").trim();
    if (safe) {
      query = query.or(
        `vendor_name.ilike.%${safe}%,invoice_number.ilike.%${safe}%,executive_summary.ilike.%${safe}%`
      );
    }
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const invoices = (data ?? []) as Invoice[];
  const dateStamp = new Date().toISOString().slice(0, 10);

  if (format === "xlsx" || format === "excel") {
    const buf = generateInvoicesXlsxBuffer(invoices);
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="folio_invoices_${dateStamp}.xlsx"`,
      },
    });
  }

  const csv = generateInvoicesCsv(invoices);
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="folio_invoices_${dateStamp}.csv"`,
    },
  });
}
