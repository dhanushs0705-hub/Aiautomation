import { z } from "zod";
import { rupeesToPaise } from "@/lib/ledger-calc";
import type {
  BusinessExpense,
  CapitalTransaction,
  CreatedInvoice,
} from "@/types/database";

// =============================================================================
// Date Range Helpers (Today, Month, Indian FY April–March, Custom)
// =============================================================================

export type ProfitRangePreset = "today" | "month" | "fy" | "custom" | "all";

export function resolveProfitDateRange(
  preset: ProfitRangePreset,
  customStart?: string | null,
  customEnd?: string | null,
  now = new Date()
): { startDate: string | null; endDate: string | null } {
  const isoToday = now.toISOString().slice(0, 10);
  if (preset === "today") {
    return { startDate: isoToday, endDate: isoToday };
  }
  if (preset === "month") {
    const start = `${isoToday.slice(0, 7)}-01`;
    return { startDate: start, endDate: isoToday };
  }
  if (preset === "fy") {
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth() + 1; // 1..12
    const fyStartYear = month >= 4 ? year : year - 1;
    return {
      startDate: `${fyStartYear}-04-01`,
      endDate: `${fyStartYear + 1}-03-31`,
    };
  }
  if (preset === "custom") {
    return {
      startDate: customStart || null,
      endDate: customEnd || null,
    };
  }
  return { startDate: null, endDate: null };
}

function inDateRange(
  dateStr: string,
  startDate: string | null,
  endDate: string | null
): boolean {
  if (startDate && dateStr < startDate) return false;
  if (endDate && dateStr > endDate) return false;
  return true;
}

// =============================================================================
// Pure Integer-Paise Profit, Margin & ROI Calculations
// =============================================================================

export interface InvoiceLineWithCost {
  name: string;
  qty: number;
  unit_price: number;
  line_total?: number;
  cost_price_paise?: number | null;
}

export interface ProfitSummaryResult {
  // Capital
  totalInvestedPaise: number;
  totalWithdrawnPaise: number;
  netInvestedPaise: number;
  // P&L (period)
  revenuePaise: number; // subtotal excluding GST
  cogsPaise: number;
  grossProfitPaise: number;
  expensesPaise: number;
  netProfitPaise: number;
  netMarginPercent: number;
  roiPercent: number;
  // Recovery (cumulative all-time)
  cumulativeNetProfitPaise: number;
  recoveryPercent: number;
  investmentRecovered: boolean;
  // Missing cost warnings
  missingCostItems: Array<{
    invoice_number: string;
    invoice_date: string;
    item_name: string;
    qty: number;
  }>;
  // Breakdowns
  monthlySeries: Array<{
    month: string;
    revenuePaise: number;
    cogsPaise: number;
    expensesPaise: number;
    netProfitPaise: number;
  }>;
  expensesByCategory: Array<{ category: string; totalPaise: number }>;
}

function computeInvoiceRevenueAndCogs(
  invoices: Array<
    Pick<CreatedInvoice, "invoice_number" | "invoice_date" | "subtotal" | "items">
  >
): {
  revenuePaise: number;
  cogsPaise: number;
  missingCostItems: ProfitSummaryResult["missingCostItems"];
} {
  let revenuePaise = 0;
  let cogsPaise = 0;
  const missingCostItems: ProfitSummaryResult["missingCostItems"] = [];

  for (const inv of invoices) {
    revenuePaise += rupeesToPaise(Number(inv.subtotal || 0));
    const items = (inv.items ?? []) as InvoiceLineWithCost[];
    for (const item of items) {
      const qty = Number(item.qty || 0);
      if (
        item.cost_price_paise === null ||
        item.cost_price_paise === undefined ||
        !Number.isFinite(Number(item.cost_price_paise))
      ) {
        missingCostItems.push({
          invoice_number: inv.invoice_number,
          invoice_date: inv.invoice_date,
          item_name: item.name,
          qty,
        });
      } else {
        cogsPaise += Math.round(qty * Number(item.cost_price_paise));
      }
    }
  }

  return { revenuePaise, cogsPaise, missingCostItems };
}

