-- =============================================================================
-- FOLIO: Migration 0007 — Profit & Investment, Product Costs & Business Expenses
-- Money stored strictly as BIGINT integer paise (1 INR = 100 paise)
-- =============================================================================

DO $$ BEGIN
  CREATE TYPE public.capital_tx_type AS ENUM ('investment', 'withdrawal', 'loan_repayment');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.capital_source_type AS ENUM ('own_money', 'loan', 'partner');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 1. Capital Transactions (Investments, Withdrawals, Loan Principal Repayments)
CREATE TABLE IF NOT EXISTS public.capital_transactions (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  tx_type        public.capital_tx_type NOT NULL DEFAULT 'investment',
  source         public.capital_source_type NOT NULL DEFAULT 'own_money',
  amount_paise   BIGINT NOT NULL CHECK (amount_paise > 0),
  entry_date     DATE NOT NULL DEFAULT CURRENT_DATE,
  purpose        TEXT,
  attachment_url TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_capital_tx_user_date
  ON public.capital_transactions (user_id, entry_date DESC, created_at DESC);

DROP TRIGGER IF EXISTS trg_capital_tx_updated_at ON public.capital_transactions;
CREATE TRIGGER trg_capital_tx_updated_at
  BEFORE UPDATE ON public.capital_transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 2. Business Expenses (Rent, Transport, Salary, Loan Interest, etc.)
--    NOTE: Buying stock is NOT an expense until sold; linked_uploaded_invoice_id
--    prevents counting the same uploaded bill as both stock and expense.
CREATE TABLE IF NOT EXISTS public.business_expenses (
  id                         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category                   TEXT NOT NULL DEFAULT 'Other',
  amount_paise               BIGINT NOT NULL CHECK (amount_paise > 0),
  entry_date                 DATE NOT NULL DEFAULT CURRENT_DATE,
  note                       TEXT,
  attachment_url             TEXT,
  linked_uploaded_invoice_id UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_business_expenses_user_date
  ON public.business_expenses (user_id, entry_date DESC, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_expense_uploaded_invoice
  ON public.business_expenses (user_id, linked_uploaded_invoice_id)
  WHERE linked_uploaded_invoice_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_business_expenses_updated_at ON public.business_expenses;
CREATE TRIGGER trg_business_expenses_updated_at
  BEFORE UPDATE ON public.business_expenses
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 3. Product Catalog with Cost Price & Selling Price
CREATE TABLE IF NOT EXISTS public.product_catalog (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name                TEXT NOT NULL,
  sku                 TEXT,
  cost_price_paise    BIGINT NOT NULL CHECK (cost_price_paise >= 0),
  selling_price_paise BIGINT NOT NULL CHECK (selling_price_paise >= 0),
  stock_qty           NUMERIC(14, 2) NOT NULL DEFAULT 0,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uniq_product_catalog_user_name
  ON public.product_catalog (user_id, LOWER(name));

DROP TRIGGER IF EXISTS trg_product_catalog_updated_at ON public.product_catalog;
CREATE TRIGGER trg_product_catalog_updated_at
  BEFORE UPDATE ON public.product_catalog
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 4. Row-Level Security
ALTER TABLE public.capital_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_expenses    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_catalog      ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own capital_transactions" ON public.capital_transactions;
CREATE POLICY "Users manage own capital_transactions"
  ON public.capital_transactions FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

DROP POLICY IF EXISTS "Users manage own business_expenses" ON public.business_expenses;
CREATE POLICY "Users manage own business_expenses"
  ON public.business_expenses FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

DROP POLICY IF EXISTS "Users manage own product_catalog" ON public.product_catalog;
CREATE POLICY "Users manage own product_catalog"
  ON public.product_catalog FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

NOTIFY pgrst, 'reload schema';
