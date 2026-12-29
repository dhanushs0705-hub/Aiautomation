import { NextResponse, type NextRequest } from "next/server";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { z } from "zod";
import { requireApiAuth } from "@/lib/supabase/auth-guard";

export const runtime = "nodejs";

const pdfBuilderSchema = z.object({
  title: z.string().min(1).max(160).default("Custom Document"),
  subtitle: z.string().max(200).optional().default(""),
  transactionType: z.enum(["BOUGHT", "SOLD", ""]).optional().default(""),
  companyName: z.string().max(160).optional().default(""),
  customerName: z.string().max(160).optional().default(""),
  documentNumber: z.string().max(80).optional().default(""),
  documentDate: z.string().max(40).optional().default(""),
  currencySymbol: z.string().max(10).default("Rs. "),
  taxRatePct: z.coerce.number().min(0).max(100).default(0),
  notes: z.string().max(2000).optional().default(""),
  columns: z.array(z.string().min(1).max(60)).min(1).max(12),
  rows: z.array(z.array(z.string().max(300))).max(200),
  amountColumnIndex: z.number().int().min(-1).max(11).default(-1),
});

function sanitizePdfText(input: string): string {
  return String(input ?? "")
    .replace(/\u20B9/g, "Rs. ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ")
    .replace(/[^\x09\x0A\x20-\x7E\xA1-\xFF]/g, " ");
}

