import React from "react";
import { format, parseISO, isValid } from "date-fns";

export const dynamic = "force-dynamic";
import { requirePageAuth } from "@/lib/supabase/auth-guard";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  OverviewDashboardClient,
  type CategoryStat,
  type MonthlyTrendPoint,
  type VendorStat,
} from "@/components/overview/OverviewDashboardClient";
import type { InvoiceCategory } from "@/types/database";

export default async function OverviewPage() {
  const { userId } = await requirePageAuth();
  const supabase = await createServerSupabaseClient();

  const { data: rows } = await supabase
    .from("invoices")
    .select("vendor_name, invoice_date, currency, total_amount, category")
    .eq("user_id", userId)
    .order("invoice_date", { ascending: true });

  const invoices = rows ?? [];
  const nowMonthKey = format(new Date(), "yyyy-MM");

  let thisMonthSpend = 0;
  let allTimeSpend = 0;
  const currencyCounts = new Map<string, number>();
  const catMap = new Map<string, { amount: number; count: number }>();
  const monthMap = new Map<string, { amount: number; count: number }>();
  const vendorMap = new Map<
    string,
    { amount: number; count: number; lastDate: string }
  >();

  for (const inv of invoices) {
    const amt = Number(inv.total_amount || 0);
    const cur = inv.currency || "INR";
    currencyCounts.set(cur, (currencyCounts.get(cur) ?? 0) + 1);

    allTimeSpend += amt;
    if ((inv.invoice_date || "").startsWith(nowMonthKey)) {
      thisMonthSpend += amt;
    }

    const catEntry = catMap.get(inv.category) ?? { amount: 0, count: 0 };
    catEntry.amount += amt;
    catEntry.count += 1;
    catMap.set(inv.category, catEntry);

    const monthKey = (inv.invoice_date || "").slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(monthKey)) {
      const mEntry = monthMap.get(monthKey) ?? { amount: 0, count: 0 };
      mEntry.amount += amt;
      mEntry.count += 1;
      monthMap.set(monthKey, mEntry);
    }

    const vendorName = inv.vendor_name || "Unknown Vendor";
    const vEntry = vendorMap.get(vendorName) ?? {
      amount: 0,
      count: 0,
      lastDate: inv.invoice_date,
    };
    vEntry.amount += amt;
    vEntry.count += 1;
    if (inv.invoice_date > vEntry.lastDate) vEntry.lastDate = inv.invoice_date;
    vendorMap.set(vendorName, vEntry);
  }

  const primaryCurrency =
    Array.from(currencyCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ||
    "INR";

  const categoryBreakdown: CategoryStat[] = Array.from(catMap.entries())
    .map(([category, stats]) => ({
      category: category as InvoiceCategory,
      amount: Number(stats.amount.toFixed(2)),
      count: stats.count,
      sharePct:
        allTimeSpend > 0
          ? Number(((stats.amount / allTimeSpend) * 100).toFixed(1))
          : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const monthlyTrend: MonthlyTrendPoint[] = Array.from(monthMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([month, stats]) => {
      const parsed = parseISO(`${month}-01`);
      return {
        month,
        label: isValid(parsed) ? format(parsed, "MMM yy") : month,
        amount: Number(stats.amount.toFixed(2)),
        count: stats.count,
      };
    });

  const topVendors: VendorStat[] = Array.from(vendorMap.entries())
    .map(([vendor, stats]) => ({
      vendor,
      amount: Number(stats.amount.toFixed(2)),
      count: stats.count,
      lastDate: stats.lastDate,
    }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 6);

  return (
    <OverviewDashboardClient
      thisMonthSpend={Number(thisMonthSpend.toFixed(2))}
      allTimeSpend={Number(allTimeSpend.toFixed(2))}
      totalInvoices={invoices.length}
      topCategory={
        categoryBreakdown[0]
          ? {
              category: categoryBreakdown[0].category,
              amount: categoryBreakdown[0].amount,
            }
          : null
      }
      categoryBreakdown={categoryBreakdown}
      monthlyTrend={monthlyTrend}
      topVendors={topVendors}
      currency={primaryCurrency}
    />
  );
}
