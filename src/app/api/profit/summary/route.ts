import fs from "node:fs";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import * as XLSX from "xlsx";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { requireApiAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  computePartyBalancePaise,
  formatPaise,
  paiseToRupees,
  rupeesToPaise,
} from "@/lib/ledger-calc";
import {
  computeProfitSummary,
  resolveProfitDateRange,
  type ProfitRangePreset,
} from "@/lib/profit-calc";
import type {
  BusinessExpense,
  CapitalTransaction,
  CreatedInvoice,
  LedgerEntry,
  LedgerParty,
} from "@/types/database";

export const runtime = "nodejs";

function drawLine(
  page: PDFPage,
  font: PDFFont,
  text: string,
  x: number,
  y: number,
  size: number,
  color = rgb(0.11, 0.1, 0.09)
) {
  const safe = String(text ?? "").replace(/[^\x20-\x7E\u0900-\u097F\u0C80-\u0CFF₹]/g, " ");
  page.drawText(safe, { x, y, size, font, color });
}

export async function GET(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const preset = (request.nextUrl.searchParams.get("range") || "fy") as ProfitRangePreset;
  const customStart = request.nextUrl.searchParams.get("start");
  const customEnd = request.nextUrl.searchParams.get("end");
  const exportFormat = request.nextUrl.searchParams.get("export");

  const { startDate, endDate } = resolveProfitDateRange(
    preset,
    customStart,
    customEnd
  );

  const supabase = await createServerSupabaseClient();
  const [capRes, expRes, invRes, partiesRes, entriesRes] = await Promise.all([
    supabase
      .from("capital_transactions")
      .select("tx_type, amount_paise, entry_date")
      .eq("user_id", context.userId),
    supabase
      .from("business_expenses")
      .select("category, amount_paise, entry_date")
      .eq("user_id", context.userId),
    supabase
      .from("created_invoices")
      .select("invoice_number, invoice_date, subtotal, total_amount, status, items")
      .eq("user_id", context.userId),
    supabase
      .from("ledger_parties")
      .select("id, opening_balance_paise, opening_direction")
      .eq("user_id", context.userId)
      .eq("is_archived", false),
    supabase
      .from("ledger_entries")
      .select("party_id, direction, amount_paise, status")
      .eq("user_id", context.userId),
  ]);

  if (
    capRes.error?.message?.includes("capital_transactions") ||
    expRes.error?.message?.includes("business_expenses")
  ) {
    return NextResponse.json({ needsMigration: true });
  }

  const capitalTransactions = (capRes.data ?? []) as Array<
    Pick<CapitalTransaction, "tx_type" | "amount_paise" | "entry_date">
  >;
  const expenses = (expRes.data ?? []) as Array<
    Pick<BusinessExpense, "category" | "amount_paise" | "entry_date">
  >;
  const invoices = (invRes.data ?? []) as Array<
    Pick<
      CreatedInvoice,
      "invoice_number" | "invoice_date" | "subtotal" | "total_amount" | "status" | "items"
    >
  >;

  const summary = computeProfitSummary({
    capitalTransactions,
    invoices,
    expenses,
    startDate,
    endDate,
  });

  // Money yet to be collected: prefer live ledger receivables if ledger tables exist,
  // otherwise fallback to unpaid created_invoices.
  let toCollectPaise = 0;
  if (!partiesRes.error && !entriesRes.error && (partiesRes.data?.length ?? 0) > 0) {
    const entriesByParty = new Map<
      string,
      Array<Pick<LedgerEntry, "direction" | "amount_paise" | "status">>
    >();
    for (const e of entriesRes.data ?? []) {
      const arr = entriesByParty.get(e.party_id) ?? [];
      arr.push(e as Pick<LedgerEntry, "direction" | "amount_paise" | "status">);
      entriesByParty.set(e.party_id, arr);
    }
    for (const p of (partiesRes.data ?? []) as Array<
      Pick<LedgerParty, "id" | "opening_balance_paise" | "opening_direction">
    >) {
      const { balancePaise } = computePartyBalancePaise(
        p,
        entriesByParty.get(p.id) ?? []
      );
      if (balancePaise > 0) toCollectPaise += balancePaise;
    }
  } else {
    for (const inv of invoices) {
      if (inv.status !== "paid") {
        toCollectPaise += rupeesToPaise(Number(inv.total_amount || 0));
      }
    }
  }

  // Excel Export
  if (exportFormat === "excel" || exportFormat === "xlsx") {
    const wb = XLSX.utils.book_new();
    const kpiSheet = XLSX.utils.json_to_sheet([
      { Metric: "Total Invested (INR)", Value: paiseToRupees(summary.totalInvestedPaise) },
      { Metric: "Total Withdrawn (INR)", Value: paiseToRupees(summary.totalWithdrawnPaise) },
      { Metric: "Net Invested (INR)", Value: paiseToRupees(summary.netInvestedPaise) },
      { Metric: "Revenue excl. GST (INR)", Value: paiseToRupees(summary.revenuePaise) },
      { Metric: "Cost of Goods Sold (INR)", Value: paiseToRupees(summary.cogsPaise) },
      { Metric: "Gross Profit (INR)", Value: paiseToRupees(summary.grossProfitPaise) },
      { Metric: "Operating Expenses (INR)", Value: paiseToRupees(summary.expensesPaise) },
      { Metric: "Net Profit (INR)", Value: paiseToRupees(summary.netProfitPaise) },
      { Metric: "Net Margin (%)", Value: summary.netMarginPercent },
      { Metric: "ROI (%)", Value: summary.roiPercent },
      { Metric: "Money Yet to Collect (INR)", Value: paiseToRupees(toCollectPaise) },
    ]);
    const monthSheet = XLSX.utils.json_to_sheet(
      summary.monthlySeries.map((m) => ({
        Month: m.month,
        "Revenue (INR)": paiseToRupees(m.revenuePaise),
        "COGS (INR)": paiseToRupees(m.cogsPaise),
        "Expenses (INR)": paiseToRupees(m.expensesPaise),
        "Net Profit (INR)": paiseToRupees(m.netProfitPaise),
      }))
    );
    const expSheet = XLSX.utils.json_to_sheet(
      summary.expensesByCategory.map((c) => ({
        Category: c.category,
        "Amount (INR)": paiseToRupees(c.totalPaise),
      }))
    );
    XLSX.utils.book_append_sheet(wb, kpiSheet, "Profit & ROI");
    XLSX.utils.book_append_sheet(wb, monthSheet, "Monthly Trend");
    XLSX.utils.book_append_sheet(wb, expSheet, "Expenses");

    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="folio_profit_report_${new Date().toISOString().slice(0, 10)}.xlsx"`,
      },
    });
  }

  // PDF Export
  if (exportFormat === "pdf") {
    const pdfDoc = await PDFDocument.create();
    pdfDoc.registerFontkit(fontkit);
    const fontPath = path.join(process.cwd(), "public", "fonts", "NotoSans-Regular.ttf");
    const font = await pdfDoc.embedFont(fs.readFileSync(fontPath));

    const page = pdfDoc.addPage([595.28, 841.89]);
    let y = 790;
    const M = 44;

    drawLine(
      page,
      font,
      `${context.profile.business_name || "Folio"} — Profit & Investment Statement`,
      M,
      y,
      15
    );
    y -= 20;
    drawLine(
      page,
      font,
      `Period: ${startDate || "All"} to ${endDate || "Present"}`,
      M,
      y,
      10,
      rgb(0.4, 0.39, 0.36)
    );
    y -= 28;

    const lines: Array<[string, string]> = [
      ["Total Invested", formatPaise(summary.totalInvestedPaise)],
      ["Total Withdrawn / Loan Principal Repaid", formatPaise(summary.totalWithdrawnPaise)],
      ["Net Invested", formatPaise(summary.netInvestedPaise)],
      ["Revenue (excl. GST)", formatPaise(summary.revenuePaise)],
      ["Cost of Goods Sold (COGS)", formatPaise(summary.cogsPaise)],
      ["Gross Profit", formatPaise(summary.grossProfitPaise)],
      ["Operating Expenses", formatPaise(summary.expensesPaise)],
      ["Net Profit", formatPaise(summary.netProfitPaise)],
      ["Net Margin", `${summary.netMarginPercent.toFixed(2)}%`],
      ["ROI (Period Net Profit / Total Invested)", `${summary.roiPercent.toFixed(2)}%`],
      ["Cumulative Investment Recovered", `${summary.recoveryPercent.toFixed(2)}%`],
      ["Money Yet to Be Collected", formatPaise(toCollectPaise)],
    ];

    for (const [label, val] of lines) {
      drawLine(page, font, label, M, y, 10.5);
      drawLine(page, font, val, 390, y, 10.5);
      y -= 20;
    }

    if (summary.expensesByCategory.length > 0) {
      y -= 14;
      drawLine(page, font, "Expenses by Category", M, y, 12);
      y -= 18;
      for (const c of summary.expensesByCategory) {
        drawLine(page, font, c.category, M, y, 10);
        drawLine(page, font, formatPaise(c.totalPaise), 390, y, 10);
        y -= 16;
      }
    }

    const pdfBytes = await pdfDoc.save();
    return new NextResponse(new Uint8Array(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="folio_profit_report_${new Date().toISOString().slice(0, 10)}.pdf"`,
      },
    });
  }

  return NextResponse.json({
    range: { preset, startDate, endDate },
    summary,
    toCollectPaise,
  });
}
