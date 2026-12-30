"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRightCircle,
  CheckCircle2,
  ClipboardList,
  Download,
  Edit3,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { calculateInvoiceTotals } from "@/lib/voice-invoice-calc";
import type { BusinessSnapshot, Estimate, EstimateStatus } from "@/types/database";

interface LineDraft {
  name: string;
  qty: string;
  unit_price: string;
}

interface EstimatesClientProps {
  initialBusiness: BusinessSnapshot;
}

export function EstimatesClient({ initialBusiness }: EstimatesClientProps) {
  const [needsMigration, setNeedsMigration] = useState(false);
  const [loading, setLoading] = useState(true);
  const [estimates, setEstimates] = useState<Estimate[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | EstimateStatus>("all");

  // Form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [estimateNumber, setEstimateNumber] = useState("");
  const [estimateDate, setEstimateDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [validUntil, setValidUntil] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 15);
    return d.toISOString().slice(0, 10);
  });
  const [customer, setCustomer] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [gstPercent, setGstPercent] = useState("0");
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState<EstimateStatus>("draft");
  const [items, setItems] = useState<LineDraft[]>([
    { name: "", qty: "1", unit_price: "" },
  ]);
  const [saving, setSaving] = useState(false);
  const [convertingId, setConvertingId] = useState<string | null>(null);

  const fetchEstimates = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/estimates");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load estimates");
      if (data.needsMigration) {
        setNeedsMigration(true);
        setEstimates([]);
        return;
      }
      setNeedsMigration(false);
      const list = (data.estimates ?? []) as Estimate[];
      setEstimates(list);
      if (!editingId) {
        const maxNum = list.reduce((max, e) => {
          const m = String(e.estimate_number || "").match(/(\d+)$/);
          const n = m ? parseInt(m[1], 10) : 0;
          return n > max ? n : max;
        }, 0);
        setEstimateNumber(`EST-${String(maxNum + 1).padStart(4, "0")}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load estimates");
    } finally {
      setLoading(false);
    }
  }, [editingId]);

  useEffect(() => {
    fetchEstimates();
  }, [fetchEstimates]);

  const liveTotals = useMemo(() => {
    const validItems = items
      .filter((i) => i.name.trim() !== "")
      .map((i) => ({
        name: i.name.trim(),
        qty: Math.max(0.01, Number(i.qty) || 0),
        unit_price: Math.max(0, Number(i.unit_price) || 0),
      }));
    if (validItems.length === 0) {
      return { items: [], subtotal: 0, gst_percent: Number(gstPercent) || 0, gst_amount: 0, total_amount: 0 };
    }
    return calculateInvoiceTotals(validItems, Number(gstPercent) || 0);
  }, [items, gstPercent]);

  const resetForm = (list = estimates) => {
    setEditingId(null);
    const maxNum = list.reduce((max, e) => {
      const m = String(e.estimate_number || "").match(/(\d+)$/);
      const n = m ? parseInt(m[1], 10) : 0;
      return n > max ? n : max;
    }, 0);
    setEstimateNumber(`EST-${String(maxNum + 1).padStart(4, "0")}`);
    setEstimateDate(new Date().toISOString().slice(0, 10));
    const d = new Date();
    d.setDate(d.getDate() + 15);
    setValidUntil(d.toISOString().slice(0, 10));
    setCustomer("");
    setCustomerPhone("");
    setGstPercent("0");
    setNotes("");
    setStatus("draft");
    setItems([{ name: "", qty: "1", unit_price: "" }]);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customer.trim()) return toast.error("Customer name is required");
    const parsedItems = items
      .filter((i) => i.name.trim() !== "")
      .map((i) => ({
        name: i.name.trim(),
        qty: Number(i.qty),
        unit_price: Number(i.unit_price),
      }));
    if (parsedItems.length === 0) {
      return toast.error("Add at least one item");
    }
    if (parsedItems.some((i) => !Number.isFinite(i.qty) || i.qty <= 0 || !Number.isFinite(i.unit_price) || i.unit_price < 0)) {
      return toast.error("Check item quantities and unit prices");
    }

    setSaving(true);
    try {
      const payload = {
        ...(editingId ? { id: editingId } : {}),
        estimate_number: estimateNumber.trim() || undefined,
        estimate_date: estimateDate,
        valid_until: validUntil || null,
        customer: customer.trim(),
        customer_phone: customerPhone.trim() || null,
        items: parsedItems,
        gst_percent: Number(gstPercent) || 0,
        notes: notes.trim() || null,
        status,
      };
      const res = await fetch("/api/estimates", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save estimate");
      toast.success(editingId ? "Estimate updated" : "Estimation bill created");
      resetForm();
      await fetchEstimates();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (est: Estimate) => {
    setEditingId(est.id);
    setEstimateNumber(est.estimate_number);
    setEstimateDate(est.estimate_date);
    setValidUntil(est.valid_until ?? "");
    setCustomer(est.customer);
    setCustomerPhone(est.customer_phone ?? "");
    setGstPercent(String(est.gst_percent ?? 0));
    setNotes(est.notes ?? "");
    setStatus(est.status);
    setItems(
      est.items.map((i) => ({
        name: i.name,
        qty: String(i.qty),
        unit_price: String(i.unit_price),
      }))
    );
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleDelete = async (id: string) => {
    try {
      const res = await fetch(`/api/estimates?id=${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed");
      toast.success("Estimate deleted");
      await fetchEstimates();
    } catch {
      toast.error("Could not delete estimate");
    }
  };

  const handleConvert = async (est: Estimate) => {
    setConvertingId(est.id);
    try {
      const res = await fetch(`/api/estimates/${est.id}/convert`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Conversion failed");
      toast.success(
        `Converted to Invoice ${data.invoice?.invoice_number || ""}!`
      );
      await fetchEstimates();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not convert");
    } finally {
      setConvertingId(null);
    }
  };

  const shareWhatsApp = (est: Estimate) => {
    const lines = est.items
      .map((i) => `• ${i.name} × ${i.qty} = ₹${Number(i.line_total).toFixed(2)}`)
      .join("\n");
    const msg = `*ESTIMATION BILL ${est.estimate_number}*\nFrom: ${initialBusiness.business_name}\nTo: ${est.customer}\nDate: ${est.estimate_date}${est.valid_until ? ` (Valid until ${est.valid_until})` : ""}\n\n${lines}\n\nSubtotal: ₹${Number(est.subtotal).toFixed(2)}\nGST (${est.gst_percent}%): ₹${Number(est.gst_amount).toFixed(2)}\n*Estimated Total: ₹${Number(est.total_amount).toFixed(2)}*`;
    const phone = (est.customer_phone || "").replace(/\D/g, "");
    window.open(
      `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`,
      "_blank"
    );
  };

  const filteredEstimates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return estimates.filter((e) => {
      if (statusFilter !== "all" && e.status !== statusFilter) return false;
      if (q) {
        const hay = `${e.estimate_number} ${e.customer} ${e.notes ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [estimates, search, statusFilter]);

  if (needsMigration) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-16">
        <div className="rounded-2xl border border-[#E5E4DF] bg-white p-8 text-center shadow-sm">
          <ClipboardList className="mx-auto mb-3 h-10 w-10 text-[#D97757]" />
          <h2 className="text-xl font-semibold text-[#1C1917]">
            Run Estimates Migration in Supabase
          </h2>
          <p className="mt-2 text-sm text-[#6B6A65]">
            Paste and run{" "}
            <code className="rounded bg-[#F4F2EC] px-1.5 py-0.5 text-xs text-[#1C1917]">
              supabase/migrations/0008_estimates.sql
            </code>{" "}
            in your Supabase SQL Editor, then click Retry.
          </p>
          <button
            onClick={fetchEstimates}
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#D97757] px-4 py-2 text-sm font-medium text-white hover:bg-[#c56747]"
          >
            <RefreshCw className="h-4 w-4" />
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF9F5] px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#1C1917]">
              Estimation Bill
            </h1>
            <p className="text-sm text-[#6B6A65]">
              Create non-binding quotes &amp; estimates, share PDF/WhatsApp, and convert accepted quotes into Tax Invoices in 1 click.
            </p>
          </div>
          {editingId && (
            <button
              onClick={() => resetForm()}
              className="rounded-lg border border-[#E5E4DF] bg-white px-3 py-1.5 text-xs font-medium text-[#1C1917]"
            >
              + New Estimate
            </button>
          )}
        </div>

        {/* Split-Pane Builder + Live Preview */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Form */}
          <form
            onSubmit={handleSave}
            className="space-y-4 rounded-xl border border-[#E5E4DF] bg-white p-5 lg:col-span-7"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="block text-xs font-medium text-[#6B6A65]">
                  Estimate #
                </label>
                <input
                  value={estimateNumber}
                  onChange={(e) => setEstimateNumber(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E5E4DF] px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6B6A65]">
                  Estimate Date
                </label>
                <input
                  type="date"
                  value={estimateDate}
                  onChange={(e) => setEstimateDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6B6A65]">
                  Valid Until
                </label>
                <input
                  type="date"
                  value={validUntil}
                  onChange={(e) => setValidUntil(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[#6B6A65]">
                  Customer Name *
                </label>
                <input
                  required
                  value={customer}
                  onChange={(e) => setCustomer(e.target.value)}
                  placeholder="e.g. Ramesh Enterprises"
                  className="mt-1 w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6B6A65]">
                  Customer Phone (optional)
                </label>
                <input
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="e.g. 9876543210"
                  className="mt-1 w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                />
              </div>
            </div>

            {/* Line Items */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#1C1917]">
                  Estimated Items
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setItems((prev) => [
                      ...prev,
                      { name: "", qty: "1", unit_price: "" },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#D97757] hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Item
                </button>
              </div>
              {items.map((item, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2">
                  <input
                    value={item.name}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, name: e.target.value } : row
                        )
                      )
                    }
                    placeholder="Item description"
                    className="col-span-6 rounded-lg border border-[#E5E4DF] px-3 py-1.5 text-sm"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={item.qty}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, qty: e.target.value } : row
                        )
                      )
                    }
                    placeholder="Qty"
                    className="col-span-2 rounded-lg border border-[#E5E4DF] px-2 py-1.5 font-mono text-sm"
                  />
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={item.unit_price}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((row, i) =>
                          i === idx ? { ...row, unit_price: e.target.value } : row
                        )
                      )
                    }
                    placeholder="Rate ₹"
                    className="col-span-3 rounded-lg border border-[#E5E4DF] px-2 py-1.5 font-mono text-sm"
                  />
                  <button
                    type="button"
                    disabled={items.length === 1}
                    onClick={() =>
                      setItems((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="col-span-1 flex items-center justify-center text-[#8A8882] hover:text-rose-600 disabled:opacity-30"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[#6B6A65]">
                  GST %
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max="100"
                  value={gstPercent}
                  onChange={(e) => setGstPercent(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E5E4DF] px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6B6A65]">
                  Status
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as EstimateStatus)}
                  className="mt-1 w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm capitalize"
                >
                  <option value="draft">Draft</option>
                  <option value="sent">Sent</option>
                  <option value="accepted">Accepted</option>
                  <option value="rejected">Rejected</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6B6A65]">
                Notes / Terms
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Prices valid for 15 days. 50% advance on order confirmation."
                className="mt-1 w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#D97757] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#c56747] disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {editingId ? "Update Estimation Bill" : "Save Estimation Bill"}
            </button>
          </form>

          {/* Right: Live Preview */}
          <div className="rounded-xl border border-[#E5E4DF] bg-white p-6 lg:col-span-5">
            <div className="border-b-2 border-[#D97757] pb-3 flex items-start justify-between">
              <div>
                <p className="text-base font-semibold text-[#1C1917]">
                  {initialBusiness.business_name}
                </p>
                {initialBusiness.business_phone && (
                  <p className="text-xs text-[#6B6A65]">
                    Ph: {initialBusiness.business_phone}
                  </p>
                )}
              </div>
              <div className="text-right">
                <span className="rounded bg-[#FDF8F5] px-2 py-0.5 text-[11px] font-semibold uppercase text-[#D97757]">
                  Estimation Bill
                </span>
                <p className="mt-1 font-mono text-xs text-[#5C5B57]">
                  {estimateNumber || "EST-0001"}
                </p>
              </div>
            </div>

            <div className="mt-4 flex justify-between text-xs text-[#5C5B57]">
              <div>
                <p className="font-semibold text-[#1C1917]">
                  To: {customer || "Customer Name"}
                </p>
                {customerPhone && <p>Ph: {customerPhone}</p>}
              </div>
              <div className="text-right font-mono">
                <p>Date: {estimateDate}</p>
                {validUntil && <p>Valid: {validUntil}</p>}
              </div>
            </div>

            <div className="mt-4 border-t border-[#E5E4DF] pt-3">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-[#6B6A65]">
                    <th className="py-1 text-left">Item</th>
                    <th className="py-1 text-right">Qty</th>
                    <th className="py-1 text-right">Rate</th>
                    <th className="py-1 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EFEA]">
                  {liveTotals.items.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-4 text-center text-[#8A8882]">
                        Add items on the left to preview
                      </td>
                    </tr>
                  ) : (
                    liveTotals.items.map((it, idx) => (
                      <tr key={idx}>
                        <td className="py-1.5 text-[#1C1917]">{it.name}</td>
                        <td className="py-1.5 text-right font-mono">{it.qty}</td>
                        <td className="py-1.5 text-right font-mono">
                          ₹{it.unit_price.toFixed(2)}
                        </td>
                        <td className="py-1.5 text-right font-mono font-medium">
                          ₹{it.line_total.toFixed(2)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="mt-4 space-y-1 border-t border-[#E5E4DF] pt-3 text-xs">
              <div className="flex justify-between text-[#6B6A65]">
                <span>Subtotal</span>
                <span className="font-mono">₹{liveTotals.subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-[#6B6A65]">
                <span>GST ({liveTotals.gst_percent}%)</span>
                <span className="font-mono">₹{liveTotals.gst_amount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between pt-1 text-sm font-semibold text-[#1C1917]">
                <span>Estimated Total</span>
                <span className="font-mono text-[#D97757]">
                  ₹{liveTotals.total_amount.toFixed(2)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Saved Estimates List */}
        <div className="rounded-xl border border-[#E5E4DF] bg-white p-5">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-base font-semibold text-[#1C1917]">
              Saved Estimation Bills ({filteredEstimates.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2 h-4 w-4 text-[#8A8882]" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search estimate or customer..."
                  className="rounded-lg border border-[#E5E4DF] bg-[#FAF9F5] py-1.5 pl-9 pr-3 text-xs"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
                className="rounded-lg border border-[#E5E4DF] px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Statuses</option>
                <option value="draft">Draft</option>
                <option value="sent">Sent</option>
                <option value="accepted">Accepted</option>
                <option value="rejected">Rejected</option>
                <option value="converted">Converted</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-10 text-sm text-[#6B6A65]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading estimates...
            </div>
          ) : filteredEstimates.length === 0 ? (
            <p className="py-10 text-center text-sm text-[#6B6A65]">
              No estimation bills found. Create one above!
            </p>
          ) : (
            <div className="space-y-3">
              {filteredEstimates.map((est) => (
                <div
                  key={est.id}
                  className="flex flex-col gap-3 rounded-xl border border-[#E5E4DF] p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-[#1C1917]">
                        {est.estimate_number}
                      </span>
                      <span className="text-sm font-medium text-[#1C1917]">
                        • {est.customer}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${
                          est.status === "converted"
                            ? "bg-emerald-100 text-emerald-800"
                            : est.status === "accepted"
                              ? "bg-blue-100 text-blue-800"
                              : est.status === "rejected"
                                ? "bg-rose-100 text-rose-800"
                                : "bg-[#F4F2EC] text-[#5C5B57]"
                        }`}
                      >
                        {est.status}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[#6B6A65]">
                      Date: {est.estimate_date}
                      {est.valid_until ? ` • Valid until ${est.valid_until}` : ""} •{" "}
                      <span className="font-mono font-semibold text-[#1C1917]">
                        ₹{Number(est.total_amount).toFixed(2)}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={`/api/estimates/${est.id}/pdf`}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1C1917] hover:bg-[#FAF9F5]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      PDF
                    </a>
                    <button
                      onClick={() => shareWhatsApp(est)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-white px-2.5 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      WhatsApp
                    </button>

                    {est.status !== "converted" ? (
                      <>
                        <button
                          onClick={() => handleEdit(est)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E5E4DF] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1C1917] hover:bg-[#FAF9F5]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          disabled={convertingId === est.id}
                          onClick={() => handleConvert(est)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#1C1917] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#333] disabled:opacity-60"
                        >
                          <ArrowRightCircle className="h-3.5 w-3.5" />
                          {convertingId === est.id
                            ? "Converting..."
                            : "Convert to Invoice"}
                        </button>
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Converted
                      </span>
                    )}

                    <button
                      onClick={() => handleDelete(est.id)}
                      className="rounded-lg p-1.5 text-[#8A8882] hover:bg-rose-50 hover:text-rose-600"
                      title="Delete Estimate"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
