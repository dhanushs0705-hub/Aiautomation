import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN = 40;

/**
 * Strips non-WinAnsi glyphs so pdf-lib's StandardFonts never throw on emojis,
 * Indian Rupee symbols (₹ -> Rs.), or smart typography from WhatsApp messages.
 */
function sanitizeForPdfFont(input: string): string {
  return input
    .replace(/\u20B9/g, "Rs. ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ")
    .replace(/\r/g, "")
    .replace(/[^\x09\x0A\x20-\x7E\xA1-\xFF]/g, " ");
}

function wrapText(
  text: string,
  maxWidth: number,
  font: { widthOfTextAtSize: (t: string, s: number) => number },
  fontSize: number
): string[] {
  const clean = sanitizeForPdfFont(text);
  const paragraphs = clean.split("\n");
  const lines: string[] = [];

  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push("");
      continue;
    }
    const words = para.split(/\s+/);
    let current = "";
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        // Break extra-long single tokens (e.g., URLs, hashes)
        if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
          let chunk = "";
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, fontSize) > maxWidth) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

/**
 * Converts a WebP image to a clean PDF via canvas-free fallback check.
 * Note: pdf-lib natively embeds JPEG and PNG. For WebP screenshots (common from
 * WhatsApp Web), we check magic bytes — many "webp" files are actually JPEGs/PNGs;
 * otherwise we embed a formatted archival sheet referencing the raw upload or
 * convert if `sharp` is available in runtime.
 */
async function tryEmbedImage(
  pdfDoc: PDFDocument,
  buffer: Buffer,
  mimeType: string
) {
  const isJpegMagic = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPngMagic =
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;

  if (isJpegMagic || mimeType === "image/jpeg" || mimeType === "image/jpg") {
    try {
      return await pdfDoc.embedJpg(buffer);
    } catch {
      return await pdfDoc.embedPng(buffer);
    }
  }

  if (isPngMagic || mimeType === "image/png") {
    try {
      return await pdfDoc.embedPng(buffer);
    } catch {
      return await pdfDoc.embedJpg(buffer);
    }
  }

  // Handle true WebP: attempt optional runtime sharp conversion if installed, else return null
  if (mimeType === "image/webp") {
    try {
      // eslint-disable-next-line @typescript-eslint/no-implied-eval
      const dynamicImport = new Function("m", "return import(m)");
      const sharpMod = await dynamicImport("sharp");
      const pngBuffer: Buffer = await sharpMod.default(buffer).png().toBuffer();
      return await pdfDoc.embedPng(pngBuffer);
    } catch {
      return null;
    }
  }

  return null;
}

export interface NormalizePdfOptions {
  buffer: Buffer;
  mimeType: string;
  filename: string;
  extractedText?: string;
  metadata?: {
    vendor?: string;
    invoiceNumber?: string | null;
    date?: string;
    total?: string;
    category?: string;
    summary?: string;
    source?: "web_upload" | "whatsapp";
  };
}

/**
 * Universal Invoice PDF Normalizer:
 * - Images (.jpg, .jpeg, .png, .webp) -> centered A4 archival PDF with subtle Folio footer
 * - Documents (.docx, .xlsx, .txt) -> clean formatted multi-page A4 summary + raw text sheet
 * - PDFs (.pdf) -> optimized & preserved (re-saved with pdf-lib object streams)
 */
