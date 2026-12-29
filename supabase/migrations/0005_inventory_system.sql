-- =============================================================================
-- FOLIO: Migration 0005 — Integrated Multi-Location Inventory Management System
-- Features: Immutable Stock Ledger, 3-Bucket Stock (Physical/Reserved/Available),
--           Atomic Row-Locked RPCs (FOR UPDATE), RBAC & RLS
-- =============================================================================

-- 1. Locations (Warehouses, Retail Stores, Transit Hubs)
CREATE TABLE IF NOT EXISTS public.inv_locations (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  code       TEXT NOT NULL,
  name       TEXT NOT NULL,
  type       TEXT NOT NULL DEFAULT 'WAREHOUSE' CHECK (type IN ('WAREHOUSE', 'RETAIL_STORE', 'TRANSIT_HUB')),
  address    TEXT,
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, code)
);

-- 2. Hierarchical Categories
CREATE TABLE IF NOT EXISTS public.inv_categories (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  parent_id  UUID REFERENCES public.inv_categories(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, name)
);

-- 3. Suppliers
CREATE TABLE IF NOT EXISTS public.inv_suppliers (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  email          TEXT,
  phone          TEXT,
  payment_terms  TEXT NOT NULL DEFAULT 'Net 30',
  lead_time_days INTEGER NOT NULL DEFAULT 7,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, name)
);

-- 4. Products & Product Variants
CREATE TABLE IF NOT EXISTS public.inv_products (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category_id UUID REFERENCES public.inv_categories(id) ON DELETE SET NULL,
  name        TEXT NOT NULL,
  brand       TEXT,
  description TEXT,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.inv_variants (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  product_id      UUID NOT NULL REFERENCES public.inv_products(id) ON DELETE CASCADE,
  sku             TEXT NOT NULL,
  barcode         TEXT,
  name            TEXT NOT NULL,
  size            TEXT,
  color           TEXT,
  unit_of_measure TEXT NOT NULL DEFAULT 'PCS',
  cost_price      NUMERIC(12, 2) NOT NULL DEFAULT 0,
  selling_price   NUMERIC(12, 2) NOT NULL DEFAULT 0,
  tax_rate        NUMERIC(5, 2) NOT NULL DEFAULT 18.00,
  reorder_point   INTEGER NOT NULL DEFAULT 10,
  reorder_qty     INTEGER NOT NULL DEFAULT 25,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, sku)
);

-- 5. Three-Bucket Inventory Levels (physical_qty, reserved_qty, computed available = physical - reserved)
CREATE TABLE IF NOT EXISTS public.inv_levels (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  variant_id   UUID NOT NULL REFERENCES public.inv_variants(id) ON DELETE CASCADE,
  location_id  UUID NOT NULL REFERENCES public.inv_locations(id) ON DELETE CASCADE,
  physical_qty INTEGER NOT NULL DEFAULT 0 CHECK (physical_qty >= 0),
  reserved_qty INTEGER NOT NULL DEFAULT 0 CHECK (reserved_qty >= 0),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (variant_id, location_id)
);

-- 6. Immutable Stock Movement Ledger
CREATE TABLE IF NOT EXISTS public.inv_movements (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  variant_id     UUID NOT NULL REFERENCES public.inv_variants(id) ON DELETE CASCADE,
  location_id    UUID NOT NULL REFERENCES public.inv_locations(id) ON DELETE CASCADE,
  type           TEXT NOT NULL CHECK (type IN ('PURCHASE_RECEIPT', 'SALE', 'TRANSFER_IN', 'TRANSFER_OUT', 'DAMAGE', 'RETURN', 'ADJUSTMENT')),
  quantity_delta INTEGER NOT NULL,
  reference_type TEXT NOT NULL,
  reference_id   TEXT NOT NULL,
  reason         TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inv_movements_user_created ON public.inv_movements (user_id, created_at DESC);

-- 7. Purchase Orders
CREATE TABLE IF NOT EXISTS public.inv_purchase_orders (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  po_number     TEXT NOT NULL,
  supplier_id   UUID NOT NULL REFERENCES public.inv_suppliers(id) ON DELETE RESTRICT,
  location_id   UUID NOT NULL REFERENCES public.inv_locations(id) ON DELETE RESTRICT,
  status        TEXT NOT NULL DEFAULT 'ORDERED' CHECK (status IN ('DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED')),
  notes         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, po_number)
);

