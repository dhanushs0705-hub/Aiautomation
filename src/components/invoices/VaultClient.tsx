"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Search,
  Download,
  FileSpreadsheet,
  FileText,
  Trash2,
  Eye,
  Edit3,
  FilterX,
  MessageCircle,
  Globe,
  Loader2,
  Plus,
  ArrowDownLeft,
  ArrowUpRight,
} from "lucide-react";
import { INVOICE_CATEGORIES, CATEGORY_BG_CLASSES } from "@/lib/constants";
import { formatBytes, formatCurrency, formatShortDate } from "@/lib/utils";
import { useArtifactViewer } from "@/components/layout/ArtifactContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Invoice, InvoiceCategory, TransactionType } from "@/types/database";

function resolveTransactionType(inv: Invoice): TransactionType {
  if (inv.transaction_type === "sold" || inv.transaction_type === "bought") {
    return inv.transaction_type;
  }
  if (/^sale[_\-\s]/i.test(inv.original_filename || "")) {
    return "sold";
  }
  return "bought";
}

interface VaultClientProps {
  initialInvoices: Invoice[];
}

export function VaultClient({ initialInvoices }: VaultClientProps) {
  const { openArtifact } = useArtifactViewer();
  const [invoices, setInvoices] = useState<Invoice[]>(initialInvoices);
  const [loading, setLoading] = useState(false);

  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [minAmount, setMinAmount] = useState("");
  const [maxAmount, setMaxAmount] = useState("");
  const [sort, setSort] = useState("invoice_date_desc");
  const [txSection, setTxSection] = useState<"all" | "bought" | "sold">("all");

  const fetchFiltered = useCallback(async () => {
    setLoading(true);
    try {
      const sp = new URLSearchParams();
      if (q.trim()) sp.set("q", q.trim());
      if (category !== "all") sp.set("category", category);
      if (startDate) sp.set("startDate", startDate);
      if (endDate) sp.set("endDate", endDate);
      if (minAmount) sp.set("minAmount", minAmount);
      if (maxAmount) sp.set("maxAmount", maxAmount);
      if (sort) sp.set("sort", sort);

      const res = await fetch(`/api/invoices?${sp.toString()}`);
      const data = await res.json();
      if (res.ok && Array.isArray(data.invoices)) {
        setInvoices(data.invoices);
      }
    } catch {
      toast.error("Failed to filter invoices.");
    } finally {
      setLoading(false);
    }
  }, [q, category, startDate, endDate, minAmount, maxAmount, sort]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchFiltered();
    }, 260);
    return () => clearTimeout(timer);
  }, [fetchFiltered]);

  async function handleDelete(id: string, vendor: string) {
    if (!confirm(`Delete archived invoice from "${vendor}"? This removes the PDF from storage.`)) {
      return;
    }
    const res = await fetch(`/api/invoices/${id}`, { method: "DELETE" });
    if (!res.ok) {
      toast.error("Could not delete invoice.");
      return;
    }
    setInvoices((prev) => prev.filter((i) => i.id !== id));
    toast.success("Invoice deleted from vault.");
  }

  async function handleToggleTxType(inv: Invoice) {
    const current = resolveTransactionType(inv);
    const next: TransactionType = current === "bought" ? "sold" : "bought";
    setInvoices((prev) =>
      prev.map((i) => (i.id === inv.id ? { ...i, transaction_type: next } : i))
    );
    const res = await fetch(`/api/invoices/${inv.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transaction_type: next }),
    });
    if (!res.ok) {
      setInvoices((prev) =>
        prev.map((i) =>
          i.id === inv.id ? { ...i, transaction_type: current } : i
        )
      );
      toast.error("Run migration 0003 in Supabase SQL Editor to save Bought/Sold changes.");
      return;
    }
    toast.success(
      `Moved to ${next === "bought" ? "Bought by Company" : "Sold by Company"}.`
    );
  }

  function resetFilters() {
    setQ("");
    setCategory("all");
    setStartDate("");
    setEndDate("");
    setMinAmount("");
    setMaxAmount("");
    setSort("invoice_date_desc");
    setTxSection("all");
  }

  const boughtInvoices = invoices.filter(
    (i) => resolveTransactionType(i) === "bought"
  );
  const soldInvoices = invoices.filter(
    (i) => resolveTransactionType(i) === "sold"
  );
  const displayedInvoices =
    txSection === "bought"
      ? boughtInvoices
      : txSection === "sold"
        ? soldInvoices
        : invoices;

  const boughtTotal = boughtInvoices.reduce(
    (sum, i) => sum + Number(i.total_amount || 0),
    0
  );
  const soldTotal = soldInvoices.reduce(
    (sum, i) => sum + Number(i.total_amount || 0),
    0
  );

  const exportParams = new URLSearchParams();
  if (q.trim()) exportParams.set("q", q.trim());
  if (category !== "all") exportParams.set("category", category);
  if (startDate) exportParams.set("startDate", startDate);
  if (endDate) exportParams.set("endDate", endDate);

  const totalFilteredSpend = displayedInvoices.reduce(
    (sum, i) => sum + Number(i.total_amount || 0),
    0
  );

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-6 py-8">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#B54708]">
            Archival Repository
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#19212D]">
            Invoice Vault
          </h1>
          <p className="mt-1 text-xs text-[#596270]">
            {invoices.length} invoice(s) matching current filters • Total:{" "}
            <span className="font-mono-num font-semibold text-[#19212D]">
              {formatCurrency(totalFilteredSpend)}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <a href={`/api/invoices/export?format=csv&${exportParams.toString()}`}>
              <FileText className="h-3.5 w-3.5" />
              Export CSV
            </a>
          </Button>
          <Button variant="outline" size="sm" asChild>
            <a href={`/api/invoices/export?format=xlsx&${exportParams.toString()}`}>
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#4C7050]" />
              Export Excel
            </a>
          </Button>
          <Button size="sm" asChild>
            <Link href="/upload">
              <Plus className="h-3.5 w-3.5" />
              Upload Invoice
            </Link>
          </Button>
        </div>
      </header>

      {/* Two Sections: Bought by Company vs Sold by Company */}
      <Tabs
        value={txSection}
        onValueChange={(v) => setTxSection(v as "all" | "bought" | "sold")}
      >
        <TabsList className="h-auto flex-wrap gap-1 p-1">
          <TabsTrigger value="all" className="px-3.5 py-2">
            All Invoices ({invoices.length})
          </TabsTrigger>
          <TabsTrigger value="bought" className="gap-1.5 px-3.5 py-2">
            <ArrowDownLeft className="h-3.5 w-3.5 text-[#3F5D78]" />
            Bought by Company ({boughtInvoices.length}) ·{" "}
            <span className="font-mono-num">{formatCurrency(boughtTotal)}</span>
          </TabsTrigger>
          <TabsTrigger value="sold" className="gap-1.5 px-3.5 py-2">
            <ArrowUpRight className="h-3.5 w-3.5 text-[#B54708]" />
            Sold by Company ({soldInvoices.length}) ·{" "}
            <span className="font-mono-num">{formatCurrency(soldTotal)}</span>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {/* Filter Bar */}
      <section className="rounded-2xl border border-[#E1E4E8] bg-white p-4 shadow-2xs">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#687282]" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search vendor, invoice #, line items, summary..."
              className="pl-9"
            />
          </div>

          <div className="md:col-span-2">
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger>
                <SelectValue placeholder="Category" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Categories</SelectItem>
                {INVOICE_CATEGORIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="md:col-span-2">
            <Input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              title="From date"
              className="font-mono-num text-xs"
            />
          </div>

          <div className="md:col-span-2">
            <Input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              title="To date"
              className="font-mono-num text-xs"
            />
          </div>

          <div className="md:col-span-2">
            <Select value={sort} onValueChange={setSort}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="invoice_date_desc">Newest First</SelectItem>
                <SelectItem value="invoice_date_asc">Oldest First</SelectItem>
                <SelectItem value="amount_desc">Highest Amount</SelectItem>
                <SelectItem value="amount_asc">Lowest Amount</SelectItem>
                <SelectItem value="vendor_asc">Vendor A–Z</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Amount Range + Reset */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#F0EFEA] pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-[#596270]">
              Amount Range:
            </span>
            <Input
              type="number"
              placeholder="Min"
              value={minAmount}
              onChange={(e) => setMinAmount(e.target.value)}
              className="h-8 w-24 text-xs font-mono-num"
            />
            <span className="text-xs text-[#687282]">–</span>
            <Input
              type="number"
              placeholder="Max"
              value={maxAmount}
              onChange={(e) => setMaxAmount(e.target.value)}
              className="h-8 w-24 text-xs font-mono-num"
            />
          </div>

          <div className="flex items-center gap-2">
            {loading && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B54708]" />
            )}
            <Button variant="ghost" size="sm" onClick={resetFilters}>
              <FilterX className="h-3.5 w-3.5" />
              Clear Filters
            </Button>
          </div>
        </div>
      </section>

      {/* Invoices Table */}
      <section className="overflow-hidden rounded-2xl border border-[#E1E4E8] bg-white shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E1E4E8] bg-[#FFFFFF] text-[11px] font-semibold uppercase tracking-wider text-[#596270]">
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Vendor &amp; Summary</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-right">PDF</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EFEA]">
              {displayedInvoices.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-6 py-14 text-center text-xs text-[#596270]"
                  >
                    No invoices found in this section.{" "}
                    <Link
                      href="/upload"
                      className="font-medium text-[#B54708] hover:underline"
                    >
                      Upload an invoice
                    </Link>
                    .
                  </td>
                </tr>
              ) : (
                displayedInvoices.map((inv) => {
                  const txType = resolveTransactionType(inv);
                  return (
                  <tr
                    key={inv.id}
                    className="group transition-colors hover:bg-[#FFFFFF]/80"
                  >
                    <td className="whitespace-nowrap px-4 py-3.5 font-mono-num text-xs text-[#495567]">
                      {formatShortDate(inv.invoice_date)}
                    </td>
                    <td className="max-w-md px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/vault/${inv.id}`}
                          className="font-medium text-[#19212D] hover:text-[#B54708]"
                        >
                          {inv.vendor_name}
                        </Link>
                        {inv.invoice_number && (
                          <span className="font-mono-num rounded bg-[#F7F8FA] px-1.5 py-0.5 text-[10px] text-[#596270]">
                            #{inv.invoice_number}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 line-clamp-1 text-xs text-[#596270]">
                        {inv.executive_summary}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <button
                        type="button"
                        onClick={() => void handleToggleTxType(inv)}
                        title="Click to switch between Bought by Company and Sold by Company"
                        className="cursor-pointer"
                      >
                        {txType === "sold" ? (
                          <Badge variant="default">
                            <ArrowUpRight className="h-3 w-3" />
                            Sold
                          </Badge>
                        ) : (
                          <Badge className="border-[#CFDCE6] bg-[#EEF3F7] text-[#3F5D78]">
                            <ArrowDownLeft className="h-3 w-3" />
                            Bought
                          </Badge>
                        )}
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      <Badge
                        className={
                          CATEGORY_BG_CLASSES[inv.category as InvoiceCategory] ||
                          ""
                        }
                      >
                        {inv.category}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-xs text-[#596270]">
                      {inv.source === "whatsapp" ? (
                        <span className="inline-flex items-center gap-1 text-[#4C7050]">
                          <MessageCircle className="h-3.5 w-3.5" />
                          WhatsApp
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <Globe className="h-3.5 w-3.5 text-[#687282]" />
                          Web
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono-num font-semibold text-[#19212D]">
                      {formatCurrency(Number(inv.total_amount), inv.currency)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right font-mono-num text-[11px] text-[#687282]">
                      {formatBytes(inv.file_size_bytes, 1)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="Preview PDF Artifact"
                          onClick={() => openArtifact(inv.id, inv)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="Edit Details"
                          asChild
                        >
                          <Link href={`/vault/${inv.id}`}>
                            <Edit3 className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="Download PDF"
                          asChild
                        >
                          <a href={`/api/invoices/${inv.id}/pdf?download=1`}>
                            <Download className="h-3.5 w-3.5" />
                          </a>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          title="Delete Invoice"
                          onClick={() => handleDelete(inv.id, inv.vendor_name)}
                          className="text-[#687282] hover:text-[#B54545]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
