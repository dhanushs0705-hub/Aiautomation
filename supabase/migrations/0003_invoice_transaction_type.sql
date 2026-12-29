-- =============================================================================
-- FOLIO: Migration 0003 — Invoice Transaction Type (Bought vs Sold)
-- Run this in Supabase SQL Editor
-- =============================================================================

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS transaction_type TEXT NOT NULL DEFAULT 'bought';

DO $$ BEGIN
  ALTER TABLE public.invoices
    ADD CONSTRAINT invoices_transaction_type_check
    CHECK (transaction_type IN ('bought', 'sold'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_invoices_user_tx_type
  ON public.invoices (user_id, transaction_type);

NOTIFY pgrst, 'reload schema';
