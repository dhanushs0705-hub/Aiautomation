import { NextResponse, type NextRequest } from "next/server";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { extractTextFromDocument } from "@/lib/pdf/extract-text";
import { extractInvoiceStructured } from "@/lib/ai/extract-invoice";
import { getActiveAiProvider, getGeminiModel } from "@/lib/ai/client";
import { getCurrencySymbol } from "@/lib/utils";
import type { Invoice, LineItem } from "@/types/database";

export const runtime = "nodejs";
export const maxDuration = 60;

type TxDirection = "BOUGHT" | "SOLD";

async function detectTransactionDirection(params: {
  rawText: string;
  filename: string;
  vendorName: string;
  userCompanyHint: string;
}): Promise<{ direction: TxDirection; reason: string }> {
  const { rawText, filename, vendorName, userCompanyHint } = params;
  const combined = `${filename}\n${rawText}`;
  const lower = combined.toLowerCase();

  // Try Gemini classification first if configured
  const provider = getActiveAiProvider();
  if (provider === "gemini" && process.env.GEMINI_API_KEY) {
    try {
      const model = getGeminiModel();
      const prompt = `Classify whether this invoice represents goods/services BOUGHT by the user's company (a purchase/expense bill) or SOLD by the user's company (a sales invoice issued to a customer).
User/Account Name Hint: "${userCompanyHint}"
Filename: "${filename}"
Vendor Extracted: "${vendorName}"
Document Text (excerpt):
${rawText.slice(0, 4000)}

Return STRICT JSON: {"direction": "BOUGHT" | "SOLD", "reason": "short 1-sentence explanation"}`;

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: "application/json",
            },
          }),
        }
      );

      if (res.ok) {
        const json = await res.json();
        const txt = json?.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";
        const parsed = JSON.parse(txt);
        if (parsed.direction === "BOUGHT" || parsed.direction === "SOLD") {
          return {
            direction: parsed.direction,
            reason:
              typeof parsed.reason === "string" && parsed.reason.trim()
                ? parsed.reason.trim()
                : `Classified by AI as ${parsed.direction === "SOLD" ? "Sold by Company" : "Bought by Company"}.`,
          };
        }
      }
    } catch {
      // Fall through to deterministic heuristic
    }
  }

  // Deterministic heuristic classification
  if (
    /^sale[_\-\s]/i.test(filename) ||
    /\bsale[_\-\s]?inv/i.test(filename) ||
    /\b(sold\s*by|sales\s*invoice|tax\s*invoice\s*issued)\b/i.test(lower)
  ) {
    return {
      direction: "SOLD",
      reason: `Detected sales invoice pattern ("${filename}") — Sold by Company.`,
    };
  }

  if (
    /\b(purchase\s*order|bought\s*from|receipt|swiggy|zomato|uber|ola|pharmacy|restaurant|bill\s*from)\b/i.test(
      lower
    )
  ) {
    return {
      direction: "BOUGHT",
      reason: `Detected purchase/expense receipt from ${vendorName} — Bought by Company.`,
    };
  }

  // Default for vendor bills uploaded to an invoice archive
  return {
    direction: "BOUGHT",
    reason: `Bill from ${vendorName} — classified as Bought by Company (you can switch to Sold if you issued this invoice).`,
  };
}

function buildFormFillFromInvoice(
  inv: Pick<
    Invoice,
    | "vendor_name"
    | "invoice_number"
    | "invoice_date"
    | "currency"
    | "subtotal"
    | "tax_amount"
    | "category"
    | "line_items"
  >,
  direction: TxDirection,
  reason: string,
  userCompanyHint: string
) {
  const sym = getCurrencySymbol(inv.currency);
  const items: LineItem[] = Array.isArray(inv.line_items) ? inv.line_items : [];
  const sub = Number(inv.subtotal || 0);
  const tax = Number(inv.tax_amount || 0);
  const taxRatePct = sub > 0 && tax > 0 ? Number(((tax / sub) * 100).toFixed(2)) : 0;

  const columns = ["Item / Description", "Qty", "Unit Price", "Amount"];
  const rows =
    items.length > 0
      ? items.map((it) => [
          it.description,
          String(it.qty ?? 1),
          Number(it.unit_price ?? 0).toFixed(2),
          Number(it.total ?? 0).toFixed(2),
        ])
      : [[`${inv.vendor_name} (${inv.category})`, "1", sub.toFixed(2), sub.toFixed(2)]];

  return {
    transactionType: direction,
    reason,
    title:
      direction === "SOLD"
        ? `Sales Invoice — ${inv.vendor_name}`
        : `Purchase Invoice — ${inv.vendor_name}`,
    subtitle:
      direction === "SOLD"
        ? "Sold by Company (Outgoing Sales Invoice)"
        : "Bought by Company (Incoming Purchase Invoice)",
    companyName: direction === "SOLD" ? inv.vendor_name : userCompanyHint || "My Company",
    customerName: direction === "SOLD" ? "Customer" : inv.vendor_name,
    documentNumber: inv.invoice_number || "",
    documentDate: inv.invoice_date,
    currencySymbol: sym.trim() === "INR" ? "₹" : sym,
    taxRatePct,
    columns,
    rows,
    amountColumnIndex: 3,
  };
}

export async function POST(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  try {
    const contentType = request.headers.get("content-type") || "";
    const userCompanyHint =
      context.profile.full_name || context.profile.username || "My Company";

    // Mode 1: Analyze an existing Vault invoice by ID
    if (contentType.includes("application/json")) {
      const body = await request.json();
      const invoiceId = typeof body?.invoiceId === "string" ? body.invoiceId : "";
      if (!invoiceId) {
        return NextResponse.json({ error: "invoiceId is required." }, { status: 400 });
      }

      const supabase = await createServerSupabaseClient();
      const { data: inv } = await supabase
        .from("invoices")
        .select("*")
        .eq("id", invoiceId)
        .eq("user_id", context.userId)
        .maybeSingle<Invoice>();

      if (!inv) {
        return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
      }

      const { direction, reason } = await detectTransactionDirection({
        rawText: inv.raw_extracted_text || inv.executive_summary || "",
        filename: inv.original_filename,
        vendorName: inv.vendor_name,
        userCompanyHint,
      });

      return NextResponse.json(
        buildFormFillFromInvoice(inv, direction, reason, userCompanyHint)
      );
    }

    // Mode 2: Analyze a newly uploaded file directly in PDF Builder
    const formData = await request.formData();
    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "Please upload an invoice file." }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const mimeType = file.type || "application/octet-stream";
    const filename = file.name || "invoice";

    const extractedText = await extractTextFromDocument(buffer, mimeType, filename);
    const { data: extracted } = await extractInvoiceStructured({
      buffer,
      mimeType,
      filename,
      extractedText,
    });

    const { direction, reason } = await detectTransactionDirection({
      rawText: extractedText || extracted.executive_summary,
      filename,
      vendorName: extracted.vendor_name,
      userCompanyHint,
    });

    return NextResponse.json(
      buildFormFillFromInvoice(extracted, direction, reason, userCompanyHint)
    );
  } catch (err) {
    console.error("[POST /api/pdf-builder/analyze] Error:", err);
    return NextResponse.json(
      { error: "Failed to analyze invoice." },
      { status: 500 }
    );
  }
}
