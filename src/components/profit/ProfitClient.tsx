"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Coins,
  FileSpreadsheet,
  FileText,
  Loader2,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { formatPaise, paiseToRupees } from "@/lib/ledger-calc";
import type { ProfitRangePreset, ProfitSummaryResult } from "@/lib/profit-calc";
import type {
  BusinessExpense,
  CapitalSourceType,
  CapitalTransaction,
  CapitalTxType,
  ProductCatalogItem,
} from "@/types/database";

const EXPENSE_CATEGORIES = [
  "Rent",
  "Transport",
  "Salary",
  "Utilities",
  "Loan Interest",
  "Marketing",
  "Packaging",
  "Other",
];

const PIE_COLORS = [
  "#D97757",
  "#2F855A",
  "#2B6CB0",
  "#B7791F",
  "#805AD5",
  "#C53030",
  "#4A5568",
];

interface UploadedBillOption {
  id: string;
  vendor_name: string;
  invoice_date: string;
  total_amount: number;
  category: string;
  already_counted: boolean;
}

export function ProfitClient() {
  const [activeTab, setActiveTab] = useState<
    "overview" | "capital" | "products" | "expenses"
  >("overview");
  const [needsMigration, setNeedsMigration] = useState(false);

  // Filters
  const [rangePreset, setRangePreset] = useState<ProfitRangePreset>("fy");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

  // Data
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [summary, setSummary] = useState<ProfitSummaryResult | null>(null);
  const [toCollectPaise, setToCollectPaise] = useState(0);

  const [capitalTxs, setCapitalTxs] = useState<CapitalTransaction[]>([]);
  const [expenses, setExpenses] = useState<BusinessExpense[]>([]);
  const [uploadedBills, setUploadedBills] = useState<UploadedBillOption[]>([]);
  const [products, setProducts] = useState<ProductCatalogItem[]>([]);

  // Capital Form
  const [txType, setTxType] = useState<CapitalTxType>("investment");
  const [txSource, setTxSource] = useState<CapitalSourceType>("own_money");
  const [txAmount, setTxAmount] = useState("");
  const [txDate, setTxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [txPurpose, setTxPurpose] = useState("");
  const [txAttachment, setTxAttachment] = useState("");
  const [savingCap, setSavingCap] = useState(false);

  // Expense Form
  const [expCategory, setExpCategory] = useState("Rent");
  const [expAmount, setExpAmount] = useState("");
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expNote, setExpNote] = useState("");
  const [expBillId, setExpBillId] = useState("");
  const [savingExp, setSavingExp] = useState(false);

  // Product Form
  const [prodId, setProdId] = useState<string | null>(null);
  const [prodName, setProdName] = useState("");
  const [prodSku, setProdSku] = useState("");
  const [prodCost, setProdCost] = useState("");
  const [prodSell, setProdSell] = useState("");
  const [prodStock, setProdStock] = useState("0");
  const [savingProd, setSavingProd] = useState(false);

  const fetchSummary = useCallback(async () => {
    setLoadingSummary(true);
    try {
      const qs = new URLSearchParams({ range: rangePreset });
      if (rangePreset === "custom") {
        if (customStart) qs.set("start", customStart);
        if (customEnd) qs.set("end", customEnd);
      }
      const res = await fetch(`/api/profit/summary?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load profit summary");
      if (data.needsMigration) {
        setNeedsMigration(true);
        return;
      }
      setNeedsMigration(false);
      setSummary(data.summary);
      setToCollectPaise(data.toCollectPaise ?? 0);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load summary");
    } finally {
      setLoadingSummary(false);
    }
  }, [rangePreset, customStart, customEnd]);

  const fetchDetails = useCallback(async () => {
    try {
      const [capRes, expRes, prodRes] = await Promise.all([
        fetch("/api/profit/capital"),
        fetch("/api/profit/expenses"),
        fetch("/api/profit/products"),
      ]);
      const [capData, expData, prodData] = await Promise.all([
        capRes.json(),
        expRes.json(),
        prodRes.json(),
      ]);
      if (capData.needsMigration || expData.needsMigration || prodData.needsMigration) {
        setNeedsMigration(true);
        return;
      }
      setCapitalTxs(capData.transactions ?? []);
      setExpenses(expData.expenses ?? []);
      setUploadedBills(expData.uploadedBills ?? []);
      setProducts(prodData.products ?? []);
    } catch {
      // ignore background detail errors
    }
  }, []);

  useEffect(() => {
    fetchSummary();
  }, [fetchSummary]);

  useEffect(() => {
    if (!needsMigration) fetchDetails();
  }, [needsMigration, fetchDetails]);

  const handleSaveCapital = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(txAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      return toast.error("Enter a valid positive amount");
    }
    setSavingCap(true);
    try {
      const res = await fetch("/api/profit/capital", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tx_type: txType,
          source: txSource,
          amount_rupees: amt,
          entry_date: txDate,
          purpose: txPurpose.trim() || null,
          attachment_url: txAttachment.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save capital entry");
      toast.success("Capital transaction recorded");
      setTxAmount("");
      setTxPurpose("");
      setTxAttachment("");
      await Promise.all([fetchSummary(), fetchDetails()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSavingCap(false);
    }
  };

  const handleDeleteCapital = async (id: string) => {
    try {
      const res = await fetch(`/api/profit/capital?id=${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      toast.success("Removed");
      await Promise.all([fetchSummary(), fetchDetails()]);
    } catch {
      toast.error("Could not delete entry");
    }
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(expAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      return toast.error("Enter a valid positive expense amount");
    }
    setSavingExp(true);
    try {
      const res = await fetch("/api/profit/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: expCategory,
          amount_rupees: amt,
          entry_date: expDate,
          note: expNote.trim() || null,
          linked_uploaded_invoice_id: expBillId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save expense");
      toast.success("Expense recorded");
      setExpAmount("");
      setExpNote("");
      setExpBillId("");
      await Promise.all([fetchSummary(), fetchDetails()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save expense");
    } finally {
      setSavingExp(false);
    }
  };

  const handleDeleteExpense = async (id: string) => {
    try {
      const res = await fetch(`/api/profit/expenses?id=${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      toast.success("Expense removed");
      await Promise.all([fetchSummary(), fetchDetails()]);
    } catch {
      toast.error("Could not delete expense");
    }
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prodName.trim()) return toast.error("Product name is required");
    setSavingProd(true);
    try {
      const res = await fetch("/api/profit/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(prodId ? { id: prodId } : {}),
          name: prodName.trim(),
          sku: prodSku.trim() || null,
          cost_price_rupees: Number(prodCost) || 0,
          selling_price_rupees: Number(prodSell) || 0,
          stock_qty: Number(prodStock) || 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save product");
      toast.success(prodId ? "Product updated" : "Product added");
      setProdId(null);
      setProdName("");
      setProdSku("");
      setProdCost("");
      setProdSell("");
      setProdStock("0");
      await fetchDetails();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save product");
    } finally {
      setSavingProd(false);
    }
  };

  const handleDeleteProduct = async (id: string) => {
    try {
      const res = await fetch(`/api/profit/products?id=${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      toast.success("Product deleted");
      await fetchDetails();
    } catch {
      toast.error("Could not delete product");
    }
  };

  const exportUrl = (format: "pdf" | "excel") => {
    const qs = new URLSearchParams({ range: rangePreset, export: format });
    if (rangePreset === "custom") {
      if (customStart) qs.set("start", customStart);
      if (customEnd) qs.set("end", customEnd);
    }
    return `/api/profit/summary?${qs.toString()}`;
  };

  if (needsMigration) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-16">
        <div className="rounded-2xl border border-[#E5E4DF] bg-white p-8 text-center shadow-sm">
          <TrendingUp className="mx-auto mb-3 h-10 w-10 text-[#D97757]" />
          <h2 className="text-xl font-semibold text-[#1C1917]">
            Run Profit &amp; Investment Migration in Supabase
          </h2>
          <p className="mt-2 text-sm text-[#6B6A65]">
            Paste and run{" "}
            <code className="rounded bg-[#F4F2EC] px-1.5 py-0.5 text-xs text-[#1C1917]">
              supabase/migrations/0007_profit_investment.sql
            </code>{" "}
            in your Supabase SQL Editor, then click Retry.
          </p>
          <button
            onClick={fetchSummary}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#D97757] px-4 py-2 text-sm font-medium text-white hover:bg-[#c56747]"
          >
            <RefreshCw className="h-4 w-4" />
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  const netProfitPaise = summary?.netProfitPaise ?? 0;
  const grossProfitPaise = summary?.grossProfitPaise ?? 0;
  const isLoss = netProfitPaise < 0;

  return (
    <div className="min-h-screen bg-[#FAF9F5] px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Header + Export */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#1C1917]">
              Profit &amp; Investment
            </h1>
            <p className="text-sm text-[#6B6A65]">
              Track capital invested, product cost snapshots, operating expenses, true net profit &amp; ROI.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={exportUrl("pdf")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-white px-3.5 py-2 text-xs font-medium text-[#1C1917] hover:bg-[#FAF9F5]"
            >
              <FileText className="h-4 w-4 text-[#D97757]" />
              Export PDF
            </a>
            <a
              href={exportUrl("excel")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-white px-3.5 py-2 text-xs font-medium text-[#1C1917] hover:bg-[#FAF9F5]"
            >
              <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
              Export Excel
            </a>
          </div>
        </div>

        {/* Date Range Filters */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E5E4DF] bg-white p-3">
          {(
            [
              { id: "today", label: "Today" },
              { id: "month", label: "This Month" },
              { id: "fy", label: "FY (Apr–Mar)" },
              { id: "all", label: "All Time" },
              { id: "custom", label: "Custom" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              onClick={() => setRangePreset(f.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                rangePreset === f.id
                  ? "bg-[#1C1917] text-white"
                  : "bg-[#F4F2EC] text-[#5C5B57] hover:bg-[#EAE7DF]"
              }`}
            >
              {f.label}
            </button>
          ))}

          {rangePreset === "custom" && (
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="rounded-lg border border-[#E5E4DF] px-2.5 py-1 text-xs"
              />
              <span className="text-xs text-[#6B6A65]">to</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="rounded-lg border border-[#E5E4DF] px-2.5 py-1 text-xs"
              />
            </div>
          )}
        </div>

        {/* Missing Cost Price Warning */}
        {summary && summary.missingCostItems.length > 0 && (
          <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <span className="font-semibold">
                  {summary.missingCostItems.length} sold invoice{" "}
                  {summary.missingCostItems.length === 1 ? "item has" : "items have"} no saved cost price:
                </span>{" "}
                {summary.missingCostItems
                  .slice(0, 3)
                  .map((m) => `${m.item_name} (${m.invoice_number})`)
                  .join(", ")}
                . Add them in Product Costs so future sales capture accurate COGS.
              </div>
            </div>
            <button
              onClick={() => setActiveTab("products")}
              className="shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100"
            >
              Add Product Costs
            </button>
          </div>
        )}

        {/* 6 KPI Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <div className="rounded-xl border border-[#E5E4DF] bg-white p-4">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#6B6A65]">
              Net Invested
            </p>
            <p className="mt-1 font-mono text-xl font-semibold text-[#1C1917]">
              {formatPaise(summary?.netInvestedPaise ?? 0)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#8A8882]">
              In: {formatPaise(summary?.totalInvestedPaise ?? 0)}
            </p>
          </div>

          <div className="rounded-xl border border-[#E5E4DF] bg-white p-4">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#6B6A65]">
              Revenue (excl. GST)
            </p>
            <p className="mt-1 font-mono text-xl font-semibold text-[#1C1917]">
              {formatPaise(summary?.revenuePaise ?? 0)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#8A8882]">
              COGS: {formatPaise(summary?.cogsPaise ?? 0)}
            </p>
          </div>

          <div className="rounded-xl border border-[#E5E4DF] bg-white p-4">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#6B6A65]">
              Gross Profit
            </p>
            <p
              className={`mt-1 font-mono text-xl font-semibold ${
                grossProfitPaise < 0 ? "text-rose-700" : "text-emerald-700"
              }`}
            >
              {formatPaise(grossProfitPaise)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#8A8882]">
              Exp: {formatPaise(summary?.expensesPaise ?? 0)}
            </p>
          </div>

          <div
            className={`rounded-xl border p-4 ${
              isLoss
                ? "border-rose-200 bg-rose-50/70"
                : "border-[#E5E4DF] bg-white"
            }`}
          >
            <p className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-[#6B6A65]">
              {isLoss ? (
                <>
                  <TrendingDown className="h-3.5 w-3.5 text-rose-600" />
                  Net Loss
                </>
              ) : (
                <>
                  <TrendingUp className="h-3.5 w-3.5 text-emerald-600" />
                  Net Profit
                </>
              )}
            </p>
            <p
              className={`mt-1 font-mono text-xl font-semibold ${
                isLoss ? "text-rose-700" : "text-emerald-700"
              }`}
            >
              {formatPaise(netProfitPaise)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#8A8882]">
              Margin: {(summary?.netMarginPercent ?? 0).toFixed(1)}%
            </p>
          </div>

          <div className="rounded-xl border border-[#E5E4DF] bg-white p-4">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#6B6A65]">
              ROI %
            </p>
            <p
              className={`mt-1 font-mono text-xl font-semibold ${
                (summary?.roiPercent ?? 0) < 0 ? "text-rose-700" : "text-[#D97757]"
              }`}
            >
              {(summary?.roiPercent ?? 0).toFixed(1)}%
            </p>
            <p className="mt-0.5 text-[11px] text-[#8A8882]">
              Period profit / invested
            </p>
          </div>

          <div className="rounded-xl border border-[#E5E4DF] bg-white p-4">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#6B6A65]">
              Yet to Collect
            </p>
            <p className="mt-1 font-mono text-xl font-semibold text-amber-700">
              {formatPaise(toCollectPaise)}
            </p>
            <p className="mt-0.5 text-[11px] text-[#8A8882]">
              Unpaid invoices / ledger
            </p>
          </div>
        </div>

        {/* Investment Recovered Progress Bar */}
        {summary && (
          <div className="rounded-xl border border-[#E5E4DF] bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="flex items-center gap-2">
                {summary.investmentRecovered ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : (
                  <Coins className="h-4 w-4 text-[#D97757]" />
                )}
                <span className="font-medium text-[#1C1917]">
                  Investment Recovered (Cumulative Net Profit vs Net Invested)
                </span>
              </div>
              <span className="font-mono text-xs font-semibold text-[#1C1917]">
                {formatPaise(summary.cumulativeNetProfitPaise)} /{" "}
                {formatPaise(
                  summary.netInvestedPaise > 0
                    ? summary.netInvestedPaise
                    : summary.totalInvestedPaise
                )}{" "}
                ({summary.recoveryPercent.toFixed(1)}%)
              </span>
            </div>
            <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-[#F0EFEA]">
              <div
                className={`h-full rounded-full transition-all ${
                  summary.cumulativeNetProfitPaise < 0
                    ? "bg-rose-500"
                    : summary.investmentRecovered
                      ? "bg-emerald-600"
                      : "bg-[#D97757]"
                }`}
                style={{
                  width: `${Math.max(0, Math.min(100, summary.recoveryPercent))}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Sub-tabs */}
        <div className="flex flex-wrap gap-2 border-b border-[#E5E4DF]">
          {[
            { id: "overview", label: "Charts & P&L", icon: TrendingUp },
            { id: "capital", label: "Investments & Withdrawals", icon: Wallet },
            { id: "products", label: "Product Costs", icon: Package },
            { id: "expenses", label: "Expenses", icon: Receipt },
          ].map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id as typeof activeTab)}
                className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium ${
                  active
                    ? "border-[#D97757] text-[#1C1917]"
                    : "border-transparent text-[#6B6A65] hover:text-[#1C1917]"
                }`}
              >
                <Icon className="h-4 w-4" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* TAB 1: OVERVIEW CHARTS */}
        {activeTab === "overview" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-[#E5E4DF] bg-white p-5 lg:col-span-7">
              <h3 className="text-sm font-semibold text-[#1C1917]">
                Monthly Revenue vs Net Profit (₹)
              </h3>
              {loadingSummary ? (
                <div className="flex h-64 items-center justify-center text-sm text-[#6B6A65]">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Loading chart...
                </div>
              ) : !summary || summary.monthlySeries.length === 0 ? (
                <p className="flex h-64 items-center justify-center text-xs text-[#8A8882]">
                  No sales or expenses in the selected period yet.
                </p>
              ) : (
                <div className="mt-4 h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={summary.monthlySeries.map((m) => ({
                        month: m.month,
                        Revenue: paiseToRupees(m.revenuePaise),
                        "Net Profit": paiseToRupees(m.netProfitPaise),
                      }))}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#EFECE6" />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="Revenue" fill="#D97757" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Net Profit" fill="#2F855A" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[#E5E4DF] bg-white p-5 lg:col-span-5">
              <h3 className="text-sm font-semibold text-[#1C1917]">
                Expense Breakdown
              </h3>
              {!summary || summary.expensesByCategory.length === 0 ? (
                <p className="flex h-64 items-center justify-center text-xs text-[#8A8882]">
                  No operating expenses recorded in this period.
                </p>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={summary.expensesByCategory.map((c) => ({
                            name: c.category,
                            value: paiseToRupees(c.totalPaise),
                          }))}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={40}
                          outerRadius={72}
                        >
                          {summary.expensesByCategory.map((_, i) => (
                            <Cell
                              key={i}
                              fill={PIE_COLORS[i % PIE_COLORS.length]}
                            />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="space-y-1.5 self-center">
                    {summary.expensesByCategory.map((c, i) => (
                      <div
                        key={c.category}
                        className="flex items-center justify-between text-xs"
                      >
                        <span className="flex items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{
                              backgroundColor: PIE_COLORS[i % PIE_COLORS.length],
                            }}
                          />
                          {c.category}
                        </span>
                        <span className="font-mono font-medium">
                          {formatPaise(c.totalPaise)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: INVESTMENTS & WITHDRAWALS */}
        {activeTab === "capital" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleSaveCapital}
              className="space-y-3 rounded-xl border border-[#E5E4DF] bg-white p-5 lg:col-span-5"
            >
              <h3 className="text-sm font-semibold text-[#1C1917]">
                Record Capital Entry
              </h3>
              <p className="text-xs text-[#6B6A65]">
                Investments &amp; loans are never counted as income; withdrawals &amp; loan principal repayments are never counted as expenses.
              </p>

              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: "investment", label: "Invested", icon: ArrowDownLeft },
                    { id: "withdrawal", label: "Withdrawn", icon: ArrowUpRight },
                    { id: "loan_repayment", label: "Loan Repaid", icon: ArrowUpRight },
                  ] as const
                ).map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTxType(t.id)}
                      className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-medium ${
                        txType === t.id
                          ? "bg-[#1C1917] text-white"
                          : "border border-[#E5E4DF] bg-[#FAF9F5] text-[#5C5B57]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {t.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <select
                  value={txSource}
                  onChange={(e) => setTxSource(e.target.value as CapitalSourceType)}
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                >
                  <option value="own_money">Own Money</option>
                  <option value="loan">Loan</option>
                  <option value="partner">Partner</option>
                </select>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={txAmount}
                  onChange={(e) => setTxAmount(e.target.value)}
                  placeholder="Amount (₹)"
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 font-mono text-sm"
                />
              </div>

              <input
                type="date"
                value={txDate}
                onChange={(e) => setTxDate(e.target.value)}
                className="w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
              />
              <input
                value={txPurpose}
                onChange={(e) => setTxPurpose(e.target.value)}
                placeholder="Purpose (e.g. Initial stock capital)"
                className="w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
              />
              <input
                value={txAttachment}
                onChange={(e) => setTxAttachment(e.target.value)}
                placeholder="Attachment URL (optional)"
                className="w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={savingCap}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#D97757] px-4 py-2 text-sm font-medium text-white hover:bg-[#c56747]"
              >
                <Plus className="h-4 w-4" />
                {savingCap ? "Saving..." : "Save Capital Entry"}
              </button>
            </form>

            <div className="rounded-xl border border-[#E5E4DF] bg-white p-5 lg:col-span-7">
              <div className="mb-3 flex items-center justify-between text-xs text-[#6B6A65]">
                <h3 className="text-sm font-semibold text-[#1C1917]">
                  Capital History
                </h3>
                <span>
                  Invested: <strong className="font-mono">{formatPaise(summary?.totalInvestedPaise ?? 0)}</strong> • Withdrawn: <strong className="font-mono">{formatPaise(summary?.totalWithdrawnPaise ?? 0)}</strong>
                </span>
              </div>
              {capitalTxs.length === 0 ? (
                <p className="py-10 text-center text-sm text-[#6B6A65]">
                  No capital entries yet.
                </p>
              ) : (
                <div className="divide-y divide-[#F0EFEA]">
                  {capitalTxs.map((tx) => (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between py-2.5 text-sm"
                    >
                      <div>
                        <p className="font-medium capitalize text-[#1C1917]">
                          {tx.tx_type.replace("_", " ")} •{" "}
                          <span className="text-xs font-normal text-[#6B6A65]">
                            {tx.source.replace("_", " ")}
                          </span>
                        </p>
                        <p className="text-xs text-[#8A8882]">
                          {tx.entry_date}
                          {tx.purpose ? ` — ${tx.purpose}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span
                          className={`font-mono text-sm font-semibold ${
                            tx.tx_type === "investment"
                              ? "text-emerald-700"
                              : "text-rose-700"
                          }`}
                        >
                          {tx.tx_type === "investment" ? "+" : "-"}
                          {formatPaise(tx.amount_paise)}
                        </span>
                        <button
                          onClick={() => handleDeleteCapital(tx.id)}
                          className="text-[#8A8882] hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: PRODUCT COSTS */}
        {activeTab === "products" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleSaveProduct}
              className="space-y-3 rounded-xl border border-[#E5E4DF] bg-white p-5 lg:col-span-4"
            >
              <h3 className="text-sm font-semibold text-[#1C1917]">
                {prodId ? "Edit Product Cost" : "Add Product & Cost Price"}
              </h3>
              <p className="text-xs text-[#6B6A65]">
                Cost price is snapshotted onto each invoice item when you create a bill, so future price updates never alter past profit.
              </p>
              <input
                required
                value={prodName}
                onChange={(e) => setProdName(e.target.value)}
                placeholder="Product Name *"
                className="w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
              />
              <input
                value={prodSku}
                onChange={(e) => setProdSku(e.target.value)}
                placeholder="SKU (optional)"
                className="w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[#6B6A65]">Cost Price (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={prodCost}
                    onChange={(e) => setProdCost(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E5E4DF] px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[#6B6A65]">Selling Price (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={prodSell}
                    onChange={(e) => setProdSell(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[#E5E4DF] px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-[#6B6A65]">Stock Qty (not expensed until sold)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={prodStock}
                  onChange={(e) => setProdStock(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E5E4DF] px-3 py-2 font-mono text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={savingProd}
                className="w-full rounded-lg bg-[#D97757] px-4 py-2 text-sm font-medium text-white hover:bg-[#c56747]"
              >
                {savingProd ? "Saving..." : prodId ? "Update Product" : "Save Product"}
              </button>
            </form>

            <div className="rounded-xl border border-[#E5E4DF] bg-white p-5 lg:col-span-8">
              <h3 className="mb-3 text-sm font-semibold text-[#1C1917]">
                Product Cost List ({products.length})
              </h3>
              {products.length === 0 ? (
                <p className="py-10 text-center text-sm text-[#6B6A65]">
                  No products added yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#E5E4DF] text-xs text-[#6B6A65]">
                        <th className="py-2">Product</th>
                        <th className="py-2 text-right">Cost</th>
                        <th className="py-2 text-right">Selling</th>
                        <th className="py-2 text-right">Margin</th>
                        <th className="py-2 text-right">Stock</th>
                        <th className="py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0EFEA]">
                      {products.map((p) => {
                        const margin = p.selling_price_paise - p.cost_price_paise;
                        return (
                          <tr key={p.id}>
                            <td className="py-2.5 font-medium text-[#1C1917]">
                              {p.name}
                              {p.sku && (
                                <span className="ml-1.5 text-xs text-[#8A8882]">
                                  ({p.sku})
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 text-right font-mono text-xs">
                              {formatPaise(p.cost_price_paise)}
                            </td>
                            <td className="py-2.5 text-right font-mono text-xs">
                              {formatPaise(p.selling_price_paise)}
                            </td>
                            <td className="py-2.5 text-right font-mono text-xs text-emerald-700">
                              {formatPaise(margin)}
                            </td>
                            <td className="py-2.5 text-right font-mono text-xs">
                              {p.stock_qty}
                            </td>
                            <td className="py-2.5 text-right">
                              <button
                                onClick={() => {
                                  setProdId(p.id);
                                  setProdName(p.name);
                                  setProdSku(p.sku ?? "");
                                  setProdCost(String(paiseToRupees(p.cost_price_paise)));
                                  setProdSell(String(paiseToRupees(p.selling_price_paise)));
                                  setProdStock(String(p.stock_qty));
                                }}
                                className="mr-2 text-xs text-[#D97757] hover:underline"
                              >
                                Edit
                              </button>
                              <button
                                onClick={() => handleDeleteProduct(p.id)}
                                className="text-[#8A8882] hover:text-rose-600"
                              >
                                <Trash2 className="inline h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: EXPENSES */}
        {activeTab === "expenses" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleSaveExpense}
              className="space-y-3 rounded-xl border border-[#E5E4DF] bg-white p-5 lg:col-span-5"
            >
              <h3 className="text-sm font-semibold text-[#1C1917]">
                Record Operating Expense
              </h3>
              <p className="text-xs text-[#6B6A65]">
                Include rent, transport, salary, or loan interest. Do not log stock purchases here—stock cost is deducted automatically when sold.
              </p>

              <div className="grid grid-cols-2 gap-3">
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value)}
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="Amount (₹)"
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 font-mono text-sm"
                />
              </div>

              <input
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
              />
              <input
                value={expNote}
                onChange={(e) => setExpNote(e.target.value)}
                placeholder="Note (optional)"
                className="w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
              />

              {uploadedBills.length > 0 && (
                <div>
                  <label className="block text-[11px] text-[#6B6A65]">
                    Optional: Link Uploaded Bill (prevents double counting)
                  </label>
                  <select
                    value={expBillId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setExpBillId(id);
                      const bill = uploadedBills.find((b) => b.id === id);
                      if (bill) {
                        setExpAmount(String(bill.total_amount));
                        setExpDate(bill.invoice_date);
                        setExpNote(bill.vendor_name);
                      }
                    }}
                    className="mt-1 w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-xs"
                  >
                    <option value="">None (manual expense)</option>
                    {uploadedBills.map((b) => (
                      <option
                        key={b.id}
                        value={b.id}
                        disabled={b.already_counted}
                      >
                        {b.vendor_name} • {b.invoice_date} • ₹{b.total_amount}
                        {b.already_counted ? " (Already counted)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <button
                type="submit"
                disabled={savingExp}
                className="w-full rounded-lg bg-[#D97757] px-4 py-2 text-sm font-medium text-white hover:bg-[#c56747]"
              >
                {savingExp ? "Saving..." : "Save Expense"}
              </button>
            </form>

            <div className="rounded-xl border border-[#E5E4DF] bg-white p-5 lg:col-span-7">
              <h3 className="mb-3 text-sm font-semibold text-[#1C1917]">
                Expense History ({expenses.length})
              </h3>
              {expenses.length === 0 ? (
                <p className="py-10 text-center text-sm text-[#6B6A65]">
                  No expenses recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-[#F0EFEA]">
                  {expenses.map((exp) => (
                    <div
                      key={exp.id}
                      className="flex items-center justify-between py-2.5 text-sm"
                    >
                      <div>
                        <p className="font-medium text-[#1C1917]">
                          {exp.category}
                          {exp.linked_uploaded_invoice_id && (
                            <span className="ml-2 rounded bg-[#F4F2EC] px-1.5 py-0.5 text-[10px] text-[#5C5B57]">
                              Linked Bill
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-[#8A8882]">
                          {exp.entry_date}
                          {exp.note ? ` — ${exp.note}` : ""}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-sm font-semibold text-rose-700">
                          {formatPaise(exp.amount_paise)}
                        </span>
                        <button
                          onClick={() => handleDeleteExpense(exp.id)}
                          className="text-[#8A8882] hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
