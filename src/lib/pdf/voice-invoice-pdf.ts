import fs from "node:fs";
import path from "node:path";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import type { CreatedInvoice, Estimate } from "@/types/database";

const A4_W = 595.28;
const A4_H = 841.89;
const MARGIN = 40;

interface FontSet {
  latin: PDFFont;
  devanagari: PDFFont;
  kannada: PDFFont;
}

function loadFontBytes(filename: string): Uint8Array {
  const fontPath = path.join(process.cwd(), "public", "fonts", filename);
  return fs.readFileSync(fontPath);
}

/**
 * Splits a string into contiguous script runs so English, Hindi (Devanagari),
 * and Kannada characters each render with their proper Noto Sans font.
 */
function splitByScript(text: string): Array<{ text: string; script: keyof FontSet }> {
  const runs: Array<{ text: string; script: keyof FontSet }> = [];
  let current = "";
  let currentScript: keyof FontSet = "latin";

  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    let script: keyof FontSet = "latin";
    if (cp >= 0x0900 && cp <= 0x097f) {
      script = "devanagari";
    } else if (cp >= 0x0c80 && cp <= 0x0cff) {
      script = "kannada";
    }

    if (current && script !== currentScript) {
      runs.push({ text: current, script: currentScript });
      current = ch;
      currentScript = script;
    } else {
      current += ch;
      currentScript = script;
    }
  }
  if (current) {
    runs.push({ text: current, script: currentScript });
  }
  return runs;
}

function drawMultilingualText(
  page: PDFPage,
  fonts: FontSet,
  rawText: string,
  x: number,
  y: number,
  size: number,
  color = rgb(0.11, 0.1, 0.09)
) {
  const safe = String(rawText ?? "").replace(/\r/g, "");
  const runs = splitByScript(safe);
  let cursorX = x;

  for (const run of runs) {
    const font = fonts[run.script];
    try {
      page.drawText(run.text, { x: cursorX, y, size, font, color });
      cursorX += font.widthOfTextAtSize(run.text, size);
    } catch {
      // Fallback if a rare emoji/symbol is unsupported
      const ascii = run.text.replace(/[^\x20-\x7E]/g, " ");
      page.drawText(ascii, { x: cursorX, y, size, font: fonts.latin, color });
      cursorX += fonts.latin.widthOfTextAtSize(ascii, size);
    }
  }
}

function measureMultilingualWidth(
  fonts: FontSet,
  rawText: string,
  size: number
): number {
  const runs = splitByScript(String(rawText ?? ""));
  let total = 0;
  for (const run of runs) {
    try {
      total += fonts[run.script].widthOfTextAtSize(run.text, size);
    } catch {
      total += run.text.length * size * 0.5;
    }
  }
  return total;
}

