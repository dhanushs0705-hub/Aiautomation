"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  X,
  Download,
  ExternalLink,
  FileText,
  Calendar,
  Tag,
  Loader2,
  Edit3,
} from "lucide-react";
import { useArtifactViewer } from "@/components/layout/ArtifactContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { CATEGORY_BG_CLASSES } from "@/lib/constants";
import { formatCurrency, formatShortDate } from "@/lib/utils";
import type { Invoice, InvoiceCategory } from "@/types/database";

export function PdfArtifactDrawer() {
  const { activeInvoiceId, activeInvoiceMeta, closeArtifact } =
    useArtifactViewer();
  const [invoice, setInvoice] = useState<Partial<Invoice> | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!activeInvoiceId) {
      setInvoice(null);
      return;
    }

    setInvoice(activeInvoiceMeta ?? null);
    let cancelled = false;
    setLoading(true);

    fetch(`/api/invoices/${activeInvoiceId}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.invoice) {
          setInvoice(data.invoice);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeInvoiceId, activeInvoiceMeta]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeArtifact();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeArtifact]);

  if (!activeInvoiceId) return null;

  const pdfUrl = `/api/invoices/${activeInvoiceId}/pdf`;
  const downloadUrl = `/api/invoices/${activeInvoiceId}/pdf?download=1`;
  const category = (invoice?.category || "Other") as InvoiceCategory;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-[#19212D]/20 backdrop-blur-[1px] transition-opacity"
        onClick={closeArtifact}
      />

      {/* Slide-over panel */}
      <aside className="relative z-10 flex h-full w-full max-w-2xl flex-col border-l border-[#E1E4E8] bg-[#FFFFFF] shadow-2xl animate-folio-in">
        {/* Header */}
        <header className="flex items-start justify-between gap-4 border-b border-[#E1E4E8] bg-white px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-[#B54708]" />
              <h2 className="truncate font-display text-base font-semibold text-[#19212D]">
                {invoice?.vendor_name || "Invoice Artifact"}
              </h2>
              {loading && (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#687282]" />
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#596270]">
              {invoice?.invoice_date && (
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3 w-3" />
                  {formatShortDate(invoice.invoice_date)}
                </span>
              )}
              {invoice?.invoice_number && (
                <span className="font-mono-num rounded bg-[#F7F8FA] px-1.5 py-0.5 text-[11px] text-[#495567]">
                  #{invoice.invoice_number}
                </span>
              )}
              {invoice?.category && (
                <Badge className={CATEGORY_BG_CLASSES[category] || ""}>
                  <Tag className="h-2.5 w-2.5" />
                  {invoice.category}
                </Badge>
              )}
              {invoice?.total_amount !== undefined && (
                <span className="font-mono-num font-semibold text-[#19212D]">
                  {formatCurrency(
                    Number(invoice.total_amount),
                    invoice.currency || "INR"
                  )}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Button variant="outline" size="sm" asChild>
              <Link href={`/vault/${activeInvoiceId}`} onClick={closeArtifact}>
                <Edit3 className="h-3.5 w-3.5" />
                Edit
              </Link>
            </Button>
            <Button variant="outline" size="icon-sm" asChild title="Open PDF in new tab">
              <a href={pdfUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </Button>
            <Button variant="default" size="icon-sm" asChild title="Download PDF">
              <a href={downloadUrl}>
                <Download className="h-3.5 w-3.5" />
              </a>
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={closeArtifact}
              aria-label="Close artifact viewer"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </header>

        {/* Executive Summary Strip */}
        {invoice?.executive_summary && (
          <div className="border-b border-[#E1E4E8] bg-[#FFF1E7]/45 px-5 py-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#993B08]">
              AI Summary
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[#293342]">
              {invoice.executive_summary}
            </p>
          </div>
        )}

        {/* PDF Preview Iframe */}
        <div className="flex-1 bg-[#F1F3F6] p-3">
          <div className="h-full w-full overflow-hidden rounded-xl border border-[#E1E4E8] bg-white shadow-inner">
            <iframe
              key={activeInvoiceId}
              src={`${pdfUrl}#toolbar=1&navpanes=0`}
              title="Archival Invoice PDF"
              className="h-full w-full border-0"
            />
          </div>
        </div>
      </aside>
    </div>
  );
}
