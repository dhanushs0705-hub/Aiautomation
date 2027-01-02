"use client";

import React from "react";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  LineChart,
  Line,
} from "recharts";
import {
  TrendingUp,
  Receipt,
  Wallet,
  Award,
  ArrowUpRight,
} from "lucide-react";
import Link from "next/link";
import { CATEGORY_COLORS } from "@/lib/constants";
import { formatCurrency } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import type { InvoiceCategory } from "@/types/database";

export interface CategoryStat {
  category: InvoiceCategory;
  amount: number;
  count: number;
  sharePct: number;
}

export interface MonthlyTrendPoint {
  month: string;
  label: string;
  amount: number;
  count: number;
}

export interface VendorStat {
  vendor: string;
  amount: number;
  count: number;
  lastDate: string;
}

interface OverviewDashboardClientProps {
  thisMonthSpend: number;
  allTimeSpend: number;
  totalInvoices: number;
  topCategory: { category: string; amount: number } | null;
  categoryBreakdown: CategoryStat[];
  monthlyTrend: MonthlyTrendPoint[];
  topVendors: VendorStat[];
  currency: string;
}

export function OverviewDashboardClient({
  thisMonthSpend,
  allTimeSpend,
  totalInvoices,
  topCategory,
  categoryBreakdown,
  monthlyTrend,
  topVendors,
  currency,
}: OverviewDashboardClientProps) {
  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-6 py-8 animate-folio-in">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#B54708]">
            Financial Intelligence
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#19212D]">
            Spend Overview
          </h1>
          <p className="mt-1 text-xs text-[#596270]">
            Real-time spend breakdown across categories, monthly trends, and
            top vendors.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/chat">
              Ask AI About Spend
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
          <Button size="sm" asChild>
            <Link href="/upload">Upload Receipt</Link>
          </Button>
        </div>
      </header>

      {/* KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>Total Spend (This Month)</CardDescription>
              <Wallet className="h-4 w-4 text-[#B54708]" />
            </div>
            <CardTitle className="font-mono-num text-2xl font-semibold">
              {formatCurrency(thisMonthSpend, currency)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-[11px] text-[#687282]">
              Current calendar month total
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>Total Spend (All Time)</CardDescription>
              <TrendingUp className="h-4 w-4 text-[#5B7C99]" />
            </div>
            <CardTitle className="font-mono-num text-2xl font-semibold">
              {formatCurrency(allTimeSpend, currency)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-[11px] text-[#687282]">
              Cumulative archived invoice spend
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>Total Invoices Stored</CardDescription>
              <Receipt className="h-4 w-4 text-[#4C7050]" />
            </div>
            <CardTitle className="font-mono-num text-2xl font-semibold">
              {totalInvoices}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-[11px] text-[#687282]">
              Deduplicated archival PDFs
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardDescription>Top Spending Category</CardDescription>
              <Award className="h-4 w-4 text-[#925419]" />
            </div>
            <CardTitle className="truncate text-xl font-semibold">
              {topCategory ? topCategory.category : "—"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-mono-num text-[11px] text-[#687282]">
              {topCategory
                ? `${formatCurrency(topCategory.amount, currency)} total`
                : "Upload invoices to see insights"}
            </p>
          </CardContent>
        </Card>
      </section>

      {/* Category Breakdown: Donut + Bar */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Category Share (Donut)</CardTitle>
            <CardDescription>
              Exact spend &amp; percentage share across categories
            </CardDescription>
          </CardHeader>
          <CardContent>
            {categoryBreakdown.length === 0 ? (
              <div className="flex h-64 items-center justify-center text-xs text-[#687282]">
                No spend data yet.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={categoryBreakdown}
                        dataKey="amount"
                        nameKey="category"
                        cx="50%"
                        cy="50%"
                        innerRadius={56}
                        outerRadius={86}
                        paddingAngle={2}
                      >
                        {categoryBreakdown.map((entry) => (
                          <Cell
                            key={entry.category}
                            fill={CATEGORY_COLORS[entry.category] || "#596270"}
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val: number) => formatCurrency(val, currency)}
                        contentStyle={{
                          borderRadius: 12,
                          border: "1px solid #E1E4E8",
                          fontSize: 12,
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-2">
                  {categoryBreakdown.map((c) => (
                    <div
                      key={c.category}
                      className="flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{
                            backgroundColor:
                              CATEGORY_COLORS[c.category] || "#596270",
                          }}
                        />
                        <span className="font-medium text-[#19212D]">
                          {c.category}
                        </span>
                      </div>
                      <div className="font-mono-num flex items-center gap-2.5 text-[#495567]">
                        <span>{formatCurrency(c.amount, currency)}</span>
                        <span className="w-11 text-right text-[11px] text-[#596270]">
                          {c.sharePct}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Category Spend Comparison</CardTitle>
            <CardDescription>
              Total expenditure by category ({currency})
            </CardDescription>
          </CardHeader>
          <CardContent>
            {categoryBreakdown.length === 0 ? (
              <div className="flex h-72 items-center justify-center text-xs text-[#687282]">
                No spend data yet.
              </div>
            ) : (
              <div className="h-80 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={categoryBreakdown}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 24, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#F1F3F6" />
                    <XAxis
                      type="number"
                      tick={{ fontSize: 11, fill: "#596270" }}
                    />
                    <YAxis
                      type="category"
                      dataKey="category"
                      width={130}
                      tick={{ fontSize: 11, fill: "#19212D" }}
                    />
                    <Tooltip
                      formatter={(val: number) => formatCurrency(val, currency)}
                      contentStyle={{
                        borderRadius: 12,
                        border: "1px solid #E1E4E8",
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="amount" radius={[0, 6, 6, 0]}>
                      {categoryBreakdown.map((entry) => (
                        <Cell
                          key={entry.category}
                          fill={CATEGORY_COLORS[entry.category] || "#B54708"}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Monthly Spend Trend + Top Vendors Leaderboard */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Monthly Spend Trend</CardTitle>
            <CardDescription>
              Month-over-month invoice expenditure trajectory
            </CardDescription>
          </CardHeader>
          <CardContent>
            {monthlyTrend.length === 0 ? (
              <div className="flex h-64 items-center justify-center text-xs text-[#687282]">
                No monthly trend data yet.
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={monthlyTrend}
                    margin={{ top: 10, right: 16, left: 8, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#F1F3F6" />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: "#596270" }}
                    />
                    <YAxis tick={{ fontSize: 11, fill: "#596270" }} />
                    <Tooltip
                      formatter={(val: number) => formatCurrency(val, currency)}
                      contentStyle={{
                        borderRadius: 12,
                        border: "1px solid #E1E4E8",
                        fontSize: 12,
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="amount"
                      stroke="#B54708"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: "#B54708", strokeWidth: 0 }}
                      activeDot={{ r: 6 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Top Vendors Leaderboard</CardTitle>
            <CardDescription>
              Highest cumulative spend by merchant
            </CardDescription>
          </CardHeader>
          <CardContent>
            {topVendors.length === 0 ? (
              <div className="flex h-64 items-center justify-center text-xs text-[#687282]">
                No vendors recorded yet.
              </div>
            ) : (
              <div className="space-y-3">
                {topVendors.map((v, idx) => (
                  <div
                    key={v.vendor}
                    className="flex items-center justify-between rounded-xl border border-[#F0EFEA] bg-[#FFFFFF] px-3.5 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="font-mono-num flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-semibold text-[#495567] border border-[#E1E4E8]">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#19212D]">
                          {v.vendor}
                        </p>
                        <p className="text-[11px] text-[#687282]">
                          {v.count} invoice{v.count === 1 ? "" : "s"} • Last{" "}
                          {v.lastDate}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono-num shrink-0 text-xs font-semibold text-[#19212D]">
                      {formatCurrency(v.amount, currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
