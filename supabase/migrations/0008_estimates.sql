-- =============================================================================
-- FOLIO: Migration 0008 — Estimation Bills / Quotations
-- Estimates are non-binding quotes and do NOT affect Revenue, Profit, or Ledger
-- until explicitly converted into a confirmed Tax Invoice.
-- =============================================================================

DO $$ BEGIN
  CREATE TYPE public.estimate_status AS ENUM ('draft', 'sent', 'accepted', 'rejected', 'converted');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.estimates (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  estimate_number      TEXT NOT NULL,
  estimate_date        DATE NOT NULL DEFAULT CURRENT_DATE,
  valid_until          DATE,
  customer             TEXT NOT NULL,
  customer_phone       TEXT,
  items                JSONB NOT NULL DEFAULT '[]'::jsonb,
  subtotal             NUMERIC(14, 2) NOT NULL DEFAULT 0,
  gst_percent          NUMERIC(5, 2) NOT NULL DEFAULT 0,
  gst_amount           NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_amount         NUMERIC(14, 2) NOT NULL DEFAULT 0,
  notes                TEXT,
  status               public.estimate_status NOT NULL DEFAULT 'draft',
  converted_invoice_id UUID REFERENCES public.created_invoices(id) ON DELETE SET NULL,
  business_snapshot    JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT estimates_unique_num_per_user UNIQUE (user_id, estimate_number)
);

CREATE INDEX IF NOT EXISTS idx_estimates_user_date
  ON public.estimates (user_id, estimate_date DESC, created_at DESC);

DROP TRIGGER IF EXISTS trg_estimates_updated_at ON public.estimates;
CREATE TRIGGER trg_estimates_updated_at
  BEFORE UPDATE ON public.estimates
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.estimates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own estimates" ON public.estimates;
CREATE POLICY "Users manage own estimates"
  ON public.estimates FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

NOTIFY pgrst, 'reload schema';
