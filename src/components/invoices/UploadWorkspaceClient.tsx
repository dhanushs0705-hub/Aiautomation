"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, FileCheck2 } from "lucide-react";
import { InvoiceDropzone } from "@/components/invoices/InvoiceDropzone";
import { InvoiceSplitReview } from "@/components/invoices/InvoiceSplitReview";
import { useArtifactViewer } from "@/components/layout/ArtifactContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CATEGORY_BG_CLASSES } from "@/lib/constants";
import { formatCurrency, formatShortDate } from "@/lib/utils";
import type { Invoice, InvoiceCategory } from "@/types/database";

interface UploadWorkspaceClientProps {
  recentInvoices: Invoice[];
}

export function UploadWorkspaceClient({
  recentInvoices: initialRecent,
}: UploadWorkspaceClientProps) {
  const { openArtifact } = useArtifactViewer();
  const [recent, setRecent] = useState<Invoice[]>(initialRecent);
  const [activeInvoice, setActiveInvoice] = useState<Invoice | null>(
    initialRecent[0] ?? null
  );

  function handleProcessed(invoice: Invoice) {
    setActiveInvoice(invoice);
    setRecent((prev) => {
      const filtered = prev.filter((item) => item.id !== invoice.id);
      return [invoice, ...filtered].slice(0, 8);
    });
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-8 px-6 py-8">
      {/* Page Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#D97757]">
            Ingest &amp; Normalize
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-[#1A1915]">
            Invoice &amp; Receipt Workspace
          </h1>
          <p className="mt-1 text-xs text-[#6B6961]">
            Upload messy WhatsApp screenshots, PDFs, Word docs, or Excel
            sheets. Folio deduplicates, summarizes, and archives them as A4
            PDFs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/vault">
              View All in Vault
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </header>

      {/* Dropzone */}
      <InvoiceDropzone onProcessed={handleProcessed} />

      {/* Split-Pane Review of Latest / Selected Invoice */}
      {activeInvoice ? (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-[#1A1915]">
              <FileCheck2 className="h-4 w-4 text-[#D97757]" />
              Split-Pane Artifact Review
            </h2>
          </div>
          <InvoiceSplitReview
            key={activeInvoice.id}
            invoice={activeInvoice}
            onUpdated={(updated) => {
              setActiveInvoice(updated);
              setRecent((prev) =>
                prev.map((i) => (i.id === updated.id ? updated : i))
              );
            }}
          />
        </section>
      ) : null}

      {/* Recently Archived Strip */}
      {recent.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-sm font-semibold text-[#1A1915]">
            Recently Archived
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {recent.map((inv) => {
              const isSelected = activeInvoice?.id === inv.id;
              return (
                <div
                  key={inv.id}
                  onClick={() => setActiveInvoice(inv)}
                  className={`cursor-pointer rounded-xl border p-4 transition-all ${
                    isSelected
                      ? "border-[#D97757] bg-[#FBF0EC]/35 shadow-xs"
                      : "border-[#E5E4DF] bg-white hover:border-[#D4D2C9]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="truncate text-sm font-semibold text-[#1A1915]">
                      {inv.vendor_name}
                    </p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openArtifact(inv.id, inv);
                      }}
                      className="text-[11px] font-medium text-[#D97757] hover:underline cursor-pointer"
                    >
                      PDF
                    </button>
                  </div>
                  <p className="mt-1 font-mono-num text-base font-semibold text-[#1A1915]">
                    {formatCurrency(Number(inv.total_amount), inv.currency)}
                  </p>
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <Badge
                      className={
                        CATEGORY_BG_CLASSES[inv.category as InvoiceCategory] ||
                        ""
                      }
                    >
                      {inv.category}
                    </Badge>
                    <span className="text-[11px] text-[#7A776E]">
                      {formatShortDate(inv.invoice_date)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
