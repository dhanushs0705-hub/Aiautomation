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
  getOverdueDays,
  paiseToRupees,
  rupeesToPaise,
} from "@/lib/ledger-calc";
import type { LedgerEntry, LedgerParty } from "@/types/database";

export const runtime = "nodejs";

function splitByScript(text: string): Array<{ text: string; script: "latin" | "devanagari" | "kannada" }> {
  const runs: Array<{ text: string; script: "latin" | "devanagari" | "kannada" }> = [];
  let cur = "";
  let curScript: "latin" | "devanagari" | "kannada" = "latin";
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    const s =
      cp >= 0x0900 && cp <= 0x097f
        ? "devanagari"
        : cp >= 0x0c80 && cp <= 0x0cff
          ? "kannada"
          : "latin";
    if (cur && s !== curScript) {
      runs.push({ text: cur, script: curScript });
      cur = ch;
      curScript = s;
    } else {
      cur += ch;
      curScript = s;
    }
  }
  if (cur) runs.push({ text: cur, script: curScript });
  return runs;
}

function drawTextMulti(
  page: PDFPage,
  fonts: { latin: PDFFont; devanagari: PDFFont; kannada: PDFFont },
  text: string,
  x: number,
  y: number,
  size: number,
  color = rgb(0.11, 0.1, 0.09)
) {
  let cx = x;
  for (const run of splitByScript(String(text ?? "").replace(/\r/g, ""))) {
    const font = fonts[run.script];
    try {
      page.drawText(run.text, { x: cx, y, size, font, color });
      cx += font.widthOfTextAtSize(run.text, size);
    } catch {
      const ascii = run.text.replace(/[^\x20-\x7E]/g, " ");
      page.drawText(ascii, { x: cx, y, size, font: fonts.latin, color });
      cx += fonts.latin.widthOfTextAtSize(ascii, size);
    }
  }
}

