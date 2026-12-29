-- =============================================================================
-- FOLIO: Migration 0006 — Ledger (Khata), Parties, Entries, Audits & UPI
-- Money stored strictly as BIGINT integer paise (1 INR = 100 paise)
-- =============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS business_upi_id TEXT;

DO $$ BEGIN
  CREATE TYPE public.ledger_party_type AS ENUM ('customer', 'supplier');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.ledger_direction AS ENUM ('you_gave', 'you_got');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.ledger_payment_mode AS ENUM ('cash', 'upi', 'bank', 'credit');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.ledger_entry_status AS ENUM ('active', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 1. Parties (Customers & Suppliers)
CREATE TABLE IF NOT EXISTS public.ledger_parties (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type                  public.ledger_party_type NOT NULL DEFAULT 'customer',
  name                  TEXT NOT NULL,
  phone                 TEXT,
  address               TEXT,
  gstin                 TEXT,
  opening_balance_paise BIGINT NOT NULL DEFAULT 0,
  opening_direction     public.ledger_direction NOT NULL DEFAULT 'you_gave',
  due_date              DATE,
  is_archived           BOOLEAN NOT NULL DEFAULT FALSE,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT ledger_opening_nonneg CHECK (opening_balance_paise >= 0)
);

CREATE INDEX IF NOT EXISTS idx_ledger_parties_user ON public.ledger_parties (user_id, is_archived, name);

DROP TRIGGER IF EXISTS trg_ledger_parties_updated_at ON public.ledger_parties;
CREATE TRIGGER trg_ledger_parties_updated_at
  BEFORE UPDATE ON public.ledger_parties
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 2. Ledger Entries ("you_gave" = receivable/debit, "you_got" = payable/credit/payment)
CREATE TABLE IF NOT EXISTS public.ledger_entries (
  id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  party_id                    UUID NOT NULL REFERENCES public.ledger_parties(id) ON DELETE CASCADE,
  direction                   public.ledger_direction NOT NULL,
  amount_paise                BIGINT NOT NULL CHECK (amount_paise > 0),
  entry_date                  DATE NOT NULL DEFAULT CURRENT_DATE,
  payment_mode                public.ledger_payment_mode NOT NULL DEFAULT 'cash',
  note                        TEXT,
  attachment_url              TEXT,
  status                      public.ledger_entry_status NOT NULL DEFAULT 'active',
  linked_created_invoice_id   UUID REFERENCES public.created_invoices(id) ON DELETE SET NULL,
  linked_uploaded_invoice_id  UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
  entry_kind                  TEXT NOT NULL DEFAULT 'manual' CHECK (entry_kind IN ('manual', 'invoice_charge', 'invoice_payment')),
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_party ON public.ledger_entries (user_id, party_id, entry_date ASC, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_date ON public.ledger_entries (user_id, entry_date DESC);

-- Prevent double-counting the same created invoice or uploaded bill as a charge
CREATE UNIQUE INDEX IF NOT EXISTS uniq_ledger_created_invoice_charge
  ON public.ledger_entries (user_id, linked_created_invoice_id)
  WHERE linked_created_invoice_id IS NOT NULL
    AND entry_kind = 'invoice_charge'
    AND status = 'active';

CREATE UNIQUE INDEX IF NOT EXISTS uniq_ledger_uploaded_invoice_charge
  ON public.ledger_entries (user_id, linked_uploaded_invoice_id)
  WHERE linked_uploaded_invoice_id IS NOT NULL
    AND entry_kind = 'invoice_charge'
    AND status = 'active';

DROP TRIGGER IF EXISTS trg_ledger_entries_updated_at ON public.ledger_entries;
CREATE TRIGGER trg_ledger_entries_updated_at
  BEFORE UPDATE ON public.ledger_entries
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 3. Immutable Audit Trail for Edits & Cancellations
CREATE TABLE IF NOT EXISTS public.ledger_entry_audits (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  entry_id       UUID NOT NULL REFERENCES public.ledger_entries(id) ON DELETE CASCADE,
  action         TEXT NOT NULL CHECK (action IN ('edited', 'cancelled')),
  previous_state JSONB NOT NULL,
  new_state      JSONB NOT NULL,
  reason         TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_audits_entry ON public.ledger_entry_audits (entry_id, created_at DESC);

-- 4. Row-Level Security (Users only see their own data)
ALTER TABLE public.ledger_parties      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_entries      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_entry_audits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own ledger_parties" ON public.ledger_parties;
CREATE POLICY "Users manage own ledger_parties"
  ON public.ledger_parties FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

DROP POLICY IF EXISTS "Users manage own ledger_entries" ON public.ledger_entries;
CREATE POLICY "Users manage own ledger_entries"
  ON public.ledger_entries FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

DROP POLICY IF EXISTS "Users manage own ledger_entry_audits" ON public.ledger_entry_audits;
CREATE POLICY "Users manage own ledger_entry_audits"
  ON public.ledger_entry_audits FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

NOTIFY pgrst, 'reload schema';
