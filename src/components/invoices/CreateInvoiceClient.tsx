"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Mic,
  Square,
  Send,
  Plus,
  Trash2,
  Download,
  Share2,
  Building2,
  CheckCircle2,
  Loader2,
  Search,
  Edit3,
  AlertCircle,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { calculateInvoiceTotals } from "@/lib/voice-invoice-calc";
import { formatCurrency, formatShortDate } from "@/lib/utils";
import type {
  BusinessSnapshot,
  CreatedInvoice,
  CreatedInvoiceStatus,
  VoiceDraftItem,
} from "@/types/database";

interface CreateInvoiceClientProps {
  initialBusiness: BusinessSnapshot;
  initialInvoices: CreatedInvoice[];
  initialEditInvoice?: CreatedInvoice | null;
  nextInvoiceNumber: string;
}

const MAX_RECORD_SECONDS = 60;

export function CreateInvoiceClient({
  initialBusiness,
  initialInvoices,
  initialEditInvoice = null,
  nextInvoiceNumber: initialNextNum,
}: CreateInvoiceClientProps) {
  // Business Settings
  const [business, setBusiness] = useState<BusinessSnapshot>(initialBusiness);
  const [bizOpen, setBizOpen] = useState(false);
  const [savingBiz, setSavingBiz] = useState(false);

  // Voice Recorder State
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [parsing, setParsing] = useState(false);
  const [fallbackText, setFallbackText] = useState("");
  const [transcript, setTranscript] = useState(
    initialEditInvoice?.transcript || ""
  );

  // Invoice Draft Form State
  const [editingId, setEditingId] = useState<string | null>(
    initialEditInvoice?.id || null
  );
  const [invoiceNumber, setInvoiceNumber] = useState(
    initialEditInvoice?.invoice_number || initialNextNum
  );
  const [invoiceDate, setInvoiceDate] = useState(
    initialEditInvoice?.invoice_date || new Date().toISOString().slice(0, 10)
  );
  const [customer, setCustomer] = useState(initialEditInvoice?.customer || "");
  const [customerPhone, setCustomerPhone] = useState(
    initialEditInvoice?.customer_phone || ""
  );
  const [items, setItems] = useState<VoiceDraftItem[]>(
    initialEditInvoice
      ? initialEditInvoice.items.map((it) => ({
          name: it.name,
          qty: it.qty,
          unit_price: it.unit_price,
        }))
      : []
  );
  const [gstPercent, setGstPercent] = useState<string>(
    initialEditInvoice ? String(initialEditInvoice.gst_percent) : "0"
  );
  const [notes, setNotes] = useState(initialEditInvoice?.notes || "");
  const [status, setStatus] = useState<CreatedInvoiceStatus>(
    initialEditInvoice?.status || "unpaid"
  );
  const [savingInvoice, setSavingInvoice] = useState(false);

  // Saved History
  const [history, setHistory] = useState<CreatedInvoice[]>(initialInvoices);
  const [historySearch, setHistorySearch] = useState("");
  const [lastSavedInvoice, setLastSavedInvoice] =
    useState<CreatedInvoice | null>(initialEditInvoice);

  const computed = useMemo(() => {
    const gstNum = parseFloat(gstPercent);
    return calculateInvoiceTotals(
      items,
      Number.isFinite(gstNum) ? gstNum : 0
    );
  }, [items, gstPercent]);

  const hasDraftContent =
    Boolean(customer.trim()) || items.length > 0 || Boolean(notes.trim());

  const currentDraftPayload = useMemo(
    () =>
      hasDraftContent
        ? {
            customer: customer.trim() || null,
            customer_phone: customerPhone.trim() || null,
            items: items.map((i) => ({
              name: i.name || "Item",
              qty: i.qty,
              unit_price: i.unit_price,
            })),
            gst_percent: parseFloat(gstPercent) || null,
            notes: notes.trim() || null,
          }
        : null,
    [hasDraftContent, customer, customerPhone, items, gstPercent, notes]
  );

  // Cleanup mic stream on unmount
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  function applyParsedDraft(data: {
    transcript: string;
    draft: {
      customer: string | null;
      customer_phone: string | null;
      items: VoiceDraftItem[];
      gst_percent: number | null;
      notes: string | null;
    };
  }) {
    setTranscript(data.transcript);
    setCustomer(data.draft.customer ?? "");
    setCustomerPhone(data.draft.customer_phone ?? "");
    setItems(data.draft.items ?? []);
    setGstPercent(
      data.draft.gst_percent !== null && data.draft.gst_percent !== undefined
        ? String(data.draft.gst_percent)
        : "0"
    );
    setNotes(data.draft.notes ?? "");
  }

  async function startRecording() {
    if (
      typeof window === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      toast.error(
        "Voice recording is not supported in this browser. Use the text box below."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredTypes = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ];
      const mimeType =
        preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || "";

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);

        const blobType = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: blobType });
        if (blob.size < 200) {
          toast.error("Recorded audio was empty. Please speak clearly and try again.");
          return;
        }

        const ext = blobType.includes("mp4")
          ? "mp4"
          : blobType.includes("ogg")
            ? "ogg"
            : "webm";
        const file = new File([blob], `voice-invoice.${ext}`, {
          type: blobType,
        });

        await parseAudioFile(file);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
      setSeconds(0);

      timerRef.current = setInterval(() => {
        setSeconds((prev) => {
          if (prev + 1 >= MAX_RECORD_SECONDS) {
            stopRecording();
            return MAX_RECORD_SECONDS;
          }
          return prev + 1;
        });
      }, 1000);
    } catch (err: unknown) {
      const name = (err as { name?: string })?.name;
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        toast.error(
          "Microphone permission denied. Please allow mic access or use the text box below."
        );
      } else {
        toast.error("Could not access microphone. Use the text box below.");
      }
    }
  }

  function stopRecording() {
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.stop();
    }
  }

  async function parseAudioFile(file: File) {
    setParsing(true);
    try {
      const formData = new FormData();
      formData.append("audio", file);
      if (currentDraftPayload) {
        formData.append("currentDraft", JSON.stringify(currentDraftPayload));
      }

      const res = await fetch("/api/voice-invoices/parse", {
        method: "POST",
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not parse voice recording.");
        return;
      }
      applyParsedDraft(data);
      toast.success("Voice invoice draft updated.");
    } catch {
      toast.error("Network error while processing voice.");
    } finally {
      setParsing(false);
    }
  }

  async function parseTextFallback(e: React.FormEvent) {
    e.preventDefault();
    if (!fallbackText.trim()) return;
    setParsing(true);
    try {
      const res = await fetch("/api/voice-invoices/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: fallbackText.trim(),
          currentDraft: currentDraftPayload,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not parse invoice text.");
        return;
      }
      applyParsedDraft(data);
      setFallbackText("");
      toast.success("Draft updated from text.");
    } catch {
      toast.error("Network error while parsing text.");
    } finally {
      setParsing(false);
    }
  }

  function addEmptyItem() {
    setItems((prev) => [...prev, { name: "", qty: 1, unit_price: 0 }]);
  }

  function updateItem(
    idx: number,
    field: keyof VoiceDraftItem,
    raw: string
  ) {
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        if (field === "name") return { ...it, name: raw };
        const parsed = raw.trim() === "" ? null : Number(raw);
        return {
          ...it,
          [field]: parsed !== null && Number.isFinite(parsed) ? parsed : null,
        };
      })
    );
  }

  function removeItem(idx: number) {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  }

  function resetDraft() {
    setEditingId(null);
    setCustomer("");
    setCustomerPhone("");
    setItems([]);
    setGstPercent("0");
    setNotes("");
    setTranscript("");
    setStatus("unpaid");
    setLastSavedInvoice(null);
    const maxNum = history.reduce((max, inv) => {
      const m = inv.invoice_number.match(/(\d+)$/);
      const n = m ? parseInt(m[1], 10) : 0;
      return n > max ? n : max;
    }, 0);
    setInvoiceNumber(`INV-${String(maxNum + 1).padStart(4, "0")}`);
    setInvoiceDate(new Date().toISOString().slice(0, 10));
  }

  async function handleConfirmAndSave(e: React.FormEvent) {
    e.preventDefault();
    if (!customer.trim()) {
      toast.error("Customer name is required.");
      return;
    }
    if (items.length === 0) {
      toast.error("Add at least one item before saving.");
      return;
    }
    const incomplete = items.some(
      (i) => !i.name.trim() || i.qty === null || i.qty <= 0 || i.unit_price === null
    );
    if (incomplete) {
      toast.error("Fill in missing item names, quantities, and unit prices.");
      return;
    }

    setSavingInvoice(true);
    try {
      const payload = {
        invoice_number: invoiceNumber.trim(),
        invoice_date: invoiceDate,
        customer: customer.trim(),
        customer_phone: customerPhone.trim() || null,
        items: items.map((i) => ({
          name: i.name.trim(),
          qty: Number(i.qty),
          unit_price: Number(i.unit_price),
        })),
        gst_percent: parseFloat(gstPercent) || 0,
        notes: notes.trim() || null,
        status,
        transcript: transcript || null,
      };

      const res = await fetch(
        editingId ? `/api/voice-invoices/${editingId}` : "/api/voice-invoices",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Failed to save invoice.");
        return;
      }

      const saved = data.invoice as CreatedInvoice;
      setLastSavedInvoice(saved);
      setEditingId(saved.id);
      setHistory((prev) => {
        const without = prev.filter((x) => x.id !== saved.id);
        return [saved, ...without];
      });
      toast.success(
        `Invoice ${saved.invoice_number} saved (${formatCurrency(Number(saved.total_amount))})!`
      );
    } catch {
      toast.error("Network error while saving invoice.");
    } finally {
      setSavingInvoice(false);
    }
  }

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
    setHistory((prev) =>
      prev.map((x) => (x.id === inv.id ? data.invoice : x))
    );
    if (lastSavedInvoice?.id === inv.id) setLastSavedInvoice(data.invoice);
    toast.success(`Marked ${inv.invoice_number} as ${nextStatus.toUpperCase()}.`);
  }

  async function handleDeleteInvoice(inv: CreatedInvoice) {
    if (!confirm(`Delete created invoice ${inv.invoice_number}?`)) return;
    const res = await fetch(`/api/voice-invoices/${inv.id}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      toast.error("Failed to delete invoice.");
      return;
    }
    setHistory((prev) => prev.filter((x) => x.id !== inv.id));
    if (editingId === inv.id) resetDraft();
    toast.success(`Deleted ${inv.invoice_number}.`);
  }

  function loadIntoEditor(inv: CreatedInvoice) {
    setEditingId(inv.id);
    setLastSavedInvoice(inv);
    setInvoiceNumber(inv.invoice_number);
    setInvoiceDate(inv.invoice_date);
    setCustomer(inv.customer);
    setCustomerPhone(inv.customer_phone || "");
    setItems(
      inv.items.map((it) => ({
        name: it.name,
        qty: it.qty,
        unit_price: it.unit_price,
      }))
    );
    setGstPercent(String(inv.gst_percent));
    setNotes(inv.notes || "");
    setStatus(inv.status);
    setTranscript(inv.transcript || "");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function saveBusinessSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingBiz(true);
    try {
      const res = await fetch("/api/profile/business", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(business),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Could not save business settings.");
        return;
      }
      setBusiness(data.business);
      setBizOpen(false);
      toast.success("Business details saved.");
    } finally {
      setSavingBiz(false);
    }
  }

  function shareOnWhatsApp(inv: CreatedInvoice) {
    const lines = [
      `*Invoice ${inv.invoice_number}* from *${inv.business_snapshot?.business_name || business.business_name}*`,
      `Customer: ${inv.customer}`,
      `Date: ${inv.invoice_date}`,
      "",
      ...inv.items.map(
        (it) => `• ${it.name} (${it.qty} × ₹${it.unit_price}) = ₹${it.line_total.toFixed(2)}`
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

  const filteredHistory = history.filter((inv) => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return true;
    return (
      inv.customer.toLowerCase().includes(q) ||
      inv.invoice_number.toLowerCase().includes(q)
    );
  });

  const missingCustomer = !customer.trim();
  const formattedTimer = `00:${String(seconds).padStart(2, "0")} / 01:00`;

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6 px-4 py-6 sm:px-6 sm:py-8 animate-folio-in">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#D97757]">
            Voice-to-Invoice Generator
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#1A1915]">
            Create Invoice
          </h1>
          <p className="mt-1 text-xs text-[#6B6961]">
            Speak in English, Hindi, Kannada, or a mix. Drafts are saved only
            when you confirm, separate from your uploaded expense bills.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setBizOpen(true)}>
            <Building2 className="h-3.5 w-3.5 text-[#D97757]" />
            Business Settings
          </Button>
          <Button variant="ghost" size="sm" onClick={resetDraft}>
            <Plus className="h-3.5 w-3.5" />
            New Blank Draft
          </Button>
        </div>
      </header>

      {/* Voice Recorder + Text Fallback Card */}
      <Card>
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              {!recording ? (
                <Button
                  type="button"
                  size="lg"
                  onClick={startRecording}
                  disabled={parsing}
                  className="rounded-xl px-5"
                >
                  <Mic className="h-4 w-4" />
                  {hasDraftContent ? "Record Edit" : "Record Voice"}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="lg"
                  variant="destructive"
                  onClick={stopRecording}
                  className="rounded-xl px-5"
                >
                  <Square className="h-4 w-4 fill-current" />
                  Stop Recording
                </Button>
              )}

              <div className="flex items-center gap-2">
                {recording && (
                  <span className="h-2.5 w-2.5 rounded-full bg-[#B54545] animate-ping" />
                )}
                <span className="font-mono-num text-xs font-semibold text-[#1A1915]">
                  {formattedTimer}
                </span>
                {parsing && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#D97757]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Transcribing &amp; extracting...
                  </span>
                )}
              </div>
            </div>

            <p className="text-[11px] text-[#6B6961]">
              Try: &ldquo;Bill Ramesh for 3 notebooks at 40 each and 2 pens at
              10&rdquo;
            </p>
          </div>

          {/* Fallback Text Box */}
          <form onSubmit={parseTextFallback} className="flex gap-2">
            <Input
              value={fallbackText}
              onChange={(e) => setFallbackText(e.target.value)}
              placeholder='Or type here: "Bill Ramesh for 3 notebooks at 40 each" or "add 5 markers at 20 each"...'
              disabled={parsing}
            />
            <Button
              type="submit"
              variant="outline"
              disabled={parsing || !fallbackText.trim()}
            >
              <Send className="h-3.5 w-3.5" />
              Parse
            </Button>
          </form>

          {transcript && (
            <div className="rounded-xl border border-[#E5E4DF] bg-[#FAF9F5] px-3.5 py-2.5 text-xs">
              <span className="font-semibold text-[#6B6961]">Transcript: </span>
              <span className="text-[#1A1915]">&ldquo;{transcript}&rdquo;</span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Main Split: Left Invoice Form | Right Live Preview */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Form */}
        <form
          onSubmit={handleConfirmAndSave}
          className="space-y-4 rounded-2xl border border-[#E5E4DF] bg-white p-5 shadow-2xs lg:col-span-7"
        >
          <div className="flex items-center justify-between border-b border-[#E5E4DF] pb-3">
            <h2 className="flex items-center gap-2 font-display text-base font-semibold text-[#1A1915]">
              <Sparkles className="h-4 w-4 text-[#D97757]" />
              {editingId ? `Editing ${invoiceNumber}` : "Draft Invoice"}
            </h2>
            <select
              value={status}
              onChange={(e) =>
                setStatus(e.target.value as CreatedInvoiceStatus)
              }
              className="h-8 rounded-lg border border-[#E5E4DF] bg-[#FAF9F5] px-2.5 text-xs font-medium"
            >
              <option value="unpaid">Unpaid</option>
              <option value="paid">Paid</option>
            </select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label>Invoice Number</Label>
              <Input
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                className="font-mono-num"
                required
              />
            </div>
            <div className="space-y-1">
              <Label>Invoice Date</Label>
              <Input
                type="date"
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
                className="font-mono-num"
                required
              />
            </div>
            <div className="space-y-1">
              <Label className="flex items-center justify-between">
                <span>Customer Name *</span>
                {missingCustomer && (
                  <span className="inline-flex items-center gap-1 text-[10px] text-[#B8864E]">
                    <AlertCircle className="h-3 w-3" /> Missing
                  </span>
                )}
              </Label>
              <Input
                value={customer}
                onChange={(e) => setCustomer(e.target.value)}
                placeholder="e.g. Ramesh"
                className={
                  missingCustomer
                    ? "border-[#E7A977] bg-[#FFFBF5]"
                    : undefined
                }
                required
              />
            </div>
            <div className="space-y-1">
              <Label>Customer Phone (for WhatsApp)</Label>
              <Input
                value={customerPhone}
                onChange={(e) => setCustomerPhone(e.target.value)}
                placeholder="+919876543210"
                className="font-mono-num"
              />
            </div>
          </div>

          {/* Items */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Line Items ({items.length})</Label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={addEmptyItem}
              >
                <Plus className="h-3.5 w-3.5" />
                Add Item
              </Button>
            </div>

            {items.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#D4D2C9] py-6 text-center text-xs text-[#96938A]">
                Record voice, type a prompt, or click &ldquo;Add Item&rdquo;.
              </div>
            ) : (
              <div className="space-y-2">
                {items.map((it, idx) => {
                  const missingQty = it.qty === null || it.qty <= 0;
                  const missingPrice = it.unit_price === null;
                  return (
                    <div
                      key={idx}
                      className="grid grid-cols-12 items-center gap-2 rounded-xl border border-[#E5E4DF] bg-[#FAF9F5] p-2"
                    >
                      <Input
                        value={it.name}
                        onChange={(e) => updateItem(idx, "name", e.target.value)}
                        placeholder="Item name"
                        className="col-span-5 h-8 text-xs"
                      />
                      <Input
                        type="number"
                        step="0.01"
                        value={it.qty ?? ""}
                        onChange={(e) => updateItem(idx, "qty", e.target.value)}
                        placeholder="Qty"
                        className={`col-span-3 h-8 text-xs font-mono-num ${
                          missingQty ? "border-[#E7A977] bg-[#FFFBF5]" : ""
                        }`}
                      />
                      <Input
                        type="number"
                        step="0.01"
                        value={it.unit_price ?? ""}
                        onChange={(e) =>
                          updateItem(idx, "unit_price", e.target.value)
                        }
                        placeholder="Price ₹"
                        className={`col-span-3 h-8 text-xs font-mono-num ${
                          missingPrice ? "border-[#E7A977] bg-[#FFFBF5]" : ""
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => removeItem(idx)}
                        className="col-span-1 flex h-8 items-center justify-center rounded-md text-[#96938A] hover:bg-[#F9EFEF] hover:text-[#B54545] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label>GST (%)</Label>
              <Input
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={gstPercent}
                onChange={(e) => setGstPercent(e.target.value)}
                className="font-mono-num"
              />
            </div>
            <div className="space-y-1 sm:col-span-2">
              <Label>Notes</Label>
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Payment terms or delivery notes"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E4DF] pt-4">
            <div className="text-xs text-[#6B6961]">
              Calculated Total:{" "}
              <strong className="font-mono-num text-base text-[#1A1915]">
                {formatCurrency(computed.total_amount)}
              </strong>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {lastSavedInvoice && (
                <>
                  <Button variant="outline" size="sm" asChild>
                    <a
                      href={`/api/voice-invoices/${lastSavedInvoice.id}/pdf?download=1`}
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download PDF
                    </a>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => shareOnWhatsApp(lastSavedInvoice)}
                  >
                    <Share2 className="h-3.5 w-3.5 text-[#4C7050]" />
                    WhatsApp
                  </Button>
                </>
              )}
              <Button type="submit" disabled={savingInvoice}>
                {savingInvoice ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                {editingId ? "Update Saved Invoice" : "Confirm & Save Invoice"}
              </Button>
            </div>
          </div>
        </form>

        {/* Live Invoice Preview */}
        <Card className="lg:col-span-5">
          <CardHeader className="border-b border-[#E5E4DF] bg-[#FAF9F5]">
            <div className="flex items-start justify-between">
              <div>
                <CardTitle className="text-base">
                  {business.business_name || "My Business"}
                </CardTitle>
                {business.business_address && (
                  <p className="mt-0.5 text-[11px] text-[#6B6961]">
                    {business.business_address}
                  </p>
                )}
                {(business.business_phone || business.business_gstin) && (
                  <p className="text-[11px] text-[#6B6961]">
                    {business.business_phone}
                    {business.business_gstin
                      ? ` · GSTIN: ${business.business_gstin}`
                      : ""}
                  </p>
                )}
              </div>
              <Badge variant={status === "paid" ? "success" : "default"}>
                {invoiceNumber} · {status.toUpperCase()}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 p-5 text-xs">
            <div className="flex justify-between">
              <div>
                <span className="text-[#6B6961]">Bill To: </span>
                <strong className="text-[#1A1915]">
                  {customer || "Customer Name"}
                </strong>
                {customerPhone && (
                  <p className="font-mono-num text-[11px] text-[#6B6961]">
                    {customerPhone}
                  </p>
                )}
              </div>
              <div className="text-right font-mono-num text-[#6B6961]">
                {invoiceDate}
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-[#E5E4DF]">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#FAF9F5] text-[10px] uppercase text-[#6B6961]">
                  <tr>
                    <th className="px-3 py-2">Item</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Rate</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0EFEA]">
                  {computed.items.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-3 py-6 text-center text-[#96938A]"
                      >
                        No items yet
                      </td>
                    </tr>
                  ) : (
                    computed.items.map((it, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-2 font-medium text-[#1A1915]">
                          {it.name || "—"}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {it.qty}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num">
                          {formatCurrency(it.unit_price)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono-num font-semibold">
                          {formatCurrency(it.line_total)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="space-y-1 border-t border-[#E5E4DF] pt-3 text-right font-mono-num">
              <p className="text-[#6B6961]">
                Subtotal: {formatCurrency(computed.subtotal)}
              </p>
              <p className="text-[#6B6961]">
                GST ({computed.gst_percent}%):{" "}
                {formatCurrency(computed.gst_amount)}
              </p>
              <p className="text-base font-bold text-[#D97757]">
                Total: {formatCurrency(computed.total_amount)}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Created Invoices History */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">
              Created Invoices History ({history.length})
            </CardTitle>
            <p className="text-xs text-[#6B6961]">
              Stored separately from uploaded expense bills.
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#96938A]" />
            <Input
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
              placeholder="Search customer or INV #..."
              className="pl-9"
            />
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-y border-[#E5E4DF] bg-[#FAF9F5] text-[11px] font-semibold uppercase text-[#6B6961]">
                  <th className="px-4 py-3">Invoice #</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0EFEA]">
                {filteredHistory.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-10 text-center text-[#96938A]"
                    >
                      No created invoices yet.
                    </td>
                  </tr>
                ) : (
                  filteredHistory.map((inv) => (
                    <tr key={inv.id} className="hover:bg-[#FAF9F5]/70">
                      <td className="px-4 py-3 font-mono-num font-semibold text-[#1A1915]">
                        {inv.invoice_number}
                      </td>
                      <td className="px-4 py-3 font-mono-num text-[#6B6961]">
                        {formatShortDate(inv.invoice_date)}
                      </td>
                      <td className="px-4 py-3 font-medium text-[#1A1915]">
                        {inv.customer}
                      </td>
                      <td className="px-4 py-3">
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
                      <td className="px-4 py-3 text-right font-mono-num font-semibold text-[#1A1915]">
                        {formatCurrency(Number(inv.total_amount))}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            title="View / Edit"
                            onClick={() => loadIntoEditor(inv)}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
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
                            title="Delete"
                            onClick={() => void handleDeleteInvoice(inv)}
                            className="text-[#96938A] hover:text-[#B54545]"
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

      {/* Business Settings Modal */}
      <Dialog open={bizOpen} onOpenChange={setBizOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Business Details</DialogTitle>
            <DialogDescription>
              Saved once and printed on all invoices you create.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={saveBusinessSettings} className="space-y-3">
            <div className="space-y-1">
              <Label>Business Name *</Label>
              <Input
                value={business.business_name}
                onChange={(e) =>
                  setBusiness((b) => ({ ...b, business_name: e.target.value }))
                }
                required
              />
            </div>
            <div className="space-y-1">
              <Label>Address</Label>
              <Textarea
                rows={2}
                value={business.business_address}
                onChange={(e) =>
                  setBusiness((b) => ({
                    ...b,
                    business_address: e.target.value,
                  }))
                }
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Phone</Label>
                <Input
                  value={business.business_phone}
                  onChange={(e) =>
                    setBusiness((b) => ({
                      ...b,
                      business_phone: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label>GSTIN (Optional)</Label>
                <Input
                  value={business.business_gstin || ""}
                  onChange={(e) =>
                    setBusiness((b) => ({
                      ...b,
                      business_gstin: e.target.value,
                    }))
                  }
                  className="font-mono-num"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setBizOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={savingBiz}>
                {savingBiz && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Save Business Details
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