export async function GET(request: NextRequest) {
  const { context, response } = await requireApiAuth();
  if (response) return response;

  const sp = request.nextUrl.searchParams;
  const startDate = (sp.get("startDate") || "").trim();
  const endDate = (sp.get("endDate") || "").trim();
  const partyId = (sp.get("partyId") || "").trim();
  const exportFormat = (sp.get("export") || "").toLowerCase();

  const supabase = await createServerSupabaseClient();
  const [partiesRes, entriesRes, billsRes] = await Promise.all([
    supabase
      .from("ledger_parties")
      .select("*")
      .eq("user_id", context.userId)
      .eq("is_archived", false)
      .order("name"),
    supabase
      .from("ledger_entries")
      .select("*")
      .eq("user_id", context.userId)
      .eq("status", "active")
      .order("entry_date", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("invoices")
      .select("id, vendor_name, invoice_date, total_amount, category")
      .eq("user_id", context.userId),
  ]);

  const parties = (partiesRes.data ?? []) as LedgerParty[];
  const allEntries = (entriesRes.data ?? []) as LedgerEntry[];
  const partyMap = new Map(parties.map((p) => [p.id, p]));

  const filteredEntries = allEntries.filter((e) => {
    if (partyId && e.party_id !== partyId) return false;
    if (startDate && e.entry_date < startDate) return false;
    if (endDate && e.entry_date > endDate) return false;
    return true;
  });

  // Cashbook (cash/upi/bank movements, excluding pure credit charges)
  const cashByDate = new Map<string, { cashInPaise: number; cashOutPaise: number }>();
  let totalCashInPaise = 0;
  let totalCashOutPaise = 0;

  for (const e of filteredEntries) {
    if (e.payment_mode === "credit") continue;
    const d = e.entry_date;
    const cur = cashByDate.get(d) ?? { cashInPaise: 0, cashOutPaise: 0 };
    if (e.direction === "you_got") {
      cur.cashInPaise += Number(e.amount_paise);
      totalCashInPaise += Number(e.amount_paise);
    } else {
      cur.cashOutPaise += Number(e.amount_paise);
      totalCashOutPaise += Number(e.amount_paise);
    }
    cashByDate.set(d, cur);
  }

  let runningCash = 0;
  const dailyCashbook = Array.from(cashByDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, stats]) => {
      runningCash += stats.cashInPaise - stats.cashOutPaise;
      return {
        date,
        cashInPaise: stats.cashInPaise,
        cashOutPaise: stats.cashOutPaise,
        closingBalancePaise: runningCash,
      };
    });

  // Expenses by category from uploaded bills
  const expenseByCategory = new Map<string, number>();
  for (const b of billsRes.data ?? []) {
    if (startDate && b.invoice_date < startDate) continue;
    if (endDate && b.invoice_date > endDate) continue;
    const paise = rupeesToPaise(Number(b.total_amount || 0));
    expenseByCategory.set(
      b.category,
      (expenseByCategory.get(b.category) ?? 0) + paise
    );
  }

  // Overdue aging buckets
  const aging = {
    currentPaise: 0,
    days1to30Paise: 0,
    days31to60Paise: 0,
    days60PlusPaise: 0,
  };
  const entriesByParty = new Map<string, LedgerEntry[]>();
  for (const e of allEntries) {
    const arr = entriesByParty.get(e.party_id) ?? [];
    arr.push(e);
    entriesByParty.set(e.party_id, arr);
  }

  const partyBalances = parties.map((p) => {
    const { balancePaise } = computePartyBalancePaise(
      p,
      entriesByParty.get(p.id) ?? []
    );
    const overdueDays = getOverdueDays(p.due_date, balancePaise);
    if (balancePaise > 0) {
      if (overdueDays === 0) aging.currentPaise += balancePaise;
      else if (overdueDays <= 30) aging.days1to30Paise += balancePaise;
      else if (overdueDays <= 60) aging.days31to60Paise += balancePaise;
      else aging.days60PlusPaise += balancePaise;
    }
    return {
      id: p.id,
      name: p.name,
      type: p.type,
      phone: p.phone,
      due_date: p.due_date,
      overdue_days: overdueDays,
      balance_paise: balancePaise,
    };
  });

  // Excel Export
  if (exportFormat === "excel" || exportFormat === "xlsx") {
    const wb = XLSX.utils.book_new();
    const stmtSheet = XLSX.utils.json_to_sheet(
      filteredEntries.map((e) => ({
        Date: e.entry_date,
        Party: partyMap.get(e.party_id)?.name ?? "Unknown",
        Direction: e.direction === "you_gave" ? "You Gave" : "You Got",
        Mode: e.payment_mode.toUpperCase(),
        "Amount (INR)": paiseToRupees(Number(e.amount_paise)),
        Note: e.note ?? "",
      }))
    );
    const partySheet = XLSX.utils.json_to_sheet(
      partyBalances.map((p) => ({
        Party: p.name,
        Type: p.type,
        Phone: p.phone ?? "",
        "Due Date": p.due_date ?? "",
        "Overdue Days": p.overdue_days,
        "Balance (INR)": paiseToRupees(p.balance_paise),
      }))
    );
    const cashSheet = XLSX.utils.json_to_sheet(
      dailyCashbook.map((d) => ({
        Date: d.date,
        "Cash In (INR)": paiseToRupees(d.cashInPaise),
        "Cash Out (INR)": paiseToRupees(d.cashOutPaise),
        "Closing Balance (INR)": paiseToRupees(d.closingBalancePaise),
      }))
    );

    XLSX.utils.book_append_sheet(wb, partySheet, "Party Balances");
    XLSX.utils.book_append_sheet(wb, stmtSheet, "Ledger Statement");
    XLSX.utils.book_append_sheet(wb, cashSheet, "Daily Cashbook");

    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="folio_ledger_${new Date().toISOString().slice(0, 10)}.xlsx"`,
      },
    });
  }

  // Multilingual PDF Export
  if (exportFormat === "pdf") {
    const pdfDoc = await PDFDocument.create();
    pdfDoc.registerFontkit(fontkit);
    const fonts = {
      latin: await pdfDoc.embedFont(
        fs.readFileSync(path.join(process.cwd(), "public", "fonts", "NotoSans-Regular.ttf")),
        { subset: true }
      ),
      devanagari: await pdfDoc.embedFont(
        fs.readFileSync(path.join(process.cwd(), "public", "fonts", "NotoSansDevanagari-Regular.ttf")),
        { subset: true }
      ),
      kannada: await pdfDoc.embedFont(
        fs.readFileSync(path.join(process.cwd(), "public", "fonts", "NotoSansKannada-Regular.ttf")),
        { subset: true }
      ),
    };

    let page = pdfDoc.addPage([595.28, 841.89]);
    let y = 800;
    const M = 36;

    drawTextMulti(page, fonts, "Folio Ledger Statement", M, y, 16);
    y -= 18;
    drawTextMulti(
      page,
      fonts,
      `Period: ${startDate || "All"} to ${endDate || "Today"}  |  Cash In: ${formatPaise(totalCashInPaise)}  |  Cash Out: ${formatPaise(totalCashOutPaise)}`,
      M,
      y,
      9,
      rgb(0.4, 0.39, 0.36)
    );
    y -= 20;

    for (const e of filteredEntries.slice(0, 120)) {
      if (y < 48) {
        page = pdfDoc.addPage([595.28, 841.89]);
        y = 800;
      }
      const pName = partyMap.get(e.party_id)?.name ?? "Party";
      const dir = e.direction === "you_gave" ? "GAVE" : "GOT";
      const line = `${e.entry_date}  |  ${pName}  |  ${dir}  |  ${e.payment_mode.toUpperCase()}  |  ${formatPaise(Number(e.amount_paise))}  ${e.note ? `(${e.note.slice(0, 30)})` : ""}`;
      drawTextMulti(page, fonts, line, M, y, 8.5);
      y -= 14;
    }

    const pdfBytes = await pdfDoc.save();
    return new NextResponse(new Uint8Array(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="folio_ledger_${new Date().toISOString().slice(0, 10)}.pdf"`,
      },
    });
  }

  return NextResponse.json({
    cashbook: {
      totalCashInPaise,
      totalCashOutPaise,
      closingBalancePaise: totalCashInPaise - totalCashOutPaise,
      daily: dailyCashbook,
      expensesByCategory: Array.from(expenseByCategory.entries()).map(
        ([category, totalPaise]) => ({ category, totalPaise })
      ),
    },
    aging,
    partyBalances,
  });
}
