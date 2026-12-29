import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { generateCreatedInvoicePdf } from "@/lib/pdf/voice-invoice-pdf";
import type { CreatedInvoice } from "@/types/database";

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
  const { data: invoice } = await supabase
    .from("created_invoices")
    .select("*")
    .eq("id", id)
    .eq("user_id", context.userId)
    .maybeSingle<CreatedInvoice>();

  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
  }

  const pdfBuffer = await generateCreatedInvoicePdf(invoice);
  const safeName = invoice.invoice_number.replace(/[^a-zA-Z0-9_-]+/g, "_");

  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${safeName}.pdf"`,
      "Cache-Control": "private, max-age=60",
    },
  });
}
