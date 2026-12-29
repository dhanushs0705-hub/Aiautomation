"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import {
  AlertTriangle,
  Archive,
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  History,
  Link2,
  Loader2,
  MessageCircle,
  Mic,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Square,
  Trash2,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { formatPaise, paiseToRupees } from "@/lib/ledger-calc";
import type {
  LedgerEntry,
  LedgerEntryAudit,
  LedgerParty,
  LedgerPartyType,
  LedgerPaymentMode,
} from "@/types/database";

interface PartyWithSummary extends LedgerParty {
  balance_paise: number;
  overdue_days: number;
  entry_count: number;
}

interface RunningRow {
  entry: LedgerEntry;
  runningBalancePaise: number;
}

interface LinkedCreatedInvoice {
  id: string;
  invoice_number: string;
  invoice_date: string;
  customer: string;
  customer_phone: string | null;
  total_amount: number;
  status: "paid" | "unpaid" | "partial";
  is_linked: boolean;
  paid_paise: number;
}

interface LinkedUploadedBill {
  id: string;
  vendor_name: string;
  invoice_number: string | null;
  invoice_date: string;
  total_amount: number;
  category: string;
  is_linked: boolean;
}

interface ReportsData {
  cashbook: {
    totalCashInPaise: number;
    totalCashOutPaise: number;
    closingBalancePaise: number;
    daily: Array<{
      date: string;
      cashInPaise: number;
      cashOutPaise: number;
      closingPaise: number;
    }>;
    expensesByCategory: Array<{ category: string; totalPaise: number }>;
  };
  aging: {
    currentPaise: number;
    days1to30Paise: number;
    days31to60Paise: number;
    days60PlusPaise: number;
  };
  partyBalances: Array<{
    id: string;
    name: string;
    type: LedgerPartyType;
    phone: string | null;
    due_date: string | null;
    overdue_days: number;
    balance_paise: number;
  }>;
}

interface VoiceDraft {
  transcript: string;
  party_id: string;
  party_name: string;
  direction: "you_gave" | "you_got";
  amount_rupees: string;
  payment_mode: LedgerPaymentMode;
  entry_date: string;
  note: string;
}

interface LedgerClientProps {
  initialBusinessName: string;
  initialUpiId: string;
}