export async function normalizeToArchivalPdf(
  opts: NormalizePdfOptions
): Promise<Buffer> {
  const { buffer, mimeType, filename, extractedText = "", metadata } = opts;
  const lowerMime = mimeType.toLowerCase();
  const lowerName = filename.toLowerCase();

  // Case 1: Already a PDF — preserve & optimize with clean metadata
  if (lowerMime === "application/pdf" || lowerName.endsWith(".pdf")) {
    try {
      const pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
      pdfDoc.setTitle(sanitizeForPdfFont(filename));
      pdfDoc.setProducer("Folio Archival PDF Engine");
      pdfDoc.setCreator("Folio");
      const saved = await pdfDoc.save({ useObjectStreams: true });
      return Buffer.from(saved);
    } catch {
      // Fallback: return original PDF buffer if structure is non-standard
      return buffer;
    }
  }

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(sanitizeForPdfFont(filename));
  pdfDoc.setProducer("Folio Archival PDF Engine");
  pdfDoc.setCreator("Folio");

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  // Case 2: Image upload (.jpg, .jpeg, .png, .webp)
  if (
    lowerMime.startsWith("image/") ||
    /\.(jpg|jpeg|png|webp)$/i.test(lowerName)
  ) {
    const embedded = await tryEmbedImage(pdfDoc, buffer, lowerMime);
    if (embedded) {
      const page = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
      // Warm alabaster background band
      page.drawRectangle({
        x: 0,
        y: 0,
        width: A4_WIDTH,
        height: A4_HEIGHT,
        color: rgb(0.985, 0.982, 0.968),
      });

      // Top metadata hairline header
      page.drawRectangle({
        x: MARGIN,
        y: A4_HEIGHT - 34,
        width: A4_WIDTH - MARGIN * 2,
        height: 0.75,
        color: rgb(0.898, 0.894, 0.875),
      });
      page.drawText("FOLIO ARCHIVAL RECEIPT", {
        x: MARGIN,
        y: A4_HEIGHT - 27,
        size: 7.5,
        font: fontBold,
        color: rgb(0.851, 0.467, 0.341), // #D97757 terracotta
      });
      const rightHeader = sanitizeForPdfFont(
        `${filename.slice(0, 48)}  |  ${new Date().toISOString().slice(0, 10)}`
      );
      const rw = fontMono.widthOfTextAtSize(rightHeader, 7);
      page.drawText(rightHeader, {
        x: A4_WIDTH - MARGIN - rw,
        y: A4_HEIGHT - 27,
        size: 7,
        font: fontMono,
        color: rgb(0.45, 0.44, 0.42),
      });

      // Fit image inside printable area while preserving aspect ratio
      const maxImgW = A4_WIDTH - MARGIN * 2;
      const maxImgH = A4_HEIGHT - 110;
      const dims = embedded.scale(1);
      const ratio = Math.min(maxImgW / dims.width, maxImgH / dims.height, 1.5);
      const drawW = dims.width * ratio;
      const drawH = dims.height * ratio;
      const x = (A4_WIDTH - drawW) / 2;
      const y = (A4_HEIGHT - 44 - drawH) / 2;

      // Subtle card border behind image
      page.drawRectangle({
        x: x - 6,
        y: y - 6,
        width: drawW + 12,
        height: drawH + 12,
        color: rgb(1, 1, 1),
        borderColor: rgb(0.898, 0.894, 0.875),
        borderWidth: 0.75,
      });

      page.drawImage(embedded, { x, y, width: drawW, height: drawH });

      // Footer
      const footerNote = sanitizeForPdfFont(
        `Source: ${metadata?.source === "whatsapp" ? "WhatsApp" : "Web Upload"}  •  Archived as standardized A4 PDF by Folio`
      );
      page.drawText(footerNote, {
        x: MARGIN,
        y: 20,
        size: 7.5,
        font: fontRegular,
        color: rgb(0.55, 0.54, 0.51),
      });

      const saved = await pdfDoc.save({ useObjectStreams: true });
      return Buffer.from(saved);
    }
  }

  // Case 3: Text / DOCX / XLSX / fallback WebP rendered as a structured A4 PDF
  let page = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
  let cursorY = A4_HEIGHT - MARGIN;
  const contentWidth = A4_WIDTH - MARGIN * 2;

  const ensureSpace = (needed: number) => {
    if (cursorY - needed < MARGIN + 24) {
      page = pdfDoc.addPage([A4_WIDTH, A4_HEIGHT]);
      cursorY = A4_HEIGHT - MARGIN;
    }
  };

  // Accent brand bar
  page.drawRectangle({
    x: 0,
    y: A4_HEIGHT - 8,
    width: A4_WIDTH,
    height: 8,
    color: rgb(0.851, 0.467, 0.341), // #D97757
  });

  cursorY -= 8;
  page.drawText("FOLIO  •  ARCHIVAL INVOICE RECORD", {
    x: MARGIN,
    y: cursorY,
    size: 8.5,
    font: fontBold,
    color: rgb(0.851, 0.467, 0.341),
  });
  cursorY -= 20;

  page.drawText(sanitizeForPdfFont(metadata?.vendor || filename), {
    x: MARGIN,
    y: cursorY,
    size: 16,
    font: fontBold,
    color: rgb(0.11, 0.11, 0.1),
  });
  cursorY -= 16;

  page.drawText(
    sanitizeForPdfFont(
      `Original file: ${filename}  |  Type: ${mimeType}  |  Ingested: ${new Date().toISOString().slice(0, 10)}`
    ),
    {
      x: MARGIN,
      y: cursorY,
      size: 8.5,
      font: fontMono,
      color: rgb(0.45, 0.44, 0.42),
    }
  );
  cursorY -= 14;

  // Divider
  page.drawLine({
    start: { x: MARGIN, y: cursorY },
    end: { x: A4_WIDTH - MARGIN, y: cursorY },
    thickness: 1,
    color: rgb(0.898, 0.894, 0.875),
  });
  cursorY -= 20;

  // Summary box if metadata provided
  if (metadata && (metadata.total || metadata.summary || metadata.category)) {
    const summaryLines = metadata.summary
      ? wrapText(metadata.summary, contentWidth - 24, fontRegular, 9.5)
      : [];
    const boxHeight = Math.max(76, 54 + summaryLines.length * 13);

    page.drawRectangle({
      x: MARGIN,
      y: cursorY - boxHeight,
      width: contentWidth,
      height: boxHeight,
      color: rgb(0.98, 0.976, 0.961),
      borderColor: rgb(0.898, 0.894, 0.875),
      borderWidth: 1,
    });

    let innerY = cursorY - 18;
    const metaLine = [
      metadata.date ? `Date: ${metadata.date}` : null,
      metadata.invoiceNumber ? `Inv#: ${metadata.invoiceNumber}` : null,
      metadata.category ? `Category: ${metadata.category}` : null,
      metadata.total ? `Total: ${metadata.total}` : null,
    ]
      .filter(Boolean)
      .join("   |   ");

    page.drawText(sanitizeForPdfFont(metaLine), {
      x: MARGIN + 12,
      y: innerY,
      size: 8.5,
      font: fontBold,
      color: rgb(0.18, 0.17, 0.16),
    });
    innerY -= 16;

    for (const line of summaryLines) {
      page.drawText(line, {
        x: MARGIN + 12,
        y: innerY,
        size: 9.5,
        font: fontRegular,
        color: rgb(0.28, 0.27, 0.25),
      });
      innerY -= 13;
    }

    cursorY -= boxHeight + 22;
  }

  // Raw Extracted Content Section
  page.drawText("NORMALIZED DOCUMENT CONTENT", {
    x: MARGIN,
    y: cursorY,
    size: 8.5,
    font: fontBold,
    color: rgb(0.45, 0.44, 0.42),
  });
  cursorY -= 16;

  const bodyText =
    extractedText.trim() ||
    `Binary asset "${filename}" (${mimeType}) was archived by Folio without extractable plain text. Size: ${buffer.byteLength} bytes.`;
  const wrappedLines = wrapText(bodyText, contentWidth, fontMono, 8.2);

  for (const line of wrappedLines) {
    ensureSpace(12);
    if (line) {
      page.drawText(line, {
        x: MARGIN,
        y: cursorY,
        size: 8.2,
        font: fontMono,
        color: rgb(0.16, 0.16, 0.15),
      });
    }
    cursorY -= 11.5;
  }

  // Stamp page numbers
  const pages = pdfDoc.getPages();
  pages.forEach((p, idx) => {
    const label = `Page ${idx + 1} of ${pages.length}`;
    p.drawText(label, {
      x: A4_WIDTH - MARGIN - fontMono.widthOfTextAtSize(label, 7.5),
      y: 18,
      size: 7.5,
      font: fontMono,
      color: rgb(0.55, 0.54, 0.51),
    });
  });

  const saved = await pdfDoc.save({ useObjectStreams: true });
  return Buffer.from(saved);
}