CREATE TABLE IF NOT EXISTS public.inv_purchase_order_items (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  po_id        UUID NOT NULL REFERENCES public.inv_purchase_orders(id) ON DELETE CASCADE,
  variant_id   UUID NOT NULL REFERENCES public.inv_variants(id) ON DELETE CASCADE,
  ordered_qty  INTEGER NOT NULL CHECK (ordered_qty > 0),
  received_qty INTEGER NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
  unit_cost    NUMERIC(12, 2) NOT NULL DEFAULT 0,
  UNIQUE (po_id, variant_id)
);

-- 8. Sales Orders
CREATE TABLE IF NOT EXISTS public.inv_sales_orders (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  order_number   TEXT NOT NULL,
  location_id    UUID NOT NULL REFERENCES public.inv_locations(id) ON DELETE RESTRICT,
  customer_name  TEXT NOT NULL,
  customer_email TEXT,
  status         TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'SHIPPED', 'CANCELLED')),
  subtotal       NUMERIC(12, 2) NOT NULL DEFAULT 0,
  tax_amount     NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_amount   NUMERIC(12, 2) NOT NULL DEFAULT 0,
  notes          TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, order_number)
);

CREATE TABLE IF NOT EXISTS public.inv_sales_order_items (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  so_id      UUID NOT NULL REFERENCES public.inv_sales_orders(id) ON DELETE CASCADE,
  variant_id UUID NOT NULL REFERENCES public.inv_variants(id) ON DELETE CASCADE,
  quantity   INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
  tax_rate   NUMERIC(5, 2) NOT NULL DEFAULT 18.00,
  UNIQUE (so_id, variant_id)
);

-- 9. Stock Transfers
CREATE TABLE IF NOT EXISTS public.inv_transfers (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                 UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  transfer_number         TEXT NOT NULL,
  source_location_id      UUID NOT NULL REFERENCES public.inv_locations(id) ON DELETE RESTRICT,
  destination_location_id UUID NOT NULL REFERENCES public.inv_locations(id) ON DELETE RESTRICT,
  status                  TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (status IN ('PENDING', 'COMPLETED', 'CANCELLED')),
  notes                   TEXT,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, transfer_number)
);

CREATE TABLE IF NOT EXISTS public.inv_transfer_items (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id UUID NOT NULL REFERENCES public.inv_transfers(id) ON DELETE CASCADE,
  variant_id  UUID NOT NULL REFERENCES public.inv_variants(id) ON DELETE CASCADE,
  quantity    INTEGER NOT NULL CHECK (quantity > 0),
  UNIQUE (transfer_id, variant_id)
);

-- 10. Enable RLS on all Inventory Tables
ALTER TABLE public.inv_locations            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inv_categories           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inv_suppliers            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inv_products             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inv_variants             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inv_levels               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inv_movements            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inv_purchase_orders      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inv_purchase_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inv_sales_orders         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inv_sales_order_items    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inv_transfers            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inv_transfer_items       ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own inv_locations" ON public.inv_locations;
CREATE POLICY "Users manage own inv_locations" ON public.inv_locations FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

DROP POLICY IF EXISTS "Users manage own inv_categories" ON public.inv_categories;
CREATE POLICY "Users manage own inv_categories" ON public.inv_categories FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

DROP POLICY IF EXISTS "Users manage own inv_suppliers" ON public.inv_suppliers;
CREATE POLICY "Users manage own inv_suppliers" ON public.inv_suppliers FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

DROP POLICY IF EXISTS "Users manage own inv_products" ON public.inv_products;
CREATE POLICY "Users manage own inv_products" ON public.inv_products FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

DROP POLICY IF EXISTS "Users manage own inv_variants" ON public.inv_variants;
CREATE POLICY "Users manage own inv_variants" ON public.inv_variants FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

DROP POLICY IF EXISTS "Users manage own inv_levels" ON public.inv_levels;
CREATE POLICY "Users manage own inv_levels" ON public.inv_levels FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

DROP POLICY IF EXISTS "Users manage own inv_movements" ON public.inv_movements;
CREATE POLICY "Users manage own inv_movements" ON public.inv_movements FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

DROP POLICY IF EXISTS "Users manage own inv_purchase_orders" ON public.inv_purchase_orders;
CREATE POLICY "Users manage own inv_purchase_orders" ON public.inv_purchase_orders FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

DROP POLICY IF EXISTS "Users manage own inv_purchase_order_items" ON public.inv_purchase_order_items;
CREATE POLICY "Users manage own inv_purchase_order_items" ON public.inv_purchase_order_items FOR ALL
  USING (EXISTS (SELECT 1 FROM public.inv_purchase_orders p WHERE p.id = po_id AND p.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.inv_purchase_orders p WHERE p.id = po_id AND p.user_id = auth.uid()));

