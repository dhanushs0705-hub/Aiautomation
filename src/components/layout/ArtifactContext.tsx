"use client";

import React, { createContext, useContext, useState, useCallback } from "react";
import type { Invoice } from "@/types/database";

interface ArtifactContextValue {
  activeInvoiceId: string | null;
  activeInvoiceMeta: Partial<Invoice> | null;
  openArtifact: (invoiceId: string, meta?: Partial<Invoice>) => void;
  closeArtifact: () => void;
}

const ArtifactContext = createContext<ArtifactContextValue>({
  activeInvoiceId: null,
  activeInvoiceMeta: null,
  openArtifact: () => {},
  closeArtifact: () => {},
});

export function ArtifactProvider({ children }: { children: React.ReactNode }) {
  const [activeInvoiceId, setActiveInvoiceId] = useState<string | null>(null);
  const [activeInvoiceMeta, setActiveInvoiceMeta] =
    useState<Partial<Invoice> | null>(null);

  const openArtifact = useCallback(
    (invoiceId: string, meta?: Partial<Invoice>) => {
      setActiveInvoiceId(invoiceId);
      setActiveInvoiceMeta(meta ?? null);
    },
    []
  );

  const closeArtifact = useCallback(() => {
    setActiveInvoiceId(null);
    setActiveInvoiceMeta(null);
  }, []);

  return (
    <ArtifactContext.Provider
      value={{ activeInvoiceId, activeInvoiceMeta, openArtifact, closeArtifact }}
    >
      {children}
    </ArtifactContext.Provider>
  );
}

export function useArtifactViewer() {
  return useContext(ArtifactContext);
}