export function computeProfitSummary(params: {
  capitalTransactions: Array<
    Pick<CapitalTransaction, "tx_type" | "amount_paise" | "entry_date">
  >;
  invoices: Array<
    Pick<CreatedInvoice, "invoice_number" | "invoice_date" | "subtotal" | "items">
  >;
  expenses: Array<
    Pick<BusinessExpense, "category" | "amount_paise" | "entry_date">
  >;
  startDate?: string | null;
  endDate?: string | null;
}): ProfitSummaryResult {
  const startDate = params.startDate ?? null;
  const endDate = params.endDate ?? null;

  // 1. Capital (all-time net invested, plus total invested for ROI denominator)
  let totalInvestedPaise = 0;
  let totalWithdrawnPaise = 0;
  for (const tx of params.capitalTransactions) {
    const amt = Math.trunc(Number(tx.amount_paise || 0));
    if (tx.tx_type === "investment") {
      totalInvestedPaise += amt;
    } else {
      // withdrawal or loan principal repayment (NOT an expense)
      totalWithdrawnPaise += amt;
    }
  }
  const netInvestedPaise = totalInvestedPaise - totalWithdrawnPaise;

  // 2. Period-filtered invoices & expenses
  const periodInvoices = params.invoices.filter((i) =>
    inDateRange(i.invoice_date, startDate, endDate)
  );
  const periodExpenses = params.expenses.filter((e) =>
    inDateRange(e.entry_date, startDate, endDate)
  );

  const { revenuePaise, cogsPaise, missingCostItems } =
    computeInvoiceRevenueAndCogs(periodInvoices);
  const grossProfitPaise = revenuePaise - cogsPaise;

  let expensesPaise = 0;
  const catMap = new Map<string, number>();
  for (const exp of periodExpenses) {
    const amt = Math.trunc(Number(exp.amount_paise || 0));
    expensesPaise += amt;
    const cat = exp.category || "Other";
    catMap.set(cat, (catMap.get(cat) ?? 0) + amt);
  }

  const netProfitPaise = grossProfitPaise - expensesPaise;

  // Safe percentages (avoid division by zero)
  const netMarginPercent =
    revenuePaise > 0
      ? Math.round((netProfitPaise / revenuePaise) * 10000) / 100
      : 0;
  const roiPercent =
    totalInvestedPaise > 0
      ? Math.round((netProfitPaise / totalInvestedPaise) * 10000) / 100
      : 0;

  // 3. Cumulative all-time net profit for "Investment Recovered"
  const allRev = computeInvoiceRevenueAndCogs(params.invoices);
  const allExpPaise = params.expenses.reduce(
    (s, e) => s + Math.trunc(Number(e.amount_paise || 0)),
    0
  );
  const cumulativeNetProfitPaise =
    allRev.revenuePaise - allRev.cogsPaise - allExpPaise;
  const recoveryDenominator =
    netInvestedPaise > 0 ? netInvestedPaise : totalInvestedPaise;
  const recoveryPercent =
    recoveryDenominator > 0
      ? Math.round((cumulativeNetProfitPaise / recoveryDenominator) * 10000) /
        100
      : 0;
  const investmentRecovered =
    recoveryDenominator > 0 && cumulativeNetProfitPaise >= recoveryDenominator;

  // 4. Monthly breakdown (period)
  const monthMap = new Map<
    string,
    { revenuePaise: number; cogsPaise: number; expensesPaise: number }
  >();
  for (const inv of periodInvoices) {
    const m = inv.invoice_date.slice(0, 7);
    const cur = monthMap.get(m) ?? {
      revenuePaise: 0,
      cogsPaise: 0,
      expensesPaise: 0,
    };
    const r = computeInvoiceRevenueAndCogs([inv]);
    cur.revenuePaise += r.revenuePaise;
    cur.cogsPaise += r.cogsPaise;
    monthMap.set(m, cur);
  }
  for (const exp of periodExpenses) {
    const m = exp.entry_date.slice(0, 7);
    const cur = monthMap.get(m) ?? {
      revenuePaise: 0,
      cogsPaise: 0,
      expensesPaise: 0,
    };
    cur.expensesPaise += Math.trunc(Number(exp.amount_paise || 0));
    monthMap.set(m, cur);
  }

  const monthlySeries = Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, v]) => ({
      month,
      revenuePaise: v.revenuePaise,
      cogsPaise: v.cogsPaise,
      expensesPaise: v.expensesPaise,
      netProfitPaise: v.revenuePaise - v.cogsPaise - v.expensesPaise,
    }));

  const expensesByCategory = Array.from(catMap.entries())
    .map(([category, totalPaise]) => ({ category, totalPaise }))
    .sort((a, b) => b.totalPaise - a.totalPaise);

  return {
    totalInvestedPaise,
    totalWithdrawnPaise,
    netInvestedPaise,
    revenuePaise,
    cogsPaise,
    grossProfitPaise,
    expensesPaise,
    netProfitPaise,
    netMarginPercent,
    roiPercent,
    cumulativeNetProfitPaise,
    recoveryPercent,
    investmentRecovered,
    missingCostItems,
    monthlySeries,
    expensesByCategory,
  };
}

// =============================================================================
// Zod Validation Schemas
// =============================================================================

export const createCapitalTxSchema = z.object({
  tx_type: z.enum(["investment", "withdrawal", "loan_repayment"]),
  source: z.enum(["own_money", "loan", "partner"]).default("own_money"),
  amount_rupees: z.coerce.number().finite().positive("Amount must be > 0"),
  entry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  purpose: z.string().trim().max(300).nullable().optional(),
  attachment_url: z.string().trim().max(500).nullable().optional(),
});

export const createExpenseSchema = z.object({
  category: z.string().trim().min(1).max(80),
  amount_rupees: z.coerce.number().finite().positive("Amount must be > 0"),
  entry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().trim().max(300).nullable().optional(),
  attachment_url: z.string().trim().max(500).nullable().optional(),
  linked_uploaded_invoice_id: z.string().uuid().nullable().optional(),
});

export const upsertProductSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1, "Product name is required").max(160),
  sku: z.string().trim().max(64).nullable().optional(),
  cost_price_rupees: z.coerce.number().finite().min(0),
  selling_price_rupees: z.coerce.number().finite().min(0),
  stock_qty: z.coerce.number().finite().min(0).default(0),
});