function formatInr(amount: number): string {
  return `₹${Number(amount || 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export async function generateCreatedInvoicePdf(
  invoice: CreatedInvoice
): Promise<Buffer> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);
  pdfDoc.setTitle(`Invoice ${invoice.invoice_number}`);
  pdfDoc.setProducer("Folio Voice Invoice Generator");

  const fonts: FontSet = {
    latin: await pdfDoc.embedFont(loadFontBytes("NotoSans-Regular.ttf"), {
      subset: true,
    }),
    devanagari: await pdfDoc.embedFont(
      loadFontBytes("NotoSansDevanagari-Regular.ttf"),
      { subset: true }
    ),
    kannada: await pdfDoc.embedFont(
      loadFontBytes("NotoSansKannada-Regular.ttf"),
      { subset: true }
    ),
  };

  let page = pdfDoc.addPage([A4_W, A4_H]);
  let y = A4_H - MARGIN;
  const contentW = A4_W - MARGIN * 2;

  // Top Terracotta Bar
  page.drawRectangle({
    x: 0,
    y: A4_H - 8,
    width: A4_W,
    height: 8,
    color: rgb(0.851, 0.467, 0.341),
  });
  y -= 10;

  // Business Header
  const biz = invoice.business_snapshot ?? {
    business_name: "Folio Business",
    business_address: "",
    business_phone: "",
    business_gstin: null,
  };

  drawMultilingualText(
    page,
    fonts,
    biz.business_name || "My Business",
    MARGIN,
    y,
    18,
    rgb(0.102, 0.098, 0.082)
  );

  const invLabel = `${invoice.invoice_number}  (${invoice.status.toUpperCase()})`;
  const invW = measureMultilingualWidth(fonts, invLabel, 11);
  drawMultilingualText(
    page,
    fonts,
    invLabel,
    A4_W - MARGIN - invW,
    y + 2,
    11,
    rgb(0.851, 0.467, 0.341)
  );
  y -= 18;

  if (biz.business_address) {
    drawMultilingualText(
      page,
      fonts,
      biz.business_address,
      MARGIN,
      y,
      9,
      rgb(0.42, 0.41, 0.38)
    );
    y -= 13;
  }

  const bizContact = [
    biz.business_phone ? `Ph: ${biz.business_phone}` : null,
    biz.business_gstin ? `GSTIN: ${biz.business_gstin}` : null,
  ]
    .filter(Boolean)
    .join("   |   ");
  if (bizContact) {
    drawMultilingualText(
      page,
      fonts,
      bizContact,
      MARGIN,
      y,
      9,
      rgb(0.42, 0.41, 0.38)
    );
    y -= 15;
  }

  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: A4_W - MARGIN, y },
    thickness: 1,
    color: rgb(0.898, 0.894, 0.875),
  });
  y -= 18;

  // Bill To & Date
  drawMultilingualText(
    page,
    fonts,
    `Bill To: ${invoice.customer}`,
    MARGIN,
    y,
    11,
    rgb(0.102, 0.098, 0.082)
  );
  const dateText = `Date: ${invoice.invoice_date}`;
  const dateW = measureMultilingualWidth(fonts, dateText, 10);
  drawMultilingualText(
    page,
    fonts,
    dateText,
    A4_W - MARGIN - dateW,
    y,
    10,
    rgb(0.35, 0.34, 0.32)
  );
  y -= 15;

  if (invoice.customer_phone) {
    drawMultilingualText(
      page,
      fonts,
      `Phone: ${invoice.customer_phone}`,
      MARGIN,
      y,
      9.5,
      rgb(0.42, 0.41, 0.38)
    );
    y -= 18;
  } else {
    y -= 8;
  }

  // Table Header
  const rowH = 24;
  const colWidths = [contentW * 0.48, contentW * 0.14, contentW * 0.18, contentW * 0.2];
  const drawHeader = () => {
    page.drawRectangle({
      x: MARGIN,
      y: y - rowH + 6,
      width: contentW,
      height: rowH,
      color: rgb(0.102, 0.098, 0.082),
    });
    const headers = ["Item", "Qty", "Rate", "Amount"];
    let cx = MARGIN;
    headers.forEach((h, i) => {
      drawMultilingualText(page, fonts, h, cx + 8, y - 10, 9, rgb(0.98, 0.98, 0.96));
      cx += colWidths[i];
    });
    y -= rowH;
  };

  drawHeader();

  // Line Items
  for (let i = 0; i < invoice.items.length; i++) {
    const item = invoice.items[i];
    if (y - rowH < MARGIN + 80) {
      page = pdfDoc.addPage([A4_W, A4_H]);
      y = A4_H - MARGIN;
      drawHeader();
    }

    if (i % 2 === 1) {
      page.drawRectangle({
        x: MARGIN,
        y: y - rowH + 6,
        width: contentW,
        height: rowH,
        color: rgb(0.98, 0.976, 0.961),
      });
    }

    page.drawLine({
      start: { x: MARGIN, y: y - rowH + 6 },
      end: { x: A4_W - MARGIN, y: y - rowH + 6 },
      thickness: 0.5,
      color: rgb(0.898, 0.894, 0.875),
    });

    let cx = MARGIN;
    drawMultilingualText(page, fonts, item.name.slice(0, 48), cx + 8, y - 10, 9.5);
    cx += colWidths[0];
    drawMultilingualText(page, fonts, String(item.qty), cx + 8, y - 10, 9.5);
    cx += colWidths[1];
    drawMultilingualText(page, fonts, formatInr(item.unit_price), cx + 8, y - 10, 9.5);
    cx += colWidths[2];
    drawMultilingualText(page, fonts, formatInr(item.line_total), cx + 8, y - 10, 9.5);

    y -= rowH;
  }

  // Totals Box
  y -= 18;
  const boxW = 220;
  const boxX = A4_W - MARGIN - boxW;
  page.drawRectangle({
    x: boxX,
    y: y - 58,
    width: boxW,
    height: 64,
    color: rgb(0.98, 0.976, 0.961),
    borderColor: rgb(0.898, 0.894, 0.875),
    borderWidth: 0.75,
  });

  drawMultilingualText(
    page,
    fonts,
    `Subtotal: ${formatInr(invoice.subtotal)}`,
    boxX + 12,
    y - 10,
    9.5
  );
  drawMultilingualText(
    page,
    fonts,
    `GST (${invoice.gst_percent}%): ${formatInr(invoice.gst_amount)}`,
    boxX + 12,
    y - 26,
    9.5
  );
  drawMultilingualText(
    page,
    fonts,
    `Total: ${formatInr(invoice.total_amount)}`,
    boxX + 12,
    y - 46,
    12,
    rgb(0.851, 0.467, 0.341)
  );

  y -= 82;
  if (invoice.notes) {
    drawMultilingualText(
      page,
      fonts,
      `Notes: ${invoice.notes}`,
      MARGIN,
      y,
      9,
      rgb(0.4, 0.39, 0.36)
    );
  }

  const saved = await pdfDoc.save();
  return Buffer.from(saved);
}

/**
 * Generates an Estimation Bill / Quotation PDF using the same multilingual
 * NotoSans renderer (Latin + Devanagari + Kannada).
 */
export async function generateEstimatePdf(estimate: Estimate): Promise<Buffer> {
  const validNote = estimate.valid_until
    ? `Valid Until: ${estimate.valid_until}${estimate.notes ? `  |  ${estimate.notes}` : ""}`
    : estimate.notes;

  const synthetic: CreatedInvoice = {
    id: estimate.id,
    user_id: estimate.user_id,
    invoice_number: `ESTIMATE ${estimate.estimate_number}`,
    invoice_date: estimate.estimate_date,
    customer: estimate.customer,
    customer_phone: estimate.customer_phone,
    items: estimate.items,
    subtotal: estimate.subtotal,
    gst_percent: estimate.gst_percent,
    gst_amount: estimate.gst_amount,
    total_amount: estimate.total_amount,
    notes: validNote
      ? `${validNote} (Non-binding estimation bill)`
      : "Non-binding estimation bill",
    status: estimate.status === "converted" ? "paid" : "unpaid",
    transcript: null,
    business_snapshot: estimate.business_snapshot,
    created_at: estimate.created_at,
    updated_at: estimate.updated_at,
  };

  return generateCreatedInvoicePdf(synthetic);
}