DROP POLICY IF EXISTS "Users manage own inv_sales_orders" ON public.inv_sales_orders;
CREATE POLICY "Users manage own inv_sales_orders" ON public.inv_sales_orders FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

DROP POLICY IF EXISTS "Users manage own inv_sales_order_items" ON public.inv_sales_order_items;
CREATE POLICY "Users manage own inv_sales_order_items" ON public.inv_sales_order_items FOR ALL
  USING (EXISTS (SELECT 1 FROM public.inv_sales_orders s WHERE s.id = so_id AND s.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.inv_sales_orders s WHERE s.id = so_id AND s.user_id = auth.uid()));

DROP POLICY IF EXISTS "Users manage own inv_transfers" ON public.inv_transfers;
CREATE POLICY "Users manage own inv_transfers" ON public.inv_transfers FOR ALL
  USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))
  WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()));

DROP POLICY IF EXISTS "Users manage own inv_transfer_items" ON public.inv_transfer_items;
CREATE POLICY "Users manage own inv_transfer_items" ON public.inv_transfer_items FOR ALL
  USING (EXISTS (SELECT 1 FROM public.inv_transfers t WHERE t.id = transfer_id AND t.user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.inv_transfers t WHERE t.id = transfer_id AND t.user_id = auth.uid()));

