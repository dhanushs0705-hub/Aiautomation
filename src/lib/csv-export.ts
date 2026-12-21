import * as XLSX from "xlsx";
import type { Invoice } from "@/types/database";

function formatInvoiceRow(inv: Invoice) {
  return {
    "Invoice ID": inv.id,
    "Invoice Date": inv.invoice_date,
    Vendor: inv.vendor_name,
    "Invoice Number": inv.invoice_number ?? "",
    Category: inv.category,
    Currency: inv.currency,
    Subtotal: Number(inv.subtotal),
    "Tax Amount": Number(inv.tax_amount),
    "Total Amount": Number(inv.total_amount),
    Source: inv.source === "whatsapp" ? "WhatsApp" : "Web Upload",
    "Confidence (%)": Math.round((Number(inv.confidence_score) || 0) * 100),
    "File Size (Bytes)": inv.file_size_bytes,
    "Original Filename": inv.original_filename,
    Summary: inv.executive_summary,
    "Line Items": (inv.line_items ?? [])
      .map((item) => `${item.description} (${item.qty} x ${item.unit_price} = ${item.total})`)
      .join(" | "),
    "Uploaded At": inv.created_at,
  };
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateInvoicesCsv(invoices: Invoice[]): string {
  const rows = invoices.map(formatInvoiceRow);
  if (rows.length === 0) {
    return "Invoice ID,Invoice Date,Vendor,Invoice Number,Category,Currency,Subtotal,Tax Amount,Total Amount,Source,Summary\n";
  }
  const headers = Object.keys(rows[0]);
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) =>
      headers
        .map((h) => escapeCsvCell((row as Record<string, unknown>)[h]))
        .join(",")
    ),
  ];
  return lines.join("\r\n");
}

export function generateInvoicesXlsxBuffer(invoices: Invoice[]): Buffer {
  const rows = invoices.map(formatInvoiceRow);
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.json_to_sheet(rows);

  // Set sensible column widths
  sheet["!cols"] = [
    { wch: 36 },
    { wch: 13 },
    { wch: 24 },
    { wch: 18 },
    { wch: 22 },
    { wch: 10 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 16 },
    { wch: 28 },
    { wch: 48 },
    { wch: 48 },
    { wch: 24 },
  ];

  XLSX.utils.book_append_sheet(workbook, sheet, "Invoices");
  const out = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  return Buffer.from(out);
}
