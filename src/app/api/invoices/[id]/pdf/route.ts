import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { STORAGE_BUCKET } from "@/lib/constants";

export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const { id } = await params;
  const download = request.nextUrl.searchParams.get("download") === "1";

  const supabase = await createServerSupabaseClient();
  let query = supabase
    .from("invoices")
    .select("id, user_id, vendor_name, invoice_date, pdf_storage_path")
    .eq("id", id);

  if (context.profile.role !== "owner") {
    query = query.eq("user_id", context.userId);
  }

  const { data: invoice } = await query.maybeSingle();
  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
  }

  const admin = createAdminSupabaseClient();
  const { data: blob, error } = await admin.storage
    .from(STORAGE_BUCKET)
    .download(invoice.pdf_storage_path);

  if (error || !blob) {
    return NextResponse.json(
      { error: "Archived PDF not found in storage." },
      { status: 404 }
    );
  }

  const safeFilename = `${invoice.vendor_name.replace(/[^a-zA-Z0-9_-]+/g, "_")}_${invoice.invoice_date}.pdf`;
  const arrayBuffer = await blob.arrayBuffer();

  return new NextResponse(arrayBuffer, {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeFilename}"`,
      "Cache-Control": "private, max-age=300",
    },
  });
}
