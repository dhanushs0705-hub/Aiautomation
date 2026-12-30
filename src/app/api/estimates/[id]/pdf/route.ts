import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { generateEstimatePdf } from "@/lib/pdf/voice-invoice-pdf";
import type { Estimate } from "@/types/database";

export const runtime = "nodejs";

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const { id } = await params;
  const supabase = await createServerSupabaseClient();
  const { data: estimate, error } = await supabase
    .from("estimates")
    .select("*")
    .eq("id", id)
    .eq("user_id", context.userId)
    .maybeSingle<Estimate>();

  if (error || !estimate) {
    return NextResponse.json({ error: "Estimate not found." }, { status: 404 });
  }

  const pdfBuffer = await generateEstimatePdf(estimate);
  const safeName = `${estimate.estimate_number}_${estimate.customer}`
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .slice(0, 60);

  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${safeName}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
}
