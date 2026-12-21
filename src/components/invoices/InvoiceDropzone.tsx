"use client";

import React, { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  UploadCloud,
  FileText,
  Image as ImageIcon,
  FileSpreadsheet,
  Loader2,
  AlertTriangle,
  Sparkles,
  CheckCircle2,
  ExternalLink,
} from "lucide-react";
import { cn, formatCurrency } from "@/lib/utils";
import { SUPPORTED_EXTENSIONS } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { Invoice } from "@/types/database";

interface InvoiceDropzoneProps {
  onProcessed: (invoice: Invoice) => void;
}

export function InvoiceDropzone({ onProcessed }: InvoiceDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [activeFileName, setActiveFileName] = useState<string | null>(null);
  const [duplicateInvoice, setDuplicateInvoice] = useState<Invoice | null>(
    null
  );

  const handleFile = useCallback(
    async (file: File) => {
      setDuplicateInvoice(null);
      setActiveFileName(file.name);
      setUploading(true);

      try {
        const formData = new FormData();
        formData.append("file", file);

        const res = await fetch("/api/invoices/ingest", {
          method: "POST",
          body: formData,
        });
        const data = await res.json();

        if (res.status === 409 && data.duplicate && data.invoice) {
          setDuplicateInvoice(data.invoice);
          toast.warning("Duplicate invoice detected in your vault.");
          return;
        }

        if (!res.ok) {
          toast.error(data.error || "Failed to process invoice.");
          return;
        }

        toast.success(
          `Archived ${data.invoice.vendor_name} (${formatCurrency(
            Number(data.invoice.total_amount),
            data.invoice.currency
          )})`
        );
        onProcessed(data.invoice);
      } catch {
        toast.error("Network error while uploading invoice.");
      } finally {
        setUploading(false);
        setActiveFileName(null);
      }
    },
    [onProcessed]
  );

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void handleFile(file);
    }
  }

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        onClick={() => !uploading && inputRef.current?.click()}
        className={cn(
          "group relative flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-all",
          dragging
            ? "border-[#D97757] bg-[#FBF0EC]/60 scale-[1.005]"
            : "border-[#D4D2C9] bg-white hover:border-[#D97757]/60 hover:bg-[#FAF9F5]",
          uploading && "pointer-events-none opacity-80"
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept={SUPPORTED_EXTENSIONS.join(",")}
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
            e.target.value = "";
          }}
        />

        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E5E4DF] bg-[#FAF9F5] text-[#D97757] shadow-2xs transition-transform group-hover:scale-105">
          {uploading ? (
            <Loader2 className="h-6 w-6 animate-spin" />
          ) : (
            <UploadCloud className="h-6 w-6" />
          )}
        </div>

        <h3 className="font-display text-base font-semibold text-[#1A1915]">
          {uploading
            ? `Normalizing & summarizing "${activeFileName}"...`
            : "Drop a WhatsApp receipt, screenshot, or invoice"}
        </h3>
        <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#6B6961]">
          {uploading
            ? "Computing MD5 hash, extracting structured line items with Vision AI, and archiving as a standardized A4 PDF."
            : "Drag & drop or click to browse. Every upload is deduplicated, converted to archival PDF, and indexed for instant AI search."}
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <Badge variant="neutral">
            <ImageIcon className="h-3 w-3 text-[#D97757]" />
            JPG / PNG / WebP
          </Badge>
          <Badge variant="neutral">
            <FileText className="h-3 w-3 text-[#5B7C99]" />
            PDF / DOCX / TXT
          </Badge>
          <Badge variant="neutral">
            <FileSpreadsheet className="h-3 w-3 text-[#4C7050]" />
            XLSX
          </Badge>
          <Badge variant="default">
            <Sparkles className="h-3 w-3" />
            AI Vision + PDF Archival
          </Badge>
        </div>
      </div>

      {/* MD5 Duplicate Alert */}
      {duplicateInvoice && (
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#E7D6BF] bg-[#F8F2EA] p-4 sm:flex-row sm:items-center animate-folio-in">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B8864E]" />
            <div>
              <p className="text-sm font-semibold text-[#1A1915]">
                Duplicate invoice detected
              </p>
              <p className="mt-0.5 text-xs text-[#6B6961]">
                An identical file (MD5:{" "}
                <span className="font-mono-num">
                  {duplicateInvoice.md5_hash.slice(0, 10)}...
                </span>
                ) is already archived as{" "}
                <strong className="text-[#1A1915]">
                  {duplicateInvoice.vendor_name}
                </strong>{" "}
                ({formatCurrency(Number(duplicateInvoice.total_amount), duplicateInvoice.currency)}).
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button variant="outline" size="sm" asChild>
              <Link href={`/vault/${duplicateInvoice.id}`}>
                <ExternalLink className="h-3.5 w-3.5" />
                View Existing Record
              </Link>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onProcessed(duplicateInvoice)}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Inspect
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
