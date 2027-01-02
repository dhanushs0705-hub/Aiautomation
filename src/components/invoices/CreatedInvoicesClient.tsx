"use client";

import React, { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Search,
  Download,
  Share2,
  Trash2,
  Edit3,
  Plus,
  Eye,
  ReceiptText,
  X,
} from "lucide-react";
import { formatCurrency, formatShortDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { CreatedInvoice, CreatedInvoiceStatus } from "@/types/database";

export function CreatedInvoicesClient({
  initialInvoices,
}: {
  initialInvoices: CreatedInvoice[];
}) {
  const [invoices, setInvoices] = useState<CreatedInvoice[]>(initialInvoices);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "paid" | "unpaid">(
    "all"
  );
  const [previewInvoice, setPreviewInvoice] = useState<CreatedInvoice | null>(
    null
  );

  async function handleTogglePaid(inv: CreatedInvoice) {
    const nextStatus: CreatedInvoiceStatus =
      inv.status === "paid" ? "unpaid" : "paid";
    const res = await fetch(`/api/voice-invoices/${inv.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: nextStatus }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || "Could not update status.");
      return;
    }
    setInvoices((prev) =>
      prev.map((x) => (x.id === inv.id ? data.invoice : x))
    );
    toast.success(`Marked ${inv.invoice_number} as ${nextStatus.toUpperCase()}.`);
  }

  async function handleDelete(inv: CreatedInvoice) {
    if (!confirm(`Delete created invoice ${inv.invoice_number}?`)) return;
    const res = await fetch(`/api/voice-invoices/${inv.id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      toast.error("Failed to delete invoice.");
      return;
    }
    setInvoices((prev) => prev.filter((x) => x.id !== inv.id));
    if (previewInvoice?.id === inv.id) setPreviewInvoice(null);
    toast.success(`Deleted ${inv.invoice_number}.`);
  }

  function shareOnWhatsApp(inv: CreatedInvoice) {
    const lines = [
      `*Invoice ${inv.invoice_number}* from *${inv.business_snapshot?.business_name || "My Business"}*`,
      `Customer: ${inv.customer}`,
      `Date: ${inv.invoice_date}`,
      "",
      ...inv.items.map(
        (it) =>
          `• ${it.name} (${it.qty} × ₹${it.unit_price}) = ₹${it.line_total.toFixed(2)}`
      ),
      "",
      `Total: *₹${Number(inv.total_amount).toFixed(2)}* (${inv.status.toUpperCase()})`,
    ].join("\n");

    const phone = (inv.customer_phone || "").replace(/[^\d]/g, "");
    const url = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(lines)}`
      : `https://wa.me/?text=${encodeURIComponent(lines)}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  const filtered = invoices.filter((inv) => {
    if (statusFilter !== "all" && inv.status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      inv.customer.toLowerCase().includes(q) ||
      inv.invoice_number.toLowerCase().includes(q) ||
      (inv.notes || "").toLowerCase().includes(q)
    );
  });

  const totalBilled = invoices.reduce(
    (s, i) => s + Number(i.total_amount || 0),
    0
  );
  const paidTotal = invoices
    .filter((i) => i.status === "paid")
    .reduce((s, i) => s + Number(i.total_amount || 0), 0);
  const unpaidTotal = invoices
    .filter((i) => i.status === "unpaid")
    .reduce((s, i) => s + Number(i.total_amount || 0), 0);

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8 animate-folio-in">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#B54708]">
            Outgoing Bills
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#19212D]">
            Created Invoices
          </h1>
          <p className="mt-1 text-xs text-[#596270]">
            All invoices you created by voice or form—stored separately from
            your uploaded expense bills.
          </p>
        </div>

        <Button size="sm" asChild>
          <Link href="/create-invoice">
            <Plus className="h-3.5 w-3.5" />
            Create New Invoice
          </Link>
        </Button>
      </header>

      {/* Summary KPIs */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <p className="text-xs text-[#596270]">Total Billed ({invoices.length})</p>
            <CardTitle className="font-mono-num text-2xl">
              {formatCurrency(totalBilled)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <p className="text-xs text-[#596270]">Paid</p>
            <CardTitle className="font-mono-num text-2xl text-[#3F6343]">
              {formatCurrency(paidTotal)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <p className="text-xs text-[#596270]">Unpaid / Pending</p>
            <CardTitle className="font-mono-num text-2xl text-[#993B08]">
              {formatCurrency(unpaidTotal)}
            </CardTitle>
          </CardHeader>
        </Card>
      </section>

      {/* Search & Status Filter */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#687282]" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer, invoice #, notes..."
              className="pl-9"
            />
          </div>
          <div className="flex items-center gap-1.5">
            {(["all", "unpaid", "paid"] as const).map((st) => (
              <Button
                key={st}
                type="button"
                size="sm"
                variant={statusFilter === st ? "default" : "outline"}
                onClick={() => setStatusFilter(st)}
                className="capitalize"
              >
                {st}
              </Button>
            ))}
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-y border-[#E1E4E8] bg-[#FFFFFF] text-[11px] font-semibold uppercase tracking-wider text-[#596270]">
                  <th className="px-4 py-3">Invoice #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Items</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EFEA]">
                {filtered.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-6 py-14 text-center text-xs text-[#596270]"
                    >
                      No created invoices found.{" "}
                      <Link
                        href="/create-invoice"
                        className="font-medium text-[#B54708] hover:underline"
                      >
                        Create your first voice invoice
                      </Link>
                      .
                    </td>
                  </tr>
                ) : (
                  filtered.map((inv) => (
                    <tr key={inv.id} className="hover:bg-[#FFFFFF]/80">
                      <td className="px-4 py-3.5 font-mono-num font-semibold text-[#19212D]">
                        {inv.invoice_number}
                      </td>
                      <td className="px-4 py-3.5 font-mono-num text-[#495567]">
                        {formatShortDate(inv.invoice_date)}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-[#19212D]">
                          {inv.customer}
                        </div>
                        {inv.customer_phone && (
                          <div className="font-mono-num text-[11px] text-[#687282]">
                            {inv.customer_phone}
                          </div>
                        )}
                      </td>
                      <td className="max-w-xs px-4 py-3.5 text-[#596270]">
                        <span className="line-clamp-1">
                          {inv.items
                            .map((it) => `${it.name} (${it.qty})`)
                            .join(", ")}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => void handleTogglePaid(inv)}
                          className="cursor-pointer"
                          title="Click to toggle Paid / Unpaid"
                        >
                          <Badge
                            variant={
                              inv.status === "paid" ? "success" : "default"
                            }
                          >
                            {inv.status.toUpperCase()}
                          </Badge>
                        </button>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono-num font-semibold text-[#19212D]">
                        {formatCurrency(Number(inv.total_amount))}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="Preview PDF"
                            onClick={() => setPreviewInvoice(inv)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="Edit Invoice"
                            asChild
                          >
                            <Link href={`/create-invoice?edit=${inv.id}`}>
                              <Edit3 className="h-3.5 w-3.5" />
                            </Link>
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="Download PDF"
                            asChild
                          >
                            <a
                              href={`/api/voice-invoices/${inv.id}/pdf?download=1`}
                            >
                              <Download className="h-3.5 w-3.5" />
                            </a>
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="Share on WhatsApp"
                            onClick={() => shareOnWhatsApp(inv)}
                          >
                            <Share2 className="h-3.5 w-3.5 text-[#4C7050]" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="Delete Invoice"
                            onClick={() => void handleDelete(inv)}
                            className="text-[#687282] hover:text-[#B54545]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Slide-Over PDF Preview */}
      {previewInvoice && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-[#19212D]/20 backdrop-blur-[1px]"
            onClick={() => setPreviewInvoice(null)}
          />
          <aside className="relative z-10 flex h-full w-full max-w-2xl flex-col border-l border-[#E1E4E8] bg-[#FFFFFF] shadow-2xl">
            <header className="flex items-center justify-between border-b border-[#E1E4E8] bg-white px-5 py-4">
              <div className="flex items-center gap-2">
                <ReceiptText className="h-4 w-4 text-[#B54708]" />
                <span className="font-display text-base font-semibold text-[#19212D]">
                  {previewInvoice.invoice_number} — {previewInvoice.customer}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" asChild>
                  <a
                    href={`/api/voice-invoices/${previewInvoice.id}/pdf?download=1`}
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download
                  </a>
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setPreviewInvoice(null)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </header>
            <div className="flex-1 bg-[#F1F3F6] p-3">
              <iframe
                src={`/api/voice-invoices/${previewInvoice.id}/pdf`}
                title="Created Invoice PDF"
                className="h-full w-full rounded-xl border border-[#E1E4E8] bg-white"
              />
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
