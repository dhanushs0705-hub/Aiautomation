-- =============================================================================
-- FOLIO: Migration 0004 — Voice Invoice Generator (Separate from Uploaded Bills)
-- Run this in Supabase SQL Editor
-- =============================================================================

-- 1. Save business details once per user on profiles
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS business_name    TEXT,
  ADD COLUMN IF NOT EXISTS business_address TEXT,
  ADD COLUMN IF NOT EXISTS business_phone   TEXT,
  ADD COLUMN IF NOT EXISTS business_gstin   TEXT;

-- 2. Separate created_invoices table (does NOT affect uploaded invoices / total spent)
DO $$ BEGIN
  CREATE TYPE public.created_invoice_status AS ENUM ('unpaid', 'paid');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.created_invoices (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  invoice_number    TEXT NOT NULL,
  invoice_date      DATE NOT NULL DEFAULT CURRENT_DATE,
  customer          TEXT NOT NULL,
  customer_phone    TEXT,
  items             JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal          NUMERIC(14, 2) NOT NULL DEFAULT 0,
  gst_percent       NUMERIC(5, 2) NOT NULL DEFAULT 0,
  gst_amount        NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_amount      NUMERIC(14, 2) NOT NULL DEFAULT 0,
  notes             TEXT,
  status            public.created_invoice_status NOT NULL DEFAULT 'unpaid',
  transcript        TEXT,
  business_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT created_invoices_unique_num_per_user UNIQUE (user_id, invoice_number)
);

CREATE INDEX IF NOT EXISTS idx_created_invoices_user_date
  ON public.created_invoices (user_id, invoice_date DESC, created_at DESC);

DROP TRIGGER IF EXISTS trg_created_invoices_updated_at ON public.created_invoices;
CREATE TRIGGER trg_created_invoices_updated_at
  BEFORE UPDATE ON public.created_invoices
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 3. Row-Level Security (users see ONLY their own created invoices)
ALTER TABLE public.created_invoices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own created invoices" ON public.created_invoices;
CREATE POLICY "Users manage own created invoices"
  ON public.created_invoices FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

NOTIFY pgrst, 'reload schema';
