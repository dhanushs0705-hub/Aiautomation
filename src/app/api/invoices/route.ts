import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { INVOICE_CATEGORIES } from "@/lib/constants";

export async function GET(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const sp = request.nextUrl.searchParams;
  const q = (sp.get("q") || "").trim();
  const category = (sp.get("category") || "").trim();
  const startDate = (sp.get("startDate") || "").trim();
  const endDate = (sp.get("endDate") || "").trim();
  const minAmount = sp.get("minAmount");
  const maxAmount = sp.get("maxAmount");
  const source = (sp.get("source") || "").trim();
  const sort = (sp.get("sort") || "invoice_date_desc").trim();
  const limit = Math.min(Math.max(Number(sp.get("limit")) || 100, 1), 500);

  const supabase = await createServerSupabaseClient();

  let query = supabase
    .from("invoices")
    .select(
      "id, user_id, md5_hash, original_filename, original_mime_type, vendor_name, invoice_number, invoice_date, currency, subtotal, tax_amount, total_amount, category, line_items, executive_summary, confidence_score, pdf_storage_path, file_size_bytes, source, created_at, updated_at"
    )
    .eq("user_id", context.userId)
    .limit(limit);

  if (category && category !== "all" && (INVOICE_CATEGORIES as readonly string[]).includes(category)) {
    query = query.eq("category", category);
  }
  if (source === "web_upload" || source === "whatsapp") {
    query = query.eq("source", source);
  }
  if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    query = query.gte("invoice_date", startDate);
  }
  if (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    query = query.lte("invoice_date", endDate);
  }
  if (minAmount !== null && minAmount !== "" && Number.isFinite(Number(minAmount))) {
    query = query.gte("total_amount", Number(minAmount));
  }
  if (maxAmount !== null && maxAmount !== "" && Number.isFinite(Number(maxAmount))) {
    query = query.lte("total_amount", Number(maxAmount));
  }

  if (q) {
    const safe = q.replace(/[,%()]/g, " ").trim();
    if (safe) {
      query = query.or(
        `vendor_name.ilike.%${safe}%,invoice_number.ilike.%${safe}%,executive_summary.ilike.%${safe}%,raw_extracted_text.ilike.%${safe}%,category.ilike.%${safe}%`
      );
    }
  }

  switch (sort) {
    case "invoice_date_asc":
      query = query.order("invoice_date", { ascending: true });
      break;
    case "amount_desc":
      query = query.order("total_amount", { ascending: false });
      break;
    case "amount_asc":
      query = query.order("total_amount", { ascending: true });
      break;
    case "vendor_asc":
      query = query.order("vendor_name", { ascending: true });
      break;
    default:
      query = query.order("invoice_date", { ascending: false }).order("created_at", { ascending: false });
      break;
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ invoices: data ?? [] });
}