-- 11. Atomic Row-Locked RPCs (FOR UPDATE)
CREATE OR REPLACE FUNCTION public.inv_create_sales_order(
  p_user_id       UUID,
  p_location_id   UUID,
  p_customer_name TEXT,
  p_notes         TEXT,
  p_items         JSONB -- [{ "variant_id": "...", "quantity": 2 }]
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_so_id     UUID;
  v_order_num TEXT;
  v_item      JSONB;
  v_var_id    UUID;
  v_qty       INTEGER;
  v_phys      INTEGER;
  v_res       INTEGER;
  v_avail     INTEGER;
  v_price     NUMERIC(12,2);
  v_tax_rate  NUMERIC(5,2);
  v_sku       TEXT;
  v_sub       NUMERIC(12,2) := 0;
  v_tax       NUMERIC(12,2) := 0;
BEGIN
  v_order_num := 'SO-' || to_char(NOW(), 'YYYY') || '-' || LPAD((floor(random()*900000)+100000)::TEXT, 6, '0');

  INSERT INTO public.inv_sales_orders (user_id, order_number, location_id, customer_name, status, notes)
  VALUES (p_user_id, v_order_num, p_location_id, p_customer_name, 'PENDING', p_notes)
  RETURNING id INTO v_so_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) ORDER BY (value->>'variant_id')
  LOOP
    v_var_id := (v_item->>'variant_id')::UUID;
    v_qty    := (v_item->>'quantity')::INTEGER;

    SELECT sku, selling_price, tax_rate INTO v_sku, v_price, v_tax_rate
    FROM public.inv_variants WHERE id = v_var_id AND user_id = p_user_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Variant not found'; END IF;

    INSERT INTO public.inv_levels (user_id, variant_id, location_id, physical_qty, reserved_qty)
    VALUES (p_user_id, v_var_id, p_location_id, 0, 0)
    ON CONFLICT (variant_id, location_id) DO NOTHING;

    SELECT physical_qty, reserved_qty INTO v_phys, v_res
    FROM public.inv_levels WHERE variant_id = v_var_id AND location_id = p_location_id
    FOR UPDATE;

    v_avail := v_phys - v_res;
    IF v_avail < v_qty THEN
      RAISE EXCEPTION 'Insufficient available stock for %: available %, requested %', v_sku, v_avail, v_qty;
    END IF;

    UPDATE public.inv_levels SET reserved_qty = reserved_qty + v_qty, updated_at = NOW()
    WHERE variant_id = v_var_id AND location_id = p_location_id;

    INSERT INTO public.inv_sales_order_items (so_id, variant_id, quantity, unit_price, tax_rate)
    VALUES (v_so_id, v_var_id, v_qty, v_price, v_tax_rate);

    v_sub := v_sub + (v_price * v_qty);
    v_tax := v_tax + ((v_price * v_qty) * (v_tax_rate / 100));
  END LOOP;

  UPDATE public.inv_sales_orders
  SET subtotal = ROUND(v_sub, 2), tax_amount = ROUND(v_tax, 2), total_amount = ROUND(v_sub + v_tax, 2)
  WHERE id = v_so_id;

  RETURN v_so_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.inv_confirm_sales_order(p_user_id UUID, p_so_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_so   RECORD;
  v_item RECORD;
  v_phys INTEGER;
  v_res  INTEGER;
BEGIN
  SELECT * INTO v_so FROM public.inv_sales_orders WHERE id = p_so_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sales order not found'; END IF;
  IF v_so.status <> 'PENDING' THEN RAISE EXCEPTION 'Only PENDING orders can be confirmed'; END IF;

  FOR v_item IN SELECT * FROM public.inv_sales_order_items WHERE so_id = p_so_id
  LOOP
    SELECT physical_qty, reserved_qty INTO v_phys, v_res
    FROM public.inv_levels WHERE variant_id = v_item.variant_id AND location_id = v_so.location_id FOR UPDATE;

    IF v_phys < v_item.quantity OR v_res < v_item.quantity THEN
      RAISE EXCEPTION 'Insufficient reserved/physical stock to confirm order';
    END IF;

    UPDATE public.inv_levels
    SET physical_qty = physical_qty - v_item.quantity,
        reserved_qty = reserved_qty - v_item.quantity,
        updated_at = NOW()
    WHERE variant_id = v_item.variant_id AND location_id = v_so.location_id;

    INSERT INTO public.inv_movements (user_id, variant_id, location_id, type, quantity_delta, reference_type, reference_id, reason)
    VALUES (p_user_id, v_item.variant_id, v_so.location_id, 'SALE', -v_item.quantity, 'SO', p_so_id::TEXT, 'Fulfilled ' || v_so.order_number);
  END LOOP;

  UPDATE public.inv_sales_orders SET status = 'CONFIRMED' WHERE id = p_so_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.inv_cancel_sales_order(p_user_id UUID, p_so_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_so   RECORD;
  v_item RECORD;
BEGIN
  SELECT * INTO v_so FROM public.inv_sales_orders WHERE id = p_so_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sales order not found'; END IF;
  IF v_so.status <> 'PENDING' THEN RAISE EXCEPTION 'Only PENDING orders can be cancelled'; END IF;

  FOR v_item IN SELECT * FROM public.inv_sales_order_items WHERE so_id = p_so_id
  LOOP
    UPDATE public.inv_levels
    SET reserved_qty = GREATEST(0, reserved_qty - v_item.quantity), updated_at = NOW()
    WHERE variant_id = v_item.variant_id AND location_id = v_so.location_id;
  END LOOP;

  UPDATE public.inv_sales_orders SET status = 'CANCELLED' WHERE id = p_so_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.inv_receive_po(p_user_id UUID, p_po_id UUID, p_items JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_po      RECORD;
  v_item    JSONB;
  v_var_id  UUID;
  v_qty     INTEGER;
  v_po_item RECORD;
  v_all_done BOOLEAN;
BEGIN
  SELECT * INTO v_po FROM public.inv_purchase_orders WHERE id = p_po_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Purchase order not found'; END IF;
  IF v_po.status IN ('RECEIVED', 'CANCELLED') THEN RAISE EXCEPTION 'PO already closed'; END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_var_id := (v_item->>'variant_id')::UUID;
    v_qty    := (v_item->>'receive_qty')::INTEGER;
    IF v_qty <= 0 THEN CONTINUE; END IF;

    SELECT * INTO v_po_item FROM public.inv_purchase_order_items WHERE po_id = p_po_id AND variant_id = v_var_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item not on PO'; END IF;
    IF v_qty > (v_po_item.ordered_qty - v_po_item.received_qty) THEN
      RAISE EXCEPTION 'Receive qty exceeds remaining ordered qty';
    END IF;

    UPDATE public.inv_purchase_order_items SET received_qty = received_qty + v_qty WHERE id = v_po_item.id;

    INSERT INTO public.inv_levels (user_id, variant_id, location_id, physical_qty, reserved_qty)
    VALUES (p_user_id, v_var_id, v_po.location_id, v_qty, 0)
    ON CONFLICT (variant_id, location_id)
    DO UPDATE SET physical_qty = public.inv_levels.physical_qty + v_qty, updated_at = NOW();

    INSERT INTO public.inv_movements (user_id, variant_id, location_id, type, quantity_delta, reference_type, reference_id, reason)
    VALUES (p_user_id, v_var_id, v_po.location_id, 'PURCHASE_RECEIPT', v_qty, 'PO', p_po_id::TEXT, 'Received against ' || v_po.po_number);
  END LOOP;

  SELECT bool_and(received_qty >= ordered_qty) INTO v_all_done FROM public.inv_purchase_order_items WHERE po_id = p_po_id;
  UPDATE public.inv_purchase_orders SET status = CASE WHEN v_all_done THEN 'RECEIVED' ELSE 'PARTIALLY_RECEIVED' END WHERE id = p_po_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.inv_transfer_stock(
  p_user_id UUID,
  p_src_id  UUID,
  p_dst_id  UUID,
  p_var_id  UUID,
  p_qty     INTEGER,
  p_notes   TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tr_id  UUID;
  v_tr_num TEXT;
  v_phys   INTEGER;
  v_res    INTEGER;
  v_avail  INTEGER;
BEGIN
  IF p_src_id = p_dst_id THEN RAISE EXCEPTION 'Source and destination must differ'; END IF;
  IF p_qty <= 0 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;

  INSERT INTO public.inv_levels (user_id, variant_id, location_id, physical_qty, reserved_qty)
  VALUES (p_user_id, p_var_id, p_src_id, 0, 0) ON CONFLICT (variant_id, location_id) DO NOTHING;

  SELECT physical_qty, reserved_qty INTO v_phys, v_res
  FROM public.inv_levels WHERE variant_id = p_var_id AND location_id = p_src_id FOR UPDATE;
  v_avail := v_phys - v_res;
  IF v_avail < p_qty THEN
    RAISE EXCEPTION 'Insufficient available stock at source: % available, % requested', v_avail, p_qty;
  END IF;

  v_tr_num := 'TRF-' || to_char(NOW(), 'YYYY') || '-' || LPAD((floor(random()*900000)+100000)::TEXT, 6, '0');
  INSERT INTO public.inv_transfers (user_id, transfer_number, source_location_id, destination_location_id, status, notes)
  VALUES (p_user_id, v_tr_num, p_src_id, p_dst_id, 'COMPLETED', p_notes) RETURNING id INTO v_tr_id;

  INSERT INTO public.inv_transfer_items (transfer_id, variant_id, quantity) VALUES (v_tr_id, p_var_id, p_qty);

  UPDATE public.inv_levels SET physical_qty = physical_qty - p_qty, updated_at = NOW()
  WHERE variant_id = p_var_id AND location_id = p_src_id;

  INSERT INTO public.inv_levels (user_id, variant_id, location_id, physical_qty, reserved_qty)
  VALUES (p_user_id, p_var_id, p_dst_id, p_qty, 0)
  ON CONFLICT (variant_id, location_id)
  DO UPDATE SET physical_qty = public.inv_levels.physical_qty + p_qty, updated_at = NOW();

  INSERT INTO public.inv_movements (user_id, variant_id, location_id, type, quantity_delta, reference_type, reference_id, reason)
  VALUES
    (p_user_id, p_var_id, p_src_id, 'TRANSFER_OUT', -p_qty, 'TRANSFER', v_tr_id::TEXT, 'Transfer ' || v_tr_num || ' out'),
    (p_user_id, p_var_id, p_dst_id, 'TRANSFER_IN', p_qty, 'TRANSFER', v_tr_id::TEXT, 'Transfer ' || v_tr_num || ' in');

  RETURN v_tr_num;
END;
$$;

CREATE OR REPLACE FUNCTION public.inv_adjust_stock(
  p_user_id UUID,
  p_var_id  UUID,
  p_loc_id  UUID,
  p_type    TEXT,
  p_delta   INTEGER,
  p_reason  TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_phys INTEGER;
  v_res  INTEGER;
  v_next INTEGER;
BEGIN
  IF p_delta = 0 THEN RAISE EXCEPTION 'Quantity delta cannot be zero'; END IF;
  IF length(trim(COALESCE(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Reason note is required'; END IF;

  INSERT INTO public.inv_levels (user_id, variant_id, location_id, physical_qty, reserved_qty)
  VALUES (p_user_id, p_var_id, p_loc_id, 0, 0) ON CONFLICT (variant_id, location_id) DO NOTHING;

  SELECT physical_qty, reserved_qty INTO v_phys, v_res
  FROM public.inv_levels WHERE variant_id = p_var_id AND location_id = p_loc_id FOR UPDATE;

  v_next := v_phys + p_delta;
  IF (v_next - v_res) < 0 THEN
    RAISE EXCEPTION 'Adjustment would make available stock negative (physical: %, reserved: %, delta: %)', v_phys, v_res, p_delta;
  END IF;

  UPDATE public.inv_levels SET physical_qty = v_next, updated_at = NOW()
  WHERE variant_id = p_var_id AND location_id = p_loc_id;

  INSERT INTO public.inv_movements (user_id, variant_id, location_id, type, quantity_delta, reference_type, reference_id, reason)
  VALUES (p_user_id, p_var_id, p_loc_id, p_type, p_delta, 'ADJUSTMENT', 'ADJ-' || extract(epoch from now())::bigint::text, p_reason);
END;
$$;

NOTIFY pgrst, 'reload schema';
