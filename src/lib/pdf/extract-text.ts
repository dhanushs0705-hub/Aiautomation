import mammoth from "mammoth";
import * as XLSX from "xlsx";

/**
 * Extracts raw plain text from non-image documents (.pdf, .docx, .xlsx, .txt)
 * for archival PDF rendering, full-text indexing, and LLM context.
 */
export async function extractTextFromDocument(
  buffer: Buffer,
  mimeType: string,
  filename: string
): Promise<string> {
  const lowerName = filename.toLowerCase();
  const lowerMime = mimeType.toLowerCase();

  try {
    if (lowerMime === "text/plain" || lowerName.endsWith(".txt")) {
      return buffer.toString("utf8").trim();
    }

    if (
      lowerMime.includes("wordprocessingml") ||
      lowerName.endsWith(".docx")
    ) {
      const result = await mammoth.extractRawText({ buffer });
      return result.value.trim();
    }

    if (
      lowerMime.includes("spreadsheetml") ||
      lowerMime.includes("ms-excel") ||
      lowerName.endsWith(".xlsx") ||
      lowerName.endsWith(".xls")
    ) {
      const workbook = XLSX.read(buffer, { type: "buffer" });
      const parts: string[] = [];
      for (const sheetName of workbook.SheetNames) {
        const sheet = workbook.Sheets[sheetName];
        if (!sheet) continue;
        const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
        if (csv.trim()) {
          parts.push(`--- Sheet: ${sheetName} ---\n${csv.trim()}`);
        }
      }
      return parts.join("\n\n").trim();
    }

    if (lowerMime === "application/pdf" || lowerName.endsWith(".pdf")) {
      // Dynamic require keeps pdf-parse from loading its test fixture on import
      const pdfParseModule = await import("pdf-parse/lib/pdf-parse.js");
      const pdfParse = pdfParseModule.default ?? pdfParseModule;
      const parsed = await pdfParse(buffer);
      return (parsed.text ?? "").trim();
    }
  } catch (err) {
    console.warn(`[extractTextFromDocument] Partial failure for ${filename}:`, err);
  }

  return "";
}
