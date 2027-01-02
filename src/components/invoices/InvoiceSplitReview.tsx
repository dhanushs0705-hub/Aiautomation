"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Save,
  Download,
  ExternalLink,
  Plus,
  Trash2,
  Loader2,
  Sparkles,
  CheckCircle2,
  ArrowLeft,
  ArrowDownLeft,
  ArrowUpRight,
} from "lucide-react";
import { INVOICE_CATEGORIES, CATEGORY_BG_CLASSES } from "@/lib/constants";
import { formatBytes, formatCurrency } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type {
  Invoice,
  InvoiceCategory,
  LineItem,
  TransactionType,
} from "@/types/database";

interface InvoiceSplitReviewProps {
  invoice: Invoice;
  onUpdated?: (updated: Invoice) => void;
  showBackToVault?: boolean;
}

export function InvoiceSplitReview({
  invoice: initialInvoice,
  onUpdated,
  showBackToVault = false,
}: InvoiceSplitReviewProps) {
  const router = useRouter();
  const [invoice, setInvoice] = useState<Invoice>(initialInvoice);
  const [vendorName, setVendorName] = useState(initialInvoice.vendor_name);
  const [invoiceNumber, setInvoiceNumber] = useState(
    initialInvoice.invoice_number || ""
  );
  const [invoiceDate, setInvoiceDate] = useState(initialInvoice.invoice_date);
  const [currency, setCurrency] = useState(initialInvoice.currency || "INR");
  const [subtotal, setSubtotal] = useState(String(initialInvoice.subtotal ?? 0));
  const [taxAmount, setTaxAmount] = useState(
    String(initialInvoice.tax_amount ?? 0)
  );
  const [totalAmount, setTotalAmount] = useState(
    String(initialInvoice.total_amount ?? 0)
  );
  const [category, setCategory] = useState<InvoiceCategory>(
    initialInvoice.category
  );
  const [transactionType, setTransactionType] = useState<TransactionType>(
    initialInvoice.transaction_type === "sold" ||
      /^sale[_\-\s]/i.test(initialInvoice.original_filename || "")
      ? "sold"
      : "bought"
  );
  const [counterpartyName, setCounterpartyName] = useState<string>(
    initialInvoice.counterparty_name ||
      (initialInvoice.transaction_type === "sold" ? "" : initialInvoice.vendor_name)
  );
  const [summary, setSummary] = useState(initialInvoice.executive_summary);
  const [lineItems, setLineItems] = useState<LineItem[]>(
    Array.isArray(initialInvoice.line_items) ? initialInvoice.line_items : []
  );
  const [saving, setSaving] = useState(false);

  const pdfUrl = `/api/invoices/${invoice.id}/pdf`;
  const downloadUrl = `/api/invoices/${invoice.id}/pdf?download=1`;
  const confidencePct = Math.round(
    (Number(invoice.confidence_score) || 0.9) * 100
  );

  function updateLineItem(
    index: number,
    field: keyof LineItem,
    value: string
  ) {
    setLineItems((prev) =>
      prev.map((item, i) => {
        if (i !== index) return item;
        if (field === "description") {
          return { ...item, description: value };
        }
        const num = parseFloat(value) || 0;
        const next = { ...item, [field]: num };
        if (field === "qty" || field === "unit_price") {
          next.total = Number((next.qty * next.unit_price).toFixed(2));
        }
        return next;
      })
    );
  }

  function addLineItem() {
    setLineItems((prev) => [
      ...prev,
      { description: "", qty: 1, unit_price: 0, total: 0 },
    ]);
  }

  function removeLineItem(index: number) {
    setLineItems((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/invoices/${invoice.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          vendor_name: vendorName.trim(),
          invoice_number: invoiceNumber.trim() || null,
          invoice_date: invoiceDate,
          currency: currency.trim().toUpperCase() || "INR",
          subtotal: parseFloat(subtotal) || 0,
          tax_amount: parseFloat(taxAmount) || 0,
          total_amount: parseFloat(totalAmount) || 0,
          category,
          transaction_type: transactionType,
          counterparty_name: counterpartyName.trim() || null,
          executive_summary: summary.trim(),
          line_items: lineItems.filter((l) => l.description.trim().length > 0),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to save edits.");
        return;
      }
      setInvoice(data.invoice);
      onUpdated?.(data.invoice);
      toast.success("Invoice fields updated & re-indexed.");
      router.refresh();
    } catch {
      toast.error("Network error while saving invoice.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 animate-folio-in">
      {/* Left Pane: AI Structured Summary & Editable Fields */}
      <form
        onSubmit={handleSave}
        className="flex flex-col space-y-5 rounded-2xl border border-[#E1E4E8] bg-white p-6 shadow-2xs lg:col-span-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E1E4E8] pb-4">
          <div className="space-y-1">
            {showBackToVault && (
              <Link
                href="/vault"
                className="mb-1 inline-flex items-center gap-1 text-xs font-medium text-[#596270] hover:text-[#19212D]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Vault
              </Link>
            )}
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#B54708]" />
              <h2 className="font-display text-lg font-semibold text-[#19212D]">
                Extracted Invoice Details
              </h2>
            </div>
            <p className="text-xs text-[#596270]">
              Review or refine any AI-extracted field. Changes immediately
              update search &amp; spend analytics.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {transactionType === "sold" ? (
              <Badge variant="default">
                <ArrowUpRight className="h-3 w-3" />
                Sold by Company
              </Badge>
            ) : (
              <Badge className="border-[#CFDCE6] bg-[#EEF3F7] text-[#3F5D78]">
                <ArrowDownLeft className="h-3 w-3" />
                Bought by Company
              </Badge>
            )}
            <Badge className={CATEGORY_BG_CLASSES[category] || ""}>
              {category}
            </Badge>
            <Badge variant="success">
              <CheckCircle2 className="h-3 w-3" />
              {confidencePct}% conf.
            </Badge>
          </div>
        </div>

        {/* Bought / Sold Direction Banner */}
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
            transactionType === "sold"
              ? "border-[#F0D1C5] bg-[#FFF1E7]/60 text-[#8F3E24]"
              : "border-[#CFDCE6] bg-[#EEF3F7]/70 text-[#2F4A63]"
          }`}
        >
          <span>
            {transactionType === "sold" ? (
              <>
                <strong>Sold by Company</strong> to{" "}
                <strong>{counterpartyName || "Customer"}</strong>
              </>
            ) : (
              <>
                <strong>Bought by Company</strong> from{" "}
                <strong>{counterpartyName || vendorName}</strong>
              </>
            )}
          </span>
        </div>

        {/* Transaction Type & Counterparty */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Transaction Type</Label>
            <Select
              value={transactionType}
              onValueChange={(v) => setTransactionType(v as TransactionType)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="bought">Bought by Company (Purchase)</SelectItem>
                <SelectItem value="sold">Sold by Company (Sale)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="inv-counterparty">
              {transactionType === "sold"
                ? "Sold To (Buyer / Customer)"
                : "Bought From (Seller / Vendor)"}
            </Label>
            <Input
              id="inv-counterparty"
              value={counterpartyName}
              onChange={(e) => setCounterpartyName(e.target.value)}
              placeholder={
                transactionType === "sold"
                  ? "Customer / Buyer name"
                  : "Seller / Vendor name"
              }
            />
          </div>
        </div>

        {/* Core Metadata Grid */}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="inv-vendor">Vendor Name</Label>
            <Input
              id="inv-vendor"
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="inv-number">Invoice / Receipt #</Label>
            <Input
              id="inv-number"
              value={invoiceNumber}
              onChange={(e) => setInvoiceNumber(e.target.value)}
              placeholder="Optional"
              className="font-mono-num"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="inv-date">Invoice Date</Label>
            <Input
              id="inv-date"
              type="date"
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
              required
              className="font-mono-num"
            />
          </div>
          <div className="space-y-1.5">
            <Label>Category</Label>
            <Select
              value={category}
              onValueChange={(v) => setCategory(v as InvoiceCategory)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {INVOICE_CATEGORIES.map((cat) => (
                  <SelectItem key={cat} value={cat}>
                    {cat}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Monetary Breakdown */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="space-y-1.5">
            <Label htmlFor="inv-currency">Currency</Label>
            <Input
              id="inv-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              maxLength={5}
              className="font-mono-num"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="inv-subtotal">Subtotal</Label>
            <Input
              id="inv-subtotal"
              type="number"
              step="0.01"
              value={subtotal}
              onChange={(e) => setSubtotal(e.target.value)}
              className="font-mono-num"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="inv-tax">Tax</Label>
            <Input
              id="inv-tax"
              type="number"
              step="0.01"
              value={taxAmount}
              onChange={(e) => setTaxAmount(e.target.value)}
              className="font-mono-num"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="inv-total">Total</Label>
            <Input
              id="inv-total"
              type="number"
              step="0.01"
              value={totalAmount}
              onChange={(e) => setTotalAmount(e.target.value)}
              className="font-mono-num font-semibold"
              required
            />
          </div>
        </div>

        {/* Executive Summary */}
        <div className="space-y-1.5">
          <Label htmlFor="inv-summary">Executive Summary</Label>
          <Textarea
            id="inv-summary"
            rows={5}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            required
          />
        </div>

        {/* Line Items */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>Line Items ({lineItems.length})</Label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={addLineItem}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Item
            </Button>
          </div>
          <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
            {lineItems.length === 0 ? (
              <p className="rounded-lg border border-dashed border-[#E1E4E8] py-4 text-center text-xs text-[#687282]">
                No individual line items extracted. Click &ldquo;Add Item&rdquo;
                to add manually.
              </p>
            ) : (
              lineItems.map((item, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-12 items-center gap-2 rounded-lg border border-[#E1E4E8] bg-[#FFFFFF] p-2"
                >
                  <Input
                    value={item.description}
                    onChange={(e) =>
                      updateLineItem(idx, "description", e.target.value)
                    }
                    placeholder="Item description"
                    className="col-span-5 h-8 text-xs"
                  />
                  <Input
                    type="number"
                    step="0.01"
                    value={item.qty}
                    onChange={(e) => updateLineItem(idx, "qty", e.target.value)}
                    placeholder="Qty"
                    className="col-span-2 h-8 text-xs font-mono-num"
                  />
                  <Input
                    type="number"
                    step="0.01"
                    value={item.unit_price}
                    onChange={(e) =>
                      updateLineItem(idx, "unit_price", e.target.value)
                    }
                    placeholder="Unit"
                    className="col-span-2 h-8 text-xs font-mono-num"
                  />
                  <Input
                    type="number"
                    step="0.01"
                    value={item.total}
                    onChange={(e) =>
                      updateLineItem(idx, "total", e.target.value)
                    }
                    placeholder="Total"
                    className="col-span-2 h-8 text-xs font-mono-num"
                  />
                  <button
                    type="button"
                    onClick={() => removeLineItem(idx)}
                    className="col-span-1 flex h-8 items-center justify-center rounded-md text-[#687282] hover:bg-[#F9EFEF] hover:text-[#B54545] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E1E4E8] pt-4">
          <div className="text-[11px] text-[#687282]">
            PDF Size:{" "}
            <span className="font-mono-num font-medium text-[#19212D]">
              {formatBytes(invoice.file_size_bytes)}
            </span>{" "}
            • Source:{" "}
            <span className="font-medium text-[#19212D]">
              {invoice.source === "whatsapp" ? "WhatsApp" : "Web Upload"}
            </span>
          </div>
          <Button type="submit" disabled={saving}>
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Save Changes
          </Button>
        </div>
      </form>

      {/* Right Pane: Rendered Archival PDF Artifact Preview */}
      <div className="flex flex-col overflow-hidden rounded-2xl border border-[#E1E4E8] bg-white shadow-2xs lg:col-span-6">
        <div className="flex items-center justify-between border-b border-[#E1E4E8] bg-[#FFFFFF] px-5 py-3.5">
          <div>
            <p className="text-xs font-semibold text-[#19212D]">
              Archival PDF Artifact
            </p>
            <p className="text-[11px] text-[#596270]">
              {invoice.original_filename} •{" "}
              {formatCurrency(
                Number(totalAmount) || Number(invoice.total_amount),
                currency
              )}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <a href={pdfUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="h-3.5 w-3.5" />
                Open
              </a>
            </Button>
            <Button variant="dark" size="sm" asChild>
              <a href={downloadUrl}>
                <Download className="h-3.5 w-3.5" />
                Download PDF
              </a>
            </Button>
          </div>
        </div>
        <div className="min-h-[560px] flex-1 bg-[#F1F3F6] p-3">
          <iframe
            key={invoice.id}
            src={`${pdfUrl}#toolbar=1&navpanes=0`}
            title="Archival Invoice PDF Preview"
            className="h-full min-h-[540px] w-full rounded-xl border border-[#E1E4E8] bg-white"
          />
        </div>
      </div>
    </div>
  );
}