export async function POST(request: NextRequest) {
  const { response } = await requireApiAuth();
  if (response) return response;

  try {
    const body = await request.json();
    const parsed = pdfBuilderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid PDF payload." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const pdfDoc = await PDFDocument.create();
    pdfDoc.setTitle(sanitizePdfText(d.title));
    pdfDoc.setProducer("Folio Custom PDF Builder");

    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const A4_W = 595.28;
    const A4_H = 841.89;
    const MARGIN = 36;
    const contentW = A4_W - MARGIN * 2;

    let page = pdfDoc.addPage([A4_W, A4_H]);
    let y = A4_H - MARGIN;

    const ensureSpace = (needed: number) => {
      if (y - needed < MARGIN + 24) {
        page = pdfDoc.addPage([A4_W, A4_H]);
        y = A4_H - MARGIN;
      }
    };

    // Accent bar
    page.drawRectangle({
      x: 0,
      y: A4_H - 8,
      width: A4_W,
      height: 8,
      color: rgb(0.851, 0.467, 0.341),
    });
    y -= 10;

    // Header
    page.drawText(sanitizePdfText(d.title), {
      x: MARGIN,
      y,
      size: 18,
      font: fontBold,
      color: rgb(0.102, 0.098, 0.082),
    });
    if (d.documentNumber) {
      const numText = sanitizePdfText(`#${d.documentNumber}`);
      const nw = fontBold.widthOfTextAtSize(numText, 11);
      page.drawText(numText, {
        x: A4_W - MARGIN - nw,
        y: y + 2,
        size: 11,
        font: fontBold,
        color: rgb(0.851, 0.467, 0.341),
      });
    }
    y -= 18;

    if (d.subtitle) {
      page.drawText(sanitizePdfText(d.subtitle), {
        x: MARGIN,
        y,
        size: 9.5,
        font: fontRegular,
        color: rgb(0.42, 0.41, 0.38),
      });
      y -= 14;
    }

    // Meta block
    const txLabel =
      d.transactionType === "BOUGHT"
        ? "Bought by Company (Purchase)"
        : d.transactionType === "SOLD"
          ? "Sold by Company (Sale)"
          : null;

    const metaParts = [
      txLabel ? `Status: ${txLabel}` : null,
      d.companyName ? `From: ${d.companyName}` : null,
      d.customerName ? `To: ${d.customerName}` : null,
      d.documentDate ? `Date: ${d.documentDate}` : null,
    ].filter(Boolean);

    if (metaParts.length > 0) {
      page.drawText(sanitizePdfText(metaParts.join("   |   ")), {
        x: MARGIN,
        y,
        size: 9,
        font: fontRegular,
        color: rgb(0.25, 0.24, 0.22),
      });
      y -= 14;
    }

    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: A4_W - MARGIN, y },
      thickness: 1,
      color: rgb(0.898, 0.894, 0.875),
    });
    y -= 16;

    // Table Header
    const colCount = d.columns.length;
    const colW = contentW / colCount;
    const rowH = 22;

    const drawTableHeader = () => {
      page.drawRectangle({
        x: MARGIN,
        y: y - rowH + 5,
        width: contentW,
        height: rowH,
        color: rgb(0.102, 0.098, 0.082),
      });
      d.columns.forEach((col, ci) => {
        const label = sanitizePdfText(col).slice(0, 28);
        page.drawText(label, {
          x: MARGIN + ci * colW + 6,
          y: y - 10,
          size: 8.5,
          font: fontBold,
          color: rgb(0.98, 0.976, 0.961),
        });
      });
      y -= rowH;
    };

    drawTableHeader();

    // Table Rows
    let subtotal = 0;
    d.rows.forEach((row, ri) => {
      if (y - rowH < MARGIN + 40) {
        page = pdfDoc.addPage([A4_W, A4_H]);
        y = A4_H - MARGIN;
        drawTableHeader();
      }

      if (ri % 2 === 1) {
        page.drawRectangle({
          x: MARGIN,
          y: y - rowH + 5,
          width: contentW,
          height: rowH,
          color: rgb(0.98, 0.976, 0.961),
        });
      }

      page.drawLine({
        start: { x: MARGIN, y: y - rowH + 5 },
        end: { x: A4_W - MARGIN, y: y - rowH + 5 },
        thickness: 0.5,
        color: rgb(0.898, 0.894, 0.875),
      });

      d.columns.forEach((_, ci) => {
        const rawCell = row[ci] ?? "";
        const cellText = sanitizePdfText(rawCell).slice(0, 32);
        page.drawText(cellText, {
          x: MARGIN + ci * colW + 6,
          y: y - 10,
          size: 8.5,
          font: fontRegular,
          color: rgb(0.12, 0.12, 0.11),
        });
      });

      if (d.amountColumnIndex >= 0 && d.amountColumnIndex < colCount) {
        const rawNum = String(row[d.amountColumnIndex] ?? "").replace(/[^\d.-]/g, "");
        const num = parseFloat(rawNum);
        if (Number.isFinite(num)) subtotal += num;
      }

      y -= rowH;
    });

    // Totals Block (if amount column selected)
    if (d.amountColumnIndex >= 0 && d.amountColumnIndex < colCount) {
      y -= 14;
      ensureSpace(64);
      const taxAmt = subtotal * (d.taxRatePct / 100);
      const grandTotal = subtotal + taxAmt;
      const sym = sanitizePdfText(d.currencySymbol);

      const rightBlockX = A4_W - MARGIN - 200;
      page.drawRectangle({
        x: rightBlockX,
        y: y - 54,
        width: 200,
        height: 60,
        color: rgb(0.98, 0.976, 0.961),
        borderColor: rgb(0.898, 0.894, 0.875),
        borderWidth: 0.75,
      });

      page.drawText(`Subtotal: ${sym}${subtotal.toFixed(2)}`, {
        x: rightBlockX + 10,
        y: y - 10,
        size: 9,
        font: fontRegular,
        color: rgb(0.25, 0.24, 0.22),
      });
      page.drawText(`Tax (${d.taxRatePct}%): ${sym}${taxAmt.toFixed(2)}`, {
        x: rightBlockX + 10,
        y: y - 26,
        size: 9,
        font: fontRegular,
        color: rgb(0.25, 0.24, 0.22),
      });
      page.drawText(`Total: ${sym}${grandTotal.toFixed(2)}`, {
        x: rightBlockX + 10,
        y: y - 44,
        size: 11,
        font: fontBold,
        color: rgb(0.851, 0.467, 0.341),
      });
      y -= 72;
    }

    // Notes
    if (d.notes.trim()) {
      y -= 10;
      ensureSpace(32);
      page.drawText("Notes:", {
        x: MARGIN,
        y,
        size: 8.5,
        font: fontBold,
        color: rgb(0.35, 0.34, 0.32),
      });
      y -= 13;
      const noteLines = sanitizePdfText(d.notes).split("\n");
      for (const nl of noteLines) {
        ensureSpace(13);
        page.drawText(nl.slice(0, 105), {
          x: MARGIN,
          y,
          size: 8.5,
          font: fontRegular,
          color: rgb(0.35, 0.34, 0.32),
        });
        y -= 12;
      }
    }

    const pdfBytes = await pdfDoc.save();
    const safeFile = d.title.replace(/[^a-zA-Z0-9_-]+/g, "_") || "custom_document";

    return new NextResponse(new Uint8Array(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${safeFile}.pdf"`,
      },
    });
  } catch (err) {
    console.error("[POST /api/pdf-builder] Error:", err);
    return NextResponse.json(
      { error: "Failed to generate custom PDF." },
      { status: 500 }
    );
  }
}
