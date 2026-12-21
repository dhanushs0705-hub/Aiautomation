import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { runInvoiceIngestionPipeline } from "@/lib/ingest-pipeline";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!file || !(file instanceof File)) {
      return NextResponse.json(
        { error: "Please attach a file under the 'file' field." },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const result = await runInvoiceIngestionPipeline({
      userId: context.userId,
      buffer,
      filename: file.name || "receipt",
      mimeType: file.type || "application/octet-stream",
      source: "web_upload",
    });

    if (result.status === "duplicate") {
      return NextResponse.json(
        {
          duplicate: true,
          message: "Duplicate invoice detected. This exact file is already in your vault.",
          invoice: result.invoice,
        },
        { status: 409 }
      );
    }

    if (result.status === "error") {
      return NextResponse.json(
        { error: result.error },
        { status: result.httpStatus }
      );
    }

    return NextResponse.json(
      { duplicate: false, invoice: result.invoice },
      { status: 201 }
    );
  } catch (err) {
    console.error("[POST /api/invoices/ingest] Error:", err);
    return NextResponse.json(
      { error: "Unexpected error while processing invoice." },
      { status: 500 }
    );
  }
}
