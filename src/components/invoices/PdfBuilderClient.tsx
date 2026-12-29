"use client";

import React, { useRef, useState } from "react";
import { toast } from "sonner";
import {
  Plus,
  Trash2,
  Download,
  RefreshCw,
  FilePlus2,
  Columns,
  Rows,
  Loader2,
  Upload,
  ArrowDownLeft,
  ArrowUpRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface VaultInvoiceOption {
  id: string;
  vendor_name: string;
  invoice_number: string | null;
  invoice_date: string;
  total_amount: number;
  currency: string;
}

export function PdfBuilderClient({
  vaultInvoices = [],
}: {
  vaultInvoices?: VaultInvoiceOption[];
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState("Tax Invoice / Custom Sheet");
  const [subtitle, setSubtitle] = useState("Generated with Folio PDF Builder");
  const [transactionType, setTransactionType] = useState<"BOUGHT" | "SOLD" | "">(
    ""
  );
  const [detectionReason, setDetectionReason] = useState<string>("");
  const [analyzing, setAnalyzing] = useState(false);
  const [selectedVaultId, setSelectedVaultId] = useState("");
  const [companyName, setCompanyName] = useState("My Business");
  const [customerName, setCustomerName] = useState("Client Name");
  const [documentNumber, setDocumentNumber] = useState("INV-2026-001");
  const [documentDate, setDocumentDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [currencySymbol, setCurrencySymbol] = useState("₹");
  const [taxRatePct, setTaxRatePct] = useState("18");
  const [notes, setNotes] = useState("Thank you for your business.");

  const [columns, setColumns] = useState<string[]>([
    "Item / Description",
    "Qty",
    "Unit Price",
    "Amount",
  ]);
  const [rows, setRows] = useState<string[][]>([
    ["A4 Printing Paper (Ream)", "5", "245.00", "1225.00"],
    ["Gel Pen Box (Blue)", "3", "120.00", "360.00"],
  ]);
  const [amountColumnIndex, setAmountColumnIndex] = useState<number>(3);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);

  function addColumn() {
    setColumns((prev) => [...prev, `Column ${prev.length + 1}`]);
    setRows((prev) => prev.map((r) => [...r, ""]));
  }

  function removeColumn(colIdx: number) {
    if (columns.length <= 1) {
      toast.error("At least 1 column is required.");
      return;
    }
    setColumns((prev) => prev.filter((_, i) => i !== colIdx));
    setRows((prev) => prev.map((r) => r.filter((_, i) => i !== colIdx)));
    if (amountColumnIndex === colIdx) setAmountColumnIndex(-1);
    else if (amountColumnIndex > colIdx)
      setAmountColumnIndex((idx) => idx - 1);
  }

  function updateColumnName(colIdx: number, name: string) {
    setColumns((prev) => prev.map((c, i) => (i === colIdx ? name : c)));
  }

  function addRow() {
    setRows((prev) => [...prev, new Array(columns.length).fill("")]);
  }

  function removeRow(rowIdx: number) {
    setRows((prev) => prev.filter((_, i) => i !== rowIdx));
  }

  function updateCell(rowIdx: number, colIdx: number, val: string) {
    setRows((prev) =>
      prev.map((r, ri) =>
        ri === rowIdx ? r.map((c, ci) => (ci === colIdx ? val : c)) : r
      )
    );
  }

  function applyAnalyzedInvoice(data: any) {
    if (data.transactionType) setTransactionType(data.transactionType);
    if (data.reason) setDetectionReason(data.reason);
    if (data.title) setTitle(data.title);
    if (data.subtitle) setSubtitle(data.subtitle);
    if (data.companyName !== undefined) setCompanyName(data.companyName);
    if (data.customerName !== undefined) setCustomerName(data.customerName);
    if (data.documentNumber !== undefined) setDocumentNumber(data.documentNumber);
    if (data.documentDate) setDocumentDate(data.documentDate);
    if (data.currencySymbol) setCurrencySymbol(data.currencySymbol);
    if (data.taxRatePct !== undefined) setTaxRatePct(String(data.taxRatePct));
    if (Array.isArray(data.columns) && data.columns.length > 0) {
      setColumns(data.columns);
    }
    if (Array.isArray(data.rows)) {
      setRows(data.rows);
    }
    if (typeof data.amountColumnIndex === "number") {
      setAmountColumnIndex(data.amountColumnIndex);
    }
  }

  async function handleAnalyzeVaultInvoice(invoiceId: string) {
    setSelectedVaultId(invoiceId);
    if (!invoiceId) return;
    setAnalyzing(true);
    try {
      const res = await fetch("/api/pdf-builder/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceId }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not analyze invoice.");
        return;
      }
      applyAnalyzedInvoice(data);
      toast.success(
        data.transactionType === "SOLD"
          ? "Detected: Sold by Company"
          : "Detected: Bought by Company"
      );
    } catch {
      toast.error("Network error while analyzing invoice.");
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleAnalyzeUploadedFile(file: File) {
    setAnalyzing(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch("/api/pdf-builder/analyze", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not analyze uploaded invoice.");
        return;
      }
      applyAnalyzedInvoice(data);
      toast.success(
        data.transactionType === "SOLD"
          ? "Detected: Sold by Company"
          : "Detected: Bought by Company"
      );
    } catch {
      toast.error("Network error while analyzing file.");
    } finally {
      setAnalyzing(false);
    }
  }

  async function generatePdf(download = false) {
    setGenerating(true);
    try {
      const res = await fetch("/api/pdf-builder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          subtitle,
          transactionType,
          companyName,
          customerName,
          documentNumber,
          documentDate,
          currencySymbol,
          taxRatePct: parseFloat(taxRatePct) || 0,
          notes,
          columns,
          rows,
          amountColumnIndex,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || "Failed to build PDF.");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });

      if (download) {
        const a = document.createElement("a");
        a.href = url;
        a.download = `${title.replace(/[^a-zA-Z0-9_-]+/g, "_") || "custom"}.pdf`;
        a.click();
      } else {
        toast.success("PDF preview updated.");
      }
    } catch {
      toast.error("Network error while generating PDF.");
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-6 py-8 animate-folio-in">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#D97757]">
            Customisable PDF Converter
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#1A1915]">
            Interactive PDF Table &amp; Invoice Builder
          </h1>
          <p className="mt-1 text-xs text-[#6B6961]">
            Freely add or delete columns, insert or remove item rows, edit
            every cell, and export a clean A4 PDF.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void generatePdf(false)}
            disabled={generating}
          >
            {generating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            Render Preview
          </Button>
          <Button
            type="button"
            onClick={() => void generatePdf(true)}
            disabled={generating}
          >
            <Download className="h-4 w-4" />
            Download PDF
          </Button>
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Editor Pane */}
        <div className="space-y-4 lg:col-span-7">
          <Card>
            <CardHeader className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-sm">
                  <FilePlus2 className="h-4 w-4 text-[#D97757]" />
                  Document Header &amp; Tax Settings
                </CardTitle>
                {transactionType === "BOUGHT" && (
                  <Badge variant="neutral" className="border-[#CFDCE6] bg-[#EEF3F7] text-[#3F5D78]">
                    <ArrowDownLeft className="h-3 w-3" />
                    Bought by Company (Purchase)
                  </Badge>
                )}
                {transactionType === "SOLD" && (
                  <Badge variant="default">
                    <ArrowUpRight className="h-3 w-3" />
                    Sold by Company (Sale)
                  </Badge>
                )}
              </div>

              {/* Analyze Uploaded Invoice -> Detect Bought vs Sold */}
              <div className="rounded-xl border border-[#E5E4DF] bg-[#FAF9F5] p-3 space-y-2">
                <p className="text-[11px] font-semibold text-[#1A1915]">
                  Import &amp; Detect Bought vs Sold from an Invoice
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedVaultId}
                    onChange={(e) => void handleAnalyzeVaultInvoice(e.target.value)}
                    disabled={analyzing}
                    className="h-8 min-w-[200px] flex-1 rounded-lg border border-[#E5E4DF] bg-white px-2.5 text-xs"
                  >
                    <option value="">Select an invoice from your Vault...</option>
                    {vaultInvoices.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.vendor_name} · {inv.invoice_date} ({inv.currency}{" "}
                        {inv.total_amount})
                      </option>
                    ))}
                  </select>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp,.docx,.xlsx,.txt"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleAnalyzeUploadedFile(f);
                      e.target.value = "";
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={analyzing}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {analyzing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    Upload Invoice
                  </Button>
                </div>
                {detectionReason && (
                  <p className="text-[11px] text-[#57544D]">{detectionReason}</p>
                )}
              </div>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1 sm:col-span-2">
                <Label>Transaction Type (Bought vs Sold)</Label>
                <select
                  value={transactionType}
                  onChange={(e) =>
                    setTransactionType(e.target.value as "BOUGHT" | "SOLD" | "")
                  }
                  className="flex h-9 w-full rounded-lg border border-[#E5E4DF] bg-white px-3 text-sm text-[#1A1915]"
                >
                  <option value="">Not specified</option>
                  <option value="BOUGHT">Bought by Company (Purchase / Expense)</option>
                  <option value="SOLD">Sold by Company (Sales Invoice)</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label>Document Title</Label>
                <Input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Subtitle</Label>
                <Input
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>From / Business Name</Label>
                <Input
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>To / Client Name</Label>
                <Input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Document #</Label>
                <Input
                  value={documentNumber}
                  onChange={(e) => setDocumentNumber(e.target.value)}
                  className="font-mono-num"
                />
              </div>
              <div className="space-y-1">
                <Label>Date</Label>
                <Input
                  type="date"
                  value={documentDate}
                  onChange={(e) => setDocumentDate(e.target.value)}
                  className="font-mono-num"
                />
              </div>
              <div className="space-y-1">
                <Label>Currency Symbol</Label>
                <Input
                  value={currencySymbol}
                  onChange={(e) => setCurrencySymbol(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Tax / GST (%)</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={taxRatePct}
                  onChange={(e) => setTaxRatePct(e.target.value)}
                  className="font-mono-num"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-sm">
                Editable Table ({rows.length} rows × {columns.length} cols)
              </CardTitle>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addColumn}
                >
                  <Columns className="h-3.5 w-3.5" />
                  Add Column
                </Button>
                <Button type="button" size="sm" onClick={addRow}>
                  <Rows className="h-3.5 w-3.5" />
                  Add Item Row
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr>
                    {columns.map((col, ci) => (
                      <th key={ci} className="p-1 text-left">
                        <div className="flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-[#FAF9F5] p-1">
                          <Input
                            value={col}
                            onChange={(e) =>
                              updateColumnName(ci, e.target.value)
                            }
                            className="h-7 border-0 bg-transparent px-1.5 text-xs font-semibold shadow-none focus-visible:ring-0"
                          />
                          <button
                            type="button"
                            onClick={() => removeColumn(ci)}
                            title="Delete column"
                            className="rounded p-1 text-[#96938A] hover:bg-[#F9EFEF] hover:text-[#B54545] cursor-pointer"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </th>
                    ))}
                    <th className="w-8 p-1" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, ri) => (
                    <tr key={ri}>
                      {columns.map((_, ci) => (
                        <td key={ci} className="p-1">
                          <Input
                            value={row[ci] ?? ""}
                            onChange={(e) => updateCell(ri, ci, e.target.value)}
                            className="h-8 text-xs"
                          />
                        </td>
                      ))}
                      <td className="p-1 text-center">
                        <button
                          type="button"
                          onClick={() => removeRow(ri)}
                          title="Delete row"
                          className="rounded p-1.5 text-[#96938A] hover:bg-[#F9EFEF] hover:text-[#B54545] cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#F0EFEA] pt-3 text-xs">
                <div className="flex items-center gap-2">
                  <Label>Auto-Sum Column:</Label>
                  <select
                    value={amountColumnIndex}
                    onChange={(e) =>
                      setAmountColumnIndex(Number(e.target.value))
                    }
                    className="h-8 rounded-lg border border-[#E5E4DF] bg-white px-2 text-xs"
                  >
                    <option value={-1}>None</option>
                    {columns.map((c, idx) => (
                      <option key={idx} value={idx}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={addRow}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Quick Add Row
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">Footer Notes</CardTitle>
            </CardHeader>
            <CardContent>
              <Textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Payment terms, notes, or remarks..."
              />
            </CardContent>
          </Card>
        </div>

        {/* Live PDF Preview Pane */}
        <div className="flex flex-col overflow-hidden rounded-2xl border border-[#E5E4DF] bg-white shadow-2xs lg:col-span-5">
          <div className="flex items-center justify-between border-b border-[#E5E4DF] bg-[#FAF9F5] px-4 py-3">
            <span className="text-xs font-semibold text-[#1A1915]">
              Live PDF Preview
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void generatePdf(false)}
              disabled={generating}
            >
              Refresh
            </Button>
          </div>
          <div className="min-h-[600px] flex-1 bg-[#EFECE5] p-3">
            {previewUrl ? (
              <iframe
                src={previewUrl}
                title="Custom PDF Preview"
                className="h-full min-h-[580px] w-full rounded-xl border border-[#E5E4DF] bg-white"
              />
            ) : (
              <div className="flex h-full min-h-[580px] flex-col items-center justify-center rounded-xl border border-dashed border-[#D4D2C9] bg-white/70 p-6 text-center">
                <p className="text-sm font-medium text-[#1A1915]">
                  Click &ldquo;Render Preview&rdquo; or &ldquo;Download PDF&rdquo;
                </p>
                <p className="mt-1 max-w-xs text-xs text-[#6B6961]">
                  Your customized table with all added/edited rows and columns
                  will render here as a clean A4 PDF.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