export function LedgerClient({
  initialBusinessName,
  initialUpiId,
}: LedgerClientProps) {
  const [activeTab, setActiveTab] = useState<"parties" | "invoices" | "reports">("parties");
  const [needsMigration, setNeedsMigration] = useState(false);
  const [loadingParties, setLoadingParties] = useState(true);

  const [parties, setParties] = useState<PartyWithSummary[]>([]);
  const [summary, setSummary] = useState({
    totalToReceivePaise: 0,
    totalToPayPaise: 0,
    netBalancePaise: 0,
    overduePaise: 0,
  });

  // Filters & selection
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<
    "all" | "customer" | "supplier" | "overdue" | "archived"
  >("all");
  const [sortMode, setSortMode] = useState<"balance_desc" | "name_asc" | "overdue_desc">(
    "balance_desc"
  );
  const [selectedPartyId, setSelectedPartyId] = useState<string | null>(null);

  // Selected party entries & audits
  const [loadingEntries, setLoadingEntries] = useState(false);
  const [rows, setRows] = useState<RunningRow[]>([]);
  const [audits, setAudits] = useState<LedgerEntryAudit[]>([]);
  const [showAudits, setShowAudits] = useState(false);

  // Quick Entry Form
  const [entryDirection, setEntryDirection] = useState<"you_gave" | "you_got">("you_gave");
  const [entryAmount, setEntryAmount] = useState("");
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [entryMode, setEntryMode] = useState<LedgerPaymentMode>("cash");
  const [entryNote, setEntryNote] = useState("");
  const [entryAttachment, setEntryAttachment] = useState("");
  const [savingEntry, setSavingEntry] = useState(false);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [parsingVoice, setParsingVoice] = useState(false);
  const [voiceDraft, setVoiceDraft] = useState<VoiceDraft | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Party Modal (add / edit)
  const [partyModalOpen, setPartyModalOpen] = useState(false);
  const [editingParty, setEditingParty] = useState<PartyWithSummary | null>(null);
  const [pName, setPName] = useState("");
  const [pType, setPType] = useState<LedgerPartyType>("customer");
  const [pPhone, setPPhone] = useState("");
  const [pAddress, setPAddress] = useState("");
  const [pGstin, setPGstin] = useState("");
  const [pOpening, setPOpening] = useState("0");
  const [pDueDate, setPDueDate] = useState("");
  const [savingParty, setSavingParty] = useState(false);

  // Edit Entry Modal
  const [editingEntry, setEditingEntry] = useState<LedgerEntry | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editDirection, setEditDirection] = useState<"you_gave" | "you_got">("you_gave");
  const [editDate, setEditDate] = useState("");
  const [editMode, setEditMode] = useState<LedgerPaymentMode>("cash");
  const [editNote, setEditNote] = useState("");
  const [editReason, setEditReason] = useState("");
  const [updatingEntry, setUpdatingEntry] = useState(false);

  // Reminder & UPI QR Modal
  const [reminderParty, setReminderParty] = useState<PartyWithSummary | null>(null);
  const [reminderMsg, setReminderMsg] = useState("");
  const [upiId, setUpiId] = useState(initialUpiId);
  const [savingUpi, setSavingUpi] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  // Invoice Linking Tab
  const [loadingLinks, setLoadingLinks] = useState(false);
  const [createdInvoices, setCreatedInvoices] = useState<LinkedCreatedInvoice[]>([]);
  const [uploadedBills, setUploadedBills] = useState<LinkedUploadedBill[]>([]);
  const [linkPartyMap, setLinkPartyMap] = useState<Record<string, string>>({});
  const [linkingId, setLinkingId] = useState<string | null>(null);

  // Payment Modal for Created Invoice
  const [payingInvoice, setPayingInvoice] = useState<LinkedCreatedInvoice | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payMode, setPayMode] = useState<LedgerPaymentMode>("upi");
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payPartyId, setPayPartyId] = useState("");
  const [savingPayment, setSavingPayment] = useState(false);

  // Reports & Cashbook Tab
  const [loadingReports, setLoadingReports] = useState(false);
  const [reports, setReports] = useState<ReportsData | null>(null);
  const [reportStartDate, setReportStartDate] = useState("");
  const [reportEndDate, setReportEndDate] = useState("");
  const [reportPartyId, setReportPartyId] = useState("");

  const fetchParties = useCallback(async () => {
    setLoadingParties(true);
    try {
      const archived = filterMode === "archived" ? "1" : "0";
      const res = await fetch(`/api/ledger/parties?archived=${archived}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load parties");
      if (data.needsMigration) {
        setNeedsMigration(true);
        setParties([]);
        return;
      }
      setNeedsMigration(false);
      setParties(data.parties ?? []);
      setSummary(
        data.summary ?? {
          totalToReceivePaise: 0,
          totalToPayPaise: 0,
          netBalancePaise: 0,
          overduePaise: 0,
        }
      );
      if (!selectedPartyId && data.parties?.length > 0) {
        setSelectedPartyId(data.parties[0].id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load ledger");
    } finally {
      setLoadingParties(false);
    }
  }, [filterMode, selectedPartyId]);

  const fetchPartyEntries = useCallback(async (partyId: string) => {
    setLoadingEntries(true);
    try {
      const res = await fetch(`/api/ledger/entries?partyId=${partyId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load party entries");
      setRows(data.rows ?? []);
      setAudits(data.audits ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load entries");
    } finally {
      setLoadingEntries(false);
    }
  }, []);

  const fetchInvoiceLinks = useCallback(async () => {
    setLoadingLinks(true);
    try {
      const res = await fetch("/api/ledger/link-invoice");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load invoices");
      setCreatedInvoices(data.createdInvoices ?? []);
      setUploadedBills(data.uploadedBills ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load invoices");
    } finally {
      setLoadingLinks(false);
    }
  }, []);

  const fetchReports = useCallback(async () => {
    setLoadingReports(true);
    try {
      const qs = new URLSearchParams();
      if (reportStartDate) qs.set("startDate", reportStartDate);
      if (reportEndDate) qs.set("endDate", reportEndDate);
      if (reportPartyId) qs.set("partyId", reportPartyId);
      const res = await fetch(`/api/ledger/reports?${qs.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load reports");
      setReports(data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not load reports");
    } finally {
      setLoadingReports(false);
    }
  }, [reportStartDate, reportEndDate, reportPartyId]);

  useEffect(() => {
    fetchParties();
  }, [fetchParties]);

  useEffect(() => {
    if (selectedPartyId && !needsMigration) {
      fetchPartyEntries(selectedPartyId);
    } else {
      setRows([]);
      setAudits([]);
    }
  }, [selectedPartyId, needsMigration, fetchPartyEntries]);

  useEffect(() => {
    if (activeTab === "invoices" && !needsMigration) fetchInvoiceLinks();
    if (activeTab === "reports" && !needsMigration) fetchReports();
  }, [activeTab, needsMigration, fetchInvoiceLinks, fetchReports]);

  const filteredParties = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = parties.filter((p) => {
      if (filterMode === "customer" && p.type !== "customer") return false;
      if (filterMode === "supplier" && p.type !== "supplier") return false;
      if (filterMode === "overdue" && p.overdue_days <= 0) return false;
      if (q) {
        const hay = `${p.name} ${p.phone ?? ""} ${p.gstin ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortMode === "name_asc") return a.name.localeCompare(b.name);
      if (sortMode === "overdue_desc") return b.overdue_days - a.overdue_days;
      return Math.abs(b.balance_paise) - Math.abs(a.balance_paise);
    });
    return list;
  }, [parties, search, filterMode, sortMode]);

  const selectedParty = useMemo(
    () => parties.find((p) => p.id === selectedPartyId) ?? null,
    [parties, selectedPartyId]
  );

  const overdueParties = useMemo(
    () => parties.filter((p) => p.overdue_days > 0 && p.balance_paise > 0),
    [parties]
  );

  // Save Party (Create / Edit)
  const openPartyModal = (party?: PartyWithSummary) => {
    if (party) {
      setEditingParty(party);
      setPName(party.name);
      setPType(party.type);
      setPPhone(party.phone ?? "");
      setPAddress(party.address ?? "");
      setPGstin(party.gstin ?? "");
      setPOpening(String(paiseToRupees(party.opening_balance_paise)));
      setPDueDate(party.due_date ?? "");
    } else {
      setEditingParty(null);
      setPName("");
      setPType("customer");
      setPPhone("");
      setPAddress("");
      setPGstin("");
      setPOpening("0");
      setPDueDate("");
    }
    setPartyModalOpen(true);
  };

  const handleSaveParty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pName.trim()) return toast.error("Party name is required");
    setSavingParty(true);
    try {
      const payload = {
        ...(editingParty ? { id: editingParty.id } : {}),
        name: pName.trim(),
        type: pType,
        phone: pPhone.trim() || null,
        address: pAddress.trim() || null,
        gstin: pGstin.trim() || null,
        opening_balance_rupees: Number(pOpening) || 0,
        due_date: pDueDate || null,
      };
      const res = await fetch("/api/ledger/parties", {
        method: editingParty ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not save party");
      toast.success(editingParty ? "Party updated" : "Party added");
      setPartyModalOpen(false);
      await fetchParties();
      if (data.party?.id) setSelectedPartyId(data.party.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save party");
    } finally {
      setSavingParty(false);
    }
  };

  const handleArchiveToggle = async (party: PartyWithSummary) => {
    try {
      const res = await fetch("/api/ledger/parties", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: party.id, is_archived: !party.is_archived }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update archive status");
      toast.success(party.is_archived ? "Party restored" : "Party archived");
      await fetchParties();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Action failed");
    }
  };

  // Add Entry
  const handleAddEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPartyId) return toast.error("Select a party first");
    const amt = Number(entryAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      return toast.error("Enter a valid positive amount");
    }
    setSavingEntry(true);
    try {
      const res = await fetch("/api/ledger/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          party_id: selectedPartyId,
          direction: entryDirection,
          amount_rupees: amt,
          entry_date: entryDate,
          payment_mode: entryMode,
          note: entryNote.trim() || null,
          attachment_url: entryAttachment.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to record entry");
      toast.success("Ledger entry saved");
      setEntryAmount("");
      setEntryNote("");
      setEntryAttachment("");
      await Promise.all([fetchParties(), fetchPartyEntries(selectedPartyId)]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save entry");
    } finally {
      setSavingEntry(false);
    }
  };

  // Voice Entry Recording
  const stopRecording = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
  }, []);

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "audio/mp4";
      const mr = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];

      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size < 400) {
          toast.error("Recording was empty. Please speak clearly.");
          return;
        }
        setParsingVoice(true);
        try {
          const fd = new FormData();
          fd.append("audio", blob, "ledger.webm");
          const res = await fetch("/api/ledger/voice-parse", {
            method: "POST",
            body: fd,
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || "Voice parse failed");

          const ext = data.extracted;
          setVoiceDraft({
            transcript: data.transcript ?? "",
            party_id: data.matchedPartyId || selectedPartyId || parties[0]?.id || "",
            party_name: ext.party_name ?? "",
            direction: ext.direction ?? "you_got",
            amount_rupees: ext.amount_rupees ? String(ext.amount_rupees) : "",
            payment_mode: ext.payment_mode ?? "upi",
            entry_date: ext.entry_date || new Date().toISOString().slice(0, 10),
            note: ext.note ?? "",
          });
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Could not parse voice entry");
        } finally {
          setParsingVoice(false);
        }
      };

      mediaRecorderRef.current = mr;
      mr.start();
      setRecording(true);
      setRecordSeconds(0);
      timerRef.current = setInterval(() => {
        setRecordSeconds((s) => {
          if (s + 1 >= 30) {
            stopRecording();
            return 30;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      toast.error("Microphone permission denied or unavailable.");
    }
  };

  const confirmVoiceDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voiceDraft) return;
    if (!voiceDraft.party_id) return toast.error("Please select a party");
    const amt = Number(voiceDraft.amount_rupees);
    if (!Number.isFinite(amt) || amt <= 0) {
      return toast.error("Enter a valid positive amount");
    }
    setSavingEntry(true);
    try {
      const res = await fetch("/api/ledger/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          party_id: voiceDraft.party_id,
          direction: voiceDraft.direction,
          amount_rupees: amt,
          entry_date: voiceDraft.entry_date,
          payment_mode: voiceDraft.payment_mode,
          note: voiceDraft.note.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save voice entry");
      toast.success("Voice ledger entry saved");
      const targetParty = voiceDraft.party_id;
      setVoiceDraft(null);
      setSelectedPartyId(targetParty);
      await Promise.all([fetchParties(), fetchPartyEntries(targetParty)]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setSavingEntry(false);
    }
  };

  // Edit / Cancel Entry
  const openEditEntry = (entry: LedgerEntry) => {
    setEditingEntry(entry);
    setEditAmount(String(paiseToRupees(entry.amount_paise)));
    setEditDirection(entry.direction);
    setEditDate(entry.entry_date);
    setEditMode(entry.payment_mode);
    setEditNote(entry.note ?? "");
    setEditReason("");
  };

  const handleUpdateEntry = async (cancelEntry = false) => {
    if (!editingEntry || !selectedPartyId) return;
    setUpdatingEntry(true);
    try {
      const payload = cancelEntry
        ? {
            id: editingEntry.id,
            status: "cancelled",
            reason: editReason.trim() || "Cancelled by user",
          }
        : {
            id: editingEntry.id,
            direction: editDirection,
            amount_rupees: Number(editAmount),
            entry_date: editDate,
            payment_mode: editMode,
            note: editNote.trim() || null,
            reason: editReason.trim() || "Edited by user",
          };
      const res = await fetch("/api/ledger/entries", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update entry");
      toast.success(cancelEntry ? "Entry cancelled (audit logged)" : "Entry updated");
      setEditingEntry(null);
      await Promise.all([fetchParties(), fetchPartyEntries(selectedPartyId)]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed");
    } finally {
      setUpdatingEntry(false);
    }
  };

  // Reminder & UPI QR
  const openReminder = async (party: PartyWithSummary) => {
    setReminderParty(party);
    const absAmt = formatPaise(Math.abs(party.balance_paise));
    const dueText = party.due_date ? ` (Due: ${party.due_date})` : "";
    const upiLine = upiId ? `\nPay via UPI: ${upiId}` : "";
    setReminderMsg(
      `Hello ${party.name}, friendly payment reminder from ${initialBusinessName || "our business"}. Your pending balance is ${absAmt}${dueText}.${upiLine}\nThank you!`
    );
    if (upiId && party.balance_paise > 0) {
      const upiUri = `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(
        initialBusinessName || "Folio"
      )}&am=${paiseToRupees(party.balance_paise).toFixed(2)}&cu=INR`;
      try {
        setQrDataUrl(await QRCode.toDataURL(upiUri, { width: 220, margin: 1 }));
      } catch {
        setQrDataUrl(null);
      }
    } else {
      setQrDataUrl(null);
    }
  };

  const handleSaveUpi = async () => {
    setSavingUpi(true);
    try {
      const res = await fetch("/api/profile/business", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ business_upi_id: upiId.trim() || null }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save UPI ID");
      toast.success("UPI ID saved");
      if (reminderParty) openReminder(reminderParty);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save UPI ID");
    } finally {
      setSavingUpi(false);
    }
  };

  // Invoice Linking
  const handleLinkInvoice = async (
    kind: "created_invoice" | "uploaded_bill",
    invoiceId: string,
    markPaid = false
  ) => {
    setLinkingId(invoiceId);
    try {
      const res = await fetch("/api/ledger/link-invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          invoice_id: invoiceId,
          party_id: linkPartyMap[invoiceId] || null,
          mark_paid: markPaid,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not link invoice");
      toast.success("Linked to ledger");
      await Promise.all([fetchParties(), fetchInvoiceLinks()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Link failed");
    } finally {
      setLinkingId(null);
    }
  };

  const handleRecordInvoicePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingInvoice || !payPartyId) return toast.error("Select the customer party");
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) return toast.error("Enter a valid amount");
    setSavingPayment(true);
    try {
      const res = await fetch("/api/ledger/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          party_id: payPartyId,
          direction: "you_got",
          amount_rupees: amt,
          entry_date: payDate,
          payment_mode: payMode,
          note: `Payment for ${payingInvoice.invoice_number}`,
          entry_kind: "invoice_payment",
          linked_created_invoice_id: payingInvoice.id,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to record payment");
      toast.success("Payment recorded & invoice status updated");
      setPayingInvoice(null);
      await Promise.all([fetchParties(), fetchInvoiceLinks()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Payment failed");
    } finally {
      setSavingPayment(false);
    }
  };

  const exportUrl = (format: "pdf" | "excel") => {
    const qs = new URLSearchParams({ export: format });
    if (reportStartDate) qs.set("startDate", reportStartDate);
    if (reportEndDate) qs.set("endDate", reportEndDate);
    if (reportPartyId) qs.set("partyId", reportPartyId);
    return `/api/ledger/reports?${qs.toString()}`;
  };

  if (needsMigration) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-16">
        <div className="rounded-2xl border border-[#E5E4DF] bg-white p-8 text-center shadow-sm">
          <BookOpen className="mx-auto mb-3 h-10 w-10 text-[#D97757]" />
          <h2 className="text-xl font-semibold text-[#1C1917]">
            Run Ledger Migration in Supabase
          </h2>
          <p className="mt-2 text-sm text-[#6B6A65]">
            Paste and run{" "}
            <code className="rounded bg-[#F4F2EC] px-1.5 py-0.5 text-xs text-[#1C1917]">
              supabase/migrations/0006_ledger.sql
            </code>{" "}
            in your Supabase SQL Editor, then click Retry.
          </p>
          <button
            onClick={fetchParties}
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
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#1C1917]">
              Ledger &amp; Cashbook
            </h1>
            <p className="text-sm text-[#6B6A65]">
              Track customer receivables, supplier payables, invoice payments, and daily cash.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => openPartyModal()}
              className="inline-flex items-center gap-2 rounded-lg bg-[#D97757] px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-[#c56747]"
            >
              <Plus className="h-4 w-4" />
              Add Party
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[#E5E4DF] bg-white p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-[#6B6A65]">
              Total to Receive
            </p>
            <p className="mt-1 font-mono text-2xl font-semibold text-emerald-700">
              {formatPaise(summary.totalToReceivePaise)}
            </p>
          </div>
          <div className="rounded-xl border border-[#E5E4DF] bg-white p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-[#6B6A65]">
              Total to Pay
            </p>
            <p className="mt-1 font-mono text-2xl font-semibold text-rose-700">
              {formatPaise(summary.totalToPayPaise)}
            </p>
          </div>
          <div className="rounded-xl border border-[#E5E4DF] bg-white p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-[#6B6A65]">
              Net Balance
            </p>
            <p
              className={`mt-1 font-mono text-2xl font-semibold ${
                summary.netBalancePaise >= 0 ? "text-[#1C1917]" : "text-rose-700"
              }`}
            >
              {summary.netBalancePaise < 0 ? "-" : ""}
              {formatPaise(Math.abs(summary.netBalancePaise))}
            </p>
          </div>
          <div className="rounded-xl border border-[#E5E4DF] bg-white p-4">
            <p className="text-xs font-medium uppercase tracking-wide text-[#6B6A65]">
              Overdue Receivable
            </p>
            <p className="mt-1 font-mono text-2xl font-semibold text-amber-700">
              {formatPaise(summary.overduePaise)}
            </p>
          </div>
        </div>

        {/* Due-date Alerts Banner */}
        {overdueParties.length > 0 && (
          <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2.5 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <div>
                <span className="font-medium">
                  {overdueParties.length} overdue{" "}
                  {overdueParties.length === 1 ? "party" : "parties"}:
                </span>{" "}
                {overdueParties
                  .slice(0, 3)
                  .map((p) => `${p.name} (${formatPaise(p.balance_paise)}, ${p.overdue_days}d)`)
                  .join(" • ")}
              </div>
            </div>
            <button
              onClick={() => {
                setActiveTab("parties");
                setFilterMode("overdue");
              }}
              className="shrink-0 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
            >
              View Overdue
            </button>
          </div>
        )}

        {/* Sub-tabs */}
        <div className="flex gap-2 border-b border-[#E5E4DF]">
          {[
            { id: "parties", label: "Parties & Entries", icon: Users },
            { id: "invoices", label: "Invoice Links", icon: Link2 },
            { id: "reports", label: "Cashbook & Reports", icon: Wallet },
          ].map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setActiveTab(t.id as typeof activeTab)}
                className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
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

        {/* TAB 1: PARTIES & ENTRIES */}
        {activeTab === "parties" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left Sidebar: Party List */}
            <div className="rounded-xl border border-[#E5E4DF] bg-white p-4 lg:col-span-4">
              <div className="space-y-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#8A8882]" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search party, phone, GSTIN..."
                    className="w-full rounded-lg border border-[#E5E4DF] bg-[#FAF9F5] py-2 pl-9 pr-3 text-sm outline-none focus:border-[#D97757]"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(["all", "customer", "supplier", "overdue", "archived"] as const).map(
                    (f) => (
                      <button
                        key={f}
                        onClick={() => setFilterMode(f)}
                        className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize ${
                          filterMode === f
                            ? "bg-[#1C1917] text-white"
                            : "bg-[#F4F2EC] text-[#5C5B57] hover:bg-[#EAE7DF]"
                        }`}
                      >
                        {f}
                      </button>
                    )
                  )}
                </div>
                <div className="flex items-center justify-between text-xs text-[#6B6A65]">
                  <span>{filteredParties.length} parties</span>
                  <select
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as typeof sortMode)}
                    className="rounded border border-[#E5E4DF] bg-white px-2 py-1 text-xs"
                  >
                    <option value="balance_desc">Sort: Highest Balance</option>
                    <option value="overdue_desc">Sort: Most Overdue</option>
                    <option value="name_asc">Sort: Name (A-Z)</option>
                  </select>
                </div>
              </div>

              <div className="mt-4 max-h-[540px] space-y-2 overflow-y-auto pr-1">
                {loadingParties ? (
                  <div className="flex items-center justify-center py-10 text-sm text-[#6B6A65]">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Loading parties...
                  </div>
                ) : filteredParties.length === 0 ? (
                  <p className="py-10 text-center text-sm text-[#6B6A65]">
                    No parties match this filter. Click &ldquo;Add Party&rdquo; to begin.
                  </p>
                ) : (
                  filteredParties.map((p) => {
                    const active = p.id === selectedPartyId;
                    const bal = p.balance_paise;
                    return (
                      <button
                        key={p.id}
                        onClick={() => setSelectedPartyId(p.id)}
                        className={`w-full rounded-lg border p-3 text-left transition-all ${
                          active
                            ? "border-[#D97757] bg-[#FDF8F5]"
                            : "border-[#E5E4DF] bg-white hover:bg-[#FAF9F5]"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-[#1C1917]">
                              {p.name}
                            </p>
                            <p className="mt-0.5 text-xs text-[#6B6A65] capitalize">
                              {p.type}
                              {p.phone ? ` • ${p.phone}` : ""}
                            </p>
                          </div>
                          <div className="text-right">
                            <p
                              className={`font-mono text-sm font-semibold ${
                                bal > 0
                                  ? "text-emerald-700"
                                  : bal < 0
                                    ? "text-rose-700"
                                    : "text-[#6B6A65]"
                              }`}
                            >
                              {bal < 0 ? "-" : ""}
                              {formatPaise(Math.abs(bal))}
                            </p>
                            <p className="text-[11px] text-[#8A8882]">
                              {bal > 0 ? "To Receive" : bal < 0 ? "To Pay" : "Settled"}
                            </p>
                          </div>
                        </div>
                        {p.overdue_days > 0 && (
                          <p className="mt-1.5 inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-800">
                            <AlertTriangle className="h-3 w-3" />
                            Overdue {p.overdue_days}d
                          </p>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Canvas: Selected Party Ledger */}
            <div className="space-y-4 lg:col-span-8">
              {!selectedParty ? (
                <div className="rounded-xl border border-[#E5E4DF] bg-white p-12 text-center text-sm text-[#6B6A65]">
                  Select a customer or supplier on the left, or add a new party.
                </div>
              ) : (
                <>
                  {/* Party Header */}
                  <div className="rounded-xl border border-[#E5E4DF] bg-white p-5">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <div className="flex items-center gap-2">
                          <h2 className="text-xl font-semibold text-[#1C1917]">
                            {selectedParty.name}
                          </h2>
                          <span className="rounded-full bg-[#F4F2EC] px-2.5 py-0.5 text-xs font-medium capitalize text-[#5C5B57]">
                            {selectedParty.type}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-[#6B6A65]">
                          {[
                            selectedParty.phone && `Phone: ${selectedParty.phone}`,
                            selectedParty.gstin && `GSTIN: ${selectedParty.gstin}`,
                            selectedParty.due_date && `Due: ${selectedParty.due_date}`,
                          ]
                            .filter(Boolean)
                            .join(" • ") || "No phone/GSTIN added"}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          onClick={() => openReminder(selectedParty)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-white px-3 py-1.5 text-xs font-medium text-[#1C1917] hover:bg-[#FAF9F5]"
                        >
                          <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                          Remind / UPI QR
                        </button>
                        <button
                          onClick={() => openPartyModal(selectedParty)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-white px-3 py-1.5 text-xs font-medium text-[#1C1917] hover:bg-[#FAF9F5]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          onClick={() => handleArchiveToggle(selectedParty)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-white px-3 py-1.5 text-xs font-medium text-[#6B6A65] hover:bg-[#FAF9F5]"
                        >
                          <Archive className="h-3.5 w-3.5" />
                          {selectedParty.is_archived ? "Restore" : "Archive"}
                        </button>
                      </div>
                    </div>

                    {/* Quick Entry + Voice Mic */}
                    <form
                      onSubmit={handleAddEntry}
                      className="mt-5 rounded-xl border border-[#E5E4DF] bg-[#FAF9F5] p-4"
                    >
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setEntryDirection("you_gave")}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                              entryDirection === "you_gave"
                                ? "bg-rose-600 text-white"
                                : "border border-[#E5E4DF] bg-white text-[#5C5B57]"
                            }`}
                          >
                            <ArrowUpRight className="h-3.5 w-3.5" />
                            You Gave (₹)
                          </button>
                          <button
                            type="button"
                            onClick={() => setEntryDirection("you_got")}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold ${
                              entryDirection === "you_got"
                                ? "bg-emerald-600 text-white"
                                : "border border-[#E5E4DF] bg-white text-[#5C5B57]"
                            }`}
                          >
                            <ArrowDownLeft className="h-3.5 w-3.5" />
                            You Got (₹)
                          </button>
                        </div>

                        {/* Voice Mic Button */}
                        <button
                          type="button"
                          onClick={recording ? stopRecording : startRecording}
                          disabled={parsingVoice}
                          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                            recording
                              ? "animate-pulse bg-rose-600 text-white"
                              : "border border-[#D97757] bg-white text-[#D97757] hover:bg-[#FDF8F5]"
                          }`}
                        >
                          {parsingVoice ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              Parsing voice...
                            </>
                          ) : recording ? (
                            <>
                              <Square className="h-3.5 w-3.5" />
                              Stop ({recordSeconds}s)
                            </>
                          ) : (
                            <>
                              <Mic className="h-3.5 w-3.5" />
                              Add by Voice
                            </>
                          )}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
                        <input
                          type="number"
                          step="0.01"
                          min="0.01"
                          required
                          value={entryAmount}
                          onChange={(e) => setEntryAmount(e.target.value)}
                          placeholder="Amount (₹)"
                          className="rounded-lg border border-[#E5E4DF] bg-white px-3 py-2 font-mono text-sm outline-none focus:border-[#D97757]"
                        />
                        <input
                          type="date"
                          value={entryDate}
                          onChange={(e) => setEntryDate(e.target.value)}
                          className="rounded-lg border border-[#E5E4DF] bg-white px-3 py-2 text-sm outline-none focus:border-[#D97757]"
                        />
                        <select
                          value={entryMode}
                          onChange={(e) => setEntryMode(e.target.value as LedgerPaymentMode)}
                          className="rounded-lg border border-[#E5E4DF] bg-white px-3 py-2 text-sm outline-none focus:border-[#D97757]"
                        >
                          <option value="cash">Cash</option>
                          <option value="upi">UPI</option>
                          <option value="bank">Bank Transfer</option>
                          <option value="credit">Credit</option>
                        </select>
                        <input
                          value={entryNote}
                          onChange={(e) => setEntryNote(e.target.value)}
                          placeholder="Note (optional)"
                          className="rounded-lg border border-[#E5E4DF] bg-white px-3 py-2 text-sm outline-none focus:border-[#D97757]"
                        />
                      </div>

                      <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <input
                          value={entryAttachment}
                          onChange={(e) => setEntryAttachment(e.target.value)}
                          placeholder="Optional bill attachment URL"
                          className="flex-1 rounded-lg border border-[#E5E4DF] bg-white px-3 py-1.5 text-xs outline-none focus:border-[#D97757]"
                        />
                        <button
                          type="submit"
                          disabled={savingEntry}
                          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1C1917] px-4 py-2 text-xs font-medium text-white hover:bg-[#333] disabled:opacity-60"
                        >
                          {savingEntry && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                          Save Entry
                        </button>
                      </div>
                    </form>
                  </div>

                  {/* Running Ledger Table */}
                  <div className="rounded-xl border border-[#E5E4DF] bg-white p-5">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-[#1C1917]">
                        Transaction History
                      </h3>
                      <button
                        onClick={() => setShowAudits((s) => !s)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B6A65] hover:text-[#1C1917]"
                      >
                        <History className="h-3.5 w-3.5" />
                        {showAudits ? "Hide Audit Log" : `Audit Log (${audits.length})`}
                      </button>
                    </div>

                    {loadingEntries ? (
                      <div className="flex items-center justify-center py-8 text-sm text-[#6B6A65]">
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Loading history...
                      </div>
                    ) : rows.length === 0 ? (
                      <p className="py-8 text-center text-sm text-[#6B6A65]">
                        No entries recorded yet for {selectedParty.name}.
                      </p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead>
                            <tr className="border-b border-[#E5E4DF] text-xs text-[#6B6A65]">
                              <th className="py-2 pr-3">Date</th>
                              <th className="py-2 pr-3">Details</th>
                              <th className="py-2 pr-3 text-right">You Gave</th>
                              <th className="py-2 pr-3 text-right">You Got</th>
                              <th className="py-2 pr-3 text-right">Balance</th>
                              <th className="py-2 text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#F0EFEA]">
                            {rows.map((r) => {
                              const e = r.entry;
                              const cancelled = e.status === "cancelled";
                              return (
                                <tr
                                  key={e.id}
                                  className={cancelled ? "opacity-50 line-through" : ""}
                                >
                                  <td className="py-2.5 pr-3 font-mono text-xs text-[#5C5B57]">
                                    {e.entry_date}
                                  </td>
                                  <td className="py-2.5 pr-3">
                                    <div className="flex items-center gap-1.5">
                                      <span className="rounded bg-[#F4F2EC] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#5C5B57]">
                                        {e.payment_mode}
                                      </span>
                                      <span className="text-xs text-[#1C1917]">
                                        {e.note || e.entry_kind.replace("_", " ")}
                                      </span>
                                    </div>
                                  </td>
                                  <td className="py-2.5 pr-3 text-right font-mono text-xs text-rose-700">
                                    {e.direction === "you_gave"
                                      ? formatPaise(e.amount_paise)
                                      : "—"}
                                  </td>
                                  <td className="py-2.5 pr-3 text-right font-mono text-xs text-emerald-700">
                                    {e.direction === "you_got"
                                      ? formatPaise(e.amount_paise)
                                      : "—"}
                                  </td>
                                  <td className="py-2.5 pr-3 text-right font-mono text-xs font-semibold text-[#1C1917]">
                                    {r.runningBalancePaise < 0 ? "-" : ""}
                                    {formatPaise(Math.abs(r.runningBalancePaise))}
                                  </td>
                                  <td className="py-2.5 text-right">
                                    {!cancelled && (
                                      <button
                                        onClick={() => openEditEntry(e)}
                                        className="rounded p-1 text-[#6B6A65] hover:bg-[#F4F2EC] hover:text-[#1C1917]"
                                        title="Edit or Cancel Entry"
                                      >
                                        <Edit3 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {showAudits && audits.length > 0 && (
                      <div className="mt-4 border-t border-[#E5E4DF] pt-4">
                        <h4 className="mb-2 text-xs font-semibold uppercase text-[#6B6A65]">
                          Entry Edit &amp; Cancellation Audit Trail
                        </h4>
                        <div className="space-y-1.5 text-xs text-[#5C5B57]">
                          {audits.map((a) => (
                            <div
                              key={a.id}
                              className="flex items-center justify-between rounded bg-[#FAF9F5] px-3 py-1.5"
                            >
                              <span>
                                <strong className="uppercase">{a.action}</strong>{" "}
                                {a.reason ? `— ${a.reason}` : ""}
                              </span>
                              <span className="font-mono text-[11px] text-[#8A8882]">
                                {new Date(a.created_at).toLocaleString()}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: INVOICE LINKS */}
        {activeTab === "invoices" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Created Invoices -> Customer Receivables */}
            <div className="rounded-xl border border-[#E5E4DF] bg-white p-5">
              <h3 className="text-base font-semibold text-[#1C1917]">
                Created Sales Invoices (Receivables)
              </h3>
              <p className="mt-1 text-xs text-[#6B6A65]">
                Link confirmed invoices to customer ledgers and record partial or full payments.
              </p>

              {loadingLinks ? (
                <div className="flex items-center justify-center py-10 text-sm text-[#6B6A65]">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Loading invoices...
                </div>
              ) : createdInvoices.length === 0 ? (
                <p className="py-8 text-center text-sm text-[#6B6A65]">
                  No created invoices found.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {createdInvoices.map((inv) => {
                    const totalPaise = Math.round(Number(inv.total_amount) * 100);
                    const duePaise = Math.max(0, totalPaise - inv.paid_paise);
                    return (
                      <div
                        key={inv.id}
                        className="rounded-lg border border-[#E5E4DF] p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-semibold text-[#1C1917]">
                              {inv.invoice_number} • {inv.customer}
                            </p>
                            <p className="text-xs text-[#6B6A65]">
                              {inv.invoice_date} • Total:{" "}
                              <span className="font-mono font-medium">
                                {formatPaise(totalPaise)}
                              </span>{" "}
                              • Paid:{" "}
                              <span className="font-mono text-emerald-700">
                                {formatPaise(inv.paid_paise)}
                              </span>
                            </p>
                          </div>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ${
                              inv.status === "paid"
                                ? "bg-emerald-100 text-emerald-800"
                                : inv.status === "partial"
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-rose-100 text-rose-800"
                            }`}
                          >
                            {inv.status}
                          </span>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {inv.is_linked ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Linked to Ledger
                            </span>
                          ) : (
                            <>
                              <select
                                value={linkPartyMap[inv.id] ?? ""}
                                onChange={(e) =>
                                  setLinkPartyMap((m) => ({
                                    ...m,
                                    [inv.id]: e.target.value,
                                  }))
                                }
                                className="rounded border border-[#E5E4DF] px-2 py-1 text-xs"
                              >
                                <option value="">Auto-match / create customer</option>
                                {parties.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                              <button
                                disabled={linkingId === inv.id}
                                onClick={() =>
                                  handleLinkInvoice("created_invoice", inv.id)
                                }
                                className="rounded-lg bg-[#D97757] px-3 py-1 text-xs font-medium text-white hover:bg-[#c56747]"
                              >
                                Add Receivable
                              </button>
                            </>
                          )}

                          {duePaise > 0 && (
                            <button
                              onClick={() => {
                                setPayingInvoice(inv);
                                setPayAmount(String(paiseToRupees(duePaise)));
                                const matched = parties.find(
                                  (p) =>
                                    p.name.toLowerCase() === inv.customer.toLowerCase()
                                );
                                setPayPartyId(matched?.id ?? parties[0]?.id ?? "");
                              }}
                              className="ml-auto rounded-lg border border-[#E5E4DF] bg-[#FAF9F5] px-3 py-1 text-xs font-medium text-[#1C1917] hover:bg-[#F0EFEA]"
                            >
                              Record Payment ({formatPaise(duePaise)} due)
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Uploaded Bills -> Supplier Payables */}
            <div className="rounded-xl border border-[#E5E4DF] bg-white p-5">
              <h3 className="text-base font-semibold text-[#1C1917]">
                Uploaded Bills (Supplier Payables)
              </h3>
              <p className="mt-1 text-xs text-[#6B6A65]">
                Add uploaded vendor bills as supplier payables or mark them already paid.
              </p>

              {loadingLinks ? (
                <div className="flex items-center justify-center py-10 text-sm text-[#6B6A65]">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Loading bills...
                </div>
              ) : uploadedBills.length === 0 ? (
                <p className="py-8 text-center text-sm text-[#6B6A65]">
                  No uploaded bills found.
                </p>
              ) : (
                <div className="mt-4 space-y-3">
                  {uploadedBills.map((bill) => (
                    <div
                      key={bill.id}
                      className="rounded-lg border border-[#E5E4DF] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-[#1C1917]">
                            {bill.vendor_name}
                          </p>
                          <p className="text-xs text-[#6B6A65]">
                            {bill.invoice_date} • {bill.category} •{" "}
                            <span className="font-mono font-medium">
                              {formatPaise(Math.round(Number(bill.total_amount) * 100))}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {bill.is_linked ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Added to Ledger
                          </span>
                        ) : (
                          <>
                            <select
                              value={linkPartyMap[bill.id] ?? ""}
                              onChange={(e) =>
                                setLinkPartyMap((m) => ({
                                  ...m,
                                  [bill.id]: e.target.value,
                                }))
                              }
                              className="rounded border border-[#E5E4DF] px-2 py-1 text-xs"
                            >
                              <option value="">Auto-match / create supplier</option>
                              {parties.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                            <button
                              disabled={linkingId === bill.id}
                              onClick={() =>
                                handleLinkInvoice("uploaded_bill", bill.id, false)
                              }
                              className="rounded-lg border border-[#E5E4DF] bg-white px-3 py-1 text-xs font-medium text-[#1C1917] hover:bg-[#FAF9F5]"
                            >
                              Add Payable
                            </button>
                            <button
                              disabled={linkingId === bill.id}
                              onClick={() =>
                                handleLinkInvoice("uploaded_bill", bill.id, true)
                              }
                              className="rounded-lg bg-[#1C1917] px-3 py-1 text-xs font-medium text-white hover:bg-[#333]"
                            >
                              Mark Paid
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: CASHBOOK & REPORTS */}
        {activeTab === "reports" && (
          <div className="space-y-6">
            {/* Filters & Export Bar */}
            <div className="flex flex-col gap-3 rounded-xl border border-[#E5E4DF] bg-white p-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6B6A65]">
                    From
                  </label>
                  <input
                    type="date"
                    value={reportStartDate}
                    onChange={(e) => setReportStartDate(e.target.value)}
                    className="mt-1 rounded-lg border border-[#E5E4DF] px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B6A65]">
                    To
                  </label>
                  <input
                    type="date"
                    value={reportEndDate}
                    onChange={(e) => setReportEndDate(e.target.value)}
                    className="mt-1 rounded-lg border border-[#E5E4DF] px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B6A65]">
                    Party
                  </label>
                  <select
                    value={reportPartyId}
                    onChange={(e) => setReportPartyId(e.target.value)}
                    className="mt-1 rounded-lg border border-[#E5E4DF] px-3 py-1.5 text-sm"
                  >
                    <option value="">All Parties</option>
                    {parties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  onClick={fetchReports}
                  className="rounded-lg bg-[#1C1917] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#333]"
                >
                  Apply
                </button>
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

            {loadingReports || !reports ? (
              <div className="flex items-center justify-center rounded-xl border border-[#E5E4DF] bg-white py-14 text-sm text-[#6B6A65]">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Calculating cashbook &amp; aging...
              </div>
            ) : (
              <>
                {/* Cashbook Summary & Aging */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="rounded-xl border border-[#E5E4DF] bg-white p-5">
                    <h3 className="text-sm font-semibold text-[#1C1917]">
                      Cashbook Summary
                    </h3>
                    <div className="mt-3 grid grid-cols-3 gap-3">
                      <div className="rounded-lg bg-[#FAF9F5] p-3">
                        <p className="text-xs text-[#6B6A65]">Cash In</p>
                        <p className="mt-1 font-mono text-base font-semibold text-emerald-700">
                          {formatPaise(reports.cashbook.totalCashInPaise)}
                        </p>
                      </div>
                      <div className="rounded-lg bg-[#FAF9F5] p-3">
                        <p className="text-xs text-[#6B6A65]">Cash Out</p>
                        <p className="mt-1 font-mono text-base font-semibold text-rose-700">
                          {formatPaise(reports.cashbook.totalCashOutPaise)}
                        </p>
                      </div>
                      <div className="rounded-lg bg-[#FAF9F5] p-3">
                        <p className="text-xs text-[#6B6A65]">Closing</p>
                        <p className="mt-1 font-mono text-base font-semibold text-[#1C1917]">
                          {reports.cashbook.closingBalancePaise < 0 ? "-" : ""}
                          {formatPaise(Math.abs(reports.cashbook.closingBalancePaise))}
                        </p>
                      </div>
                    </div>

                    <h4 className="mt-5 text-xs font-semibold uppercase text-[#6B6A65]">
                      Expenses by Category (Uploaded Bills)
                    </h4>
                    {reports.cashbook.expensesByCategory.length === 0 ? (
                      <p className="mt-2 text-xs text-[#8A8882]">No category expenses in range.</p>
                    ) : (
                      <div className="mt-2 space-y-1.5">
                        {reports.cashbook.expensesByCategory.map((c) => (
                          <div
                            key={c.category}
                            className="flex items-center justify-between text-xs"
                          >
                            <span className="text-[#1C1917]">{c.category}</span>
                            <span className="font-mono font-medium">
                              {formatPaise(c.totalPaise)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Overdue Aging */}
                  <div className="rounded-xl border border-[#E5E4DF] bg-white p-5">
                    <h3 className="text-sm font-semibold text-[#1C1917]">
                      Receivable Overdue Aging
                    </h3>
                    <div className="mt-3 grid grid-cols-2 gap-3">
                      <div className="rounded-lg bg-[#FAF9F5] p-3">
                        <p className="text-xs text-[#6B6A65]">Current (Not Due)</p>
                        <p className="mt-1 font-mono text-base font-semibold text-[#1C1917]">
                          {formatPaise(reports.aging.currentPaise)}
                        </p>
                      </div>
                      <div className="rounded-lg bg-amber-50 p-3">
                        <p className="text-xs text-amber-800">1–30 Days Overdue</p>
                        <p className="mt-1 font-mono text-base font-semibold text-amber-900">
                          {formatPaise(reports.aging.days1to30Paise)}
                        </p>
                      </div>
                      <div className="rounded-lg bg-orange-50 p-3">
                        <p className="text-xs text-orange-800">31–60 Days Overdue</p>
                        <p className="mt-1 font-mono text-base font-semibold text-orange-900">
                          {formatPaise(reports.aging.days31to60Paise)}
                        </p>
                      </div>
                      <div className="rounded-lg bg-rose-50 p-3">
                        <p className="text-xs text-rose-800">60+ Days Overdue</p>
                        <p className="mt-1 font-mono text-base font-semibold text-rose-900">
                          {formatPaise(reports.aging.days60PlusPaise)}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Daily Cashbook Table */}
                <div className="rounded-xl border border-[#E5E4DF] bg-white p-5">
                  <h3 className="mb-3 text-sm font-semibold text-[#1C1917]">
                    Daily Cashbook
                  </h3>
                  {reports.cashbook.daily.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#6B6A65]">
                      No cashbook entries in selected range.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="border-b border-[#E5E4DF] text-xs text-[#6B6A65]">
                            <th className="py-2">Date</th>
                            <th className="py-2 text-right">Cash In</th>
                            <th className="py-2 text-right">Cash Out</th>
                            <th className="py-2 text-right">Closing Balance</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F0EFEA]">
                          {reports.cashbook.daily.map((d) => (
                            <tr key={d.date}>
                              <td className="py-2 font-mono text-xs">{d.date}</td>
                              <td className="py-2 text-right font-mono text-xs text-emerald-700">
                                {formatPaise(d.cashInPaise)}
                              </td>
                              <td className="py-2 text-right font-mono text-xs text-rose-700">
                                {formatPaise(d.cashOutPaise)}
                              </td>
                              <td className="py-2 text-right font-mono text-xs font-semibold">
                                {d.closingPaise < 0 ? "-" : ""}
                                {formatPaise(Math.abs(d.closingPaise))}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* ADD / EDIT PARTY MODAL */}
      {partyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#1C1917]">
                {editingParty ? "Edit Party" : "Add Party"}
              </h3>
              <button onClick={() => setPartyModalOpen(false)}>
                <X className="h-5 w-5 text-[#6B6A65]" />
              </button>
            </div>
            <form onSubmit={handleSaveParty} className="mt-4 space-y-3">
              <input
                required
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                placeholder="Party Name *"
                className="w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={pType}
                  onChange={(e) => setPType(e.target.value as LedgerPartyType)}
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                >
                  <option value="customer">Customer</option>
                  <option value="supplier">Supplier</option>
                </select>
                <input
                  value={pPhone}
                  onChange={(e) => setPPhone(e.target.value)}
                  placeholder="Phone (10 digits)"
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                />
              </div>
              <input
                value={pAddress}
                onChange={(e) => setPAddress(e.target.value)}
                placeholder="Address (optional)"
                className="w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-3">
                <input
                  value={pGstin}
                  onChange={(e) => setPGstin(e.target.value)}
                  placeholder="GSTIN (optional)"
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                />
                <input
                  type="number"
                  step="0.01"
                  value={pOpening}
                  onChange={(e) => setPOpening(e.target.value)}
                  placeholder="Opening Bal (₹)"
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-[#6B6A65]">Due Date (optional)</label>
                <input
                  type="date"
                  value={pDueDate}
                  onChange={(e) => setPDueDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPartyModalOpen(false)}
                  className="rounded-lg border border-[#E5E4DF] px-4 py-2 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingParty}
                  className="rounded-lg bg-[#D97757] px-4 py-2 text-sm font-medium text-white hover:bg-[#c56747]"
                >
                  {savingParty ? "Saving..." : "Save Party"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* VOICE CONFIRMATION MODAL */}
      {voiceDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#1C1917]">
                Confirm Voice Entry
              </h3>
              <button onClick={() => setVoiceDraft(null)}>
                <X className="h-5 w-5 text-[#6B6A65]" />
              </button>
            </div>
            <p className="mt-2 rounded-lg bg-[#FAF9F5] p-2.5 text-xs italic text-[#5C5B57]">
              &ldquo;{voiceDraft.transcript}&rdquo;
            </p>
            <form onSubmit={confirmVoiceDraft} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs text-[#6B6A65]">Party</label>
                <select
                  value={voiceDraft.party_id}
                  onChange={(e) =>
                    setVoiceDraft({ ...voiceDraft, party_id: e.target.value })
                  }
                  className="mt-1 w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                >
                  <option value="">Select party...</option>
                  {parties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={voiceDraft.direction}
                  onChange={(e) =>
                    setVoiceDraft({
                      ...voiceDraft,
                      direction: e.target.value as "you_gave" | "you_got",
                    })
                  }
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                >
                  <option value="you_got">You Got</option>
                  <option value="you_gave">You Gave</option>
                </select>
                <input
                  type="number"
                  step="0.01"
                  required
                  value={voiceDraft.amount_rupees}
                  onChange={(e) =>
                    setVoiceDraft({ ...voiceDraft, amount_rupees: e.target.value })
                  }
                  placeholder="Amount (₹)"
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 font-mono text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={voiceDraft.payment_mode}
                  onChange={(e) =>
                    setVoiceDraft({
                      ...voiceDraft,
                      payment_mode: e.target.value as LedgerPaymentMode,
                    })
                  }
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="bank">Bank</option>
                  <option value="credit">Credit</option>
                </select>
                <input
                  type="date"
                  value={voiceDraft.entry_date}
                  onChange={(e) =>
                    setVoiceDraft({ ...voiceDraft, entry_date: e.target.value })
                  }
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                />
              </div>
              <input
                value={voiceDraft.note}
                onChange={(e) => setVoiceDraft({ ...voiceDraft, note: e.target.value })}
                placeholder="Note"
                className="w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setVoiceDraft(null)}
                  className="rounded-lg border border-[#E5E4DF] px-4 py-2 text-sm"
                >
                  Discard
                </button>
                <button
                  type="submit"
                  disabled={savingEntry}
                  className="rounded-lg bg-[#D97757] px-4 py-2 text-sm font-medium text-white"
                >
                  {savingEntry ? "Saving..." : "Confirm & Save"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT / CANCEL ENTRY MODAL */}
      {editingEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#1C1917]">
                Edit or Cancel Entry
              </h3>
              <button onClick={() => setEditingEntry(null)}>
                <X className="h-5 w-5 text-[#6B6A65]" />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={editDirection}
                  onChange={(e) =>
                    setEditDirection(e.target.value as "you_gave" | "you_got")
                  }
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                >
                  <option value="you_gave">You Gave</option>
                  <option value="you_got">You Got</option>
                </select>
                <input
                  type="number"
                  step="0.01"
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 font-mono text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                />
                <select
                  value={editMode}
                  onChange={(e) => setEditMode(e.target.value as LedgerPaymentMode)}
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                >
                  <option value="cash">Cash</option>
                  <option value="upi">UPI</option>
                  <option value="bank">Bank</option>
                  <option value="credit">Credit</option>
                </select>
              </div>
              <input
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                placeholder="Note"
                className="w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
              />
              <input
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="Reason for edit/cancellation (logged)"
                className="w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
              />
              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  disabled={updatingEntry}
                  onClick={() => handleUpdateEntry(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Cancel Entry
                </button>
                <button
                  type="button"
                  disabled={updatingEntry}
                  onClick={() => handleUpdateEntry(false)}
                  className="rounded-lg bg-[#1C1917] px-4 py-2 text-sm font-medium text-white"
                >
                  Save Changes
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* REMINDER & UPI QR MODAL */}
      {reminderParty && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#1C1917]">
                Payment Reminder &amp; UPI QR
              </h3>
              <button onClick={() => setReminderParty(null)}>
                <X className="h-5 w-5 text-[#6B6A65]" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div className="flex gap-2">
                <input
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder="Your UPI ID (e.g. business@upi)"
                  className="flex-1 rounded-lg border border-[#E5E4DF] px-3 py-1.5 text-sm"
                />
                <button
                  type="button"
                  disabled={savingUpi}
                  onClick={handleSaveUpi}
                  className="rounded-lg border border-[#E5E4DF] bg-[#FAF9F5] px-3 py-1.5 text-xs font-medium"
                >
                  {savingUpi ? "Saving..." : "Save UPI"}
                </button>
              </div>

              {qrDataUrl && (
                <div className="flex flex-col items-center rounded-xl border border-[#E5E4DF] bg-[#FAF9F5] p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={qrDataUrl} alt="UPI Payment QR" className="h-40 w-40" />
                  <p className="mt-1 flex items-center gap-1 text-xs text-[#6B6A65]">
                    <QrCode className="h-3.5 w-3.5" />
                    Scan to pay {formatPaise(Math.abs(reminderParty.balance_paise))}
                  </p>
                </div>
              )}

              <textarea
                rows={4}
                value={reminderMsg}
                onChange={(e) => setReminderMsg(e.target.value)}
                className="w-full rounded-lg border border-[#E5E4DF] p-3 text-sm"
              />

              <div className="flex gap-2">
                <a
                  href={`https://wa.me/${(reminderParty.phone ?? "").replace(/\D/g, "")}?text=${encodeURIComponent(reminderMsg)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-medium text-white hover:bg-emerald-700"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send WhatsApp
                </a>
                <a
                  href={`sms:${reminderParty.phone ?? ""}?body=${encodeURIComponent(reminderMsg)}`}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-white px-3 py-2 text-xs font-medium text-[#1C1917] hover:bg-[#FAF9F5]"
                >
                  <Calendar className="h-3.5 w-3.5" />
                  Send SMS
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* RECORD INVOICE PAYMENT MODAL */}
      {payingInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#1C1917]">
                Record Payment — {payingInvoice.invoice_number}
              </h3>
              <button onClick={() => setPayingInvoice(null)}>
                <X className="h-5 w-5 text-[#6B6A65]" />
              </button>
            </div>
            <form onSubmit={handleRecordInvoicePayment} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs text-[#6B6A65]">Customer Party</label>
                <select
                  required
                  value={payPartyId}
                  onChange={(e) => setPayPartyId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                >
                  <option value="">Select party...</option>
                  {parties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="number"
                  step="0.01"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder="Amount (₹)"
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 font-mono text-sm"
                />
                <select
                  value={payMode}
                  onChange={(e) => setPayMode(e.target.value as LedgerPaymentMode)}
                  className="rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
                >
                  <option value="upi">UPI</option>
                  <option value="cash">Cash</option>
                  <option value="bank">Bank</option>
                </select>
              </div>
              <input
                type="date"
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className="w-full rounded-lg border border-[#E5E4DF] px-3 py-2 text-sm"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPayingInvoice(null)}
                  className="rounded-lg border border-[#E5E4DF] px-4 py-2 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPayment}
                  className="rounded-lg bg-[#D97757] px-4 py-2 text-sm font-medium text-white"
                >
                  {savingPayment ? "Recording..." : "Save Payment"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
