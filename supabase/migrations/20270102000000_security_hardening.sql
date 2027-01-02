-- Apply AFTER canonical 0001-0008. Review on a disposable database before production.
-- Deny direct client access to privileged RPCs and protect account-owned resources.
BEGIN;

CREATE OR REPLACE FUNCTION public.assert_active_account(p_user_id uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id OR
     NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = p_user_id AND p.is_allowed
                 AND p.onboarding_completed AND p.username IS NOT NULL) THEN
    RAISE EXCEPTION 'Account access denied' USING ERRCODE = '42501';
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.assert_active_account(uuid) FROM PUBLIC, anon, authenticated;

-- Only the verified server-side admin routes call these privileged functions.
DO $$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS signature FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN
      ('get_owner_platform_telemetry', 'get_owner_user_metrics', 'get_admin_user_stats', 'increment_ai_usage')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.signature);
  END LOOP;
END $$;

-- Profile settings are validated by server API; never allow direct client changes
-- to role, suspension, identity, plan, quota, credits or onboarding state.
REVOKE INSERT, UPDATE, DELETE ON public.profiles FROM PUBLIC, anon, authenticated;
GRANT UPDATE (last_active_at) ON public.profiles TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.admin_audit_logs, public.ai_usage_logs FROM PUBLIC, anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.inv_movements FROM PUBLIC, anon, authenticated;
REVOKE UPDATE, DELETE ON public.inv_levels, public.ledger_entry_audits FROM PUBLIC, anon, authenticated;
-- Existing UI creates these documents via RPC. Prevent direct status or line edits.
REVOKE INSERT, UPDATE, DELETE ON public.inv_sales_orders,public.inv_sales_order_items,public.inv_transfers,public.inv_transfer_items FROM PUBLIC,anon,authenticated;
REVOKE UPDATE,DELETE ON public.inv_purchase_orders,public.inv_purchase_order_items FROM PUBLIC,anon,authenticated;
REVOKE DELETE ON public.inv_products,public.inv_variants,public.inv_locations,public.ledger_parties FROM PUBLIC,anon,authenticated;
CREATE POLICY purchase_order_initial_state ON public.inv_purchase_orders AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (status IN ('DRAFT','ORDERED'));
CREATE POLICY purchase_order_line_initial_state ON public.inv_purchase_order_items AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (received_qty=0);
CREATE POLICY empty_stock_initialization ON public.inv_levels AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (physical_qty = 0 AND reserved_qty = 0);

-- Existing data remains account-scoped. Do not claim shared-shop memberships yet.
-- Restrictive policy also closes permissive legacy owner-wide reads by clients.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['invoices','created_invoices','chat_sessions','chat_messages',
    'ai_usage_logs','inv_locations','inv_categories','inv_suppliers','inv_products','inv_variants',
    'inv_levels','inv_movements','inv_purchase_orders','inv_sales_orders','inv_transfers',
    'ledger_parties','ledger_entries','ledger_entry_audits','capital_transactions','business_expenses','product_catalog','estimates']
  LOOP
    EXECUTE format('CREATE POLICY account_boundary ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (auth.uid() = user_id AND public.is_user_allowed(auth.uid())) WITH CHECK (auth.uid() = user_id AND public.is_user_allowed(auth.uid()))', t);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.is_owner(uid uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT uid = auth.uid() AND EXISTS (SELECT 1 FROM public.profiles WHERE id=uid AND role='owner' AND is_allowed AND onboarding_completed AND username IS NOT NULL);
$$;
CREATE OR REPLACE FUNCTION public.is_user_allowed(uid uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT uid = auth.uid() AND EXISTS (
    SELECT 1 FROM public.profiles p WHERE p.id = uid AND p.is_allowed
      AND p.onboarding_completed AND p.username IS NOT NULL
  );
$$;

-- Protect documents even if old permissive storage policies remain installed.
CREATE POLICY account_invoice_storage_boundary ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
  USING (bucket_id <> 'invoices' OR ((storage.foldername(name))[1] = auth.uid()::text AND public.is_user_allowed(auth.uid())))
  WITH CHECK (bucket_id <> 'invoices' OR ((storage.foldername(name))[1] = auth.uid()::text AND public.is_user_allowed(auth.uid())));

-- Existing semantic search must obey the requesting account's RLS.
ALTER FUNCTION public.match_invoices_semantic(uuid, vector, integer, date, date, text, double precision) SECURITY INVOKER;
REVOKE ALL ON FUNCTION public.match_invoices_semantic(uuid, vector, integer, date, date, text, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_invoices_semantic(uuid, vector, integer, date, date, text, double precision) TO authenticated;

-- Account-scoped composite foreign keys prevent cross-account references.
-- NOT VALID preserves existing records pending an explicit pre-deployment integrity audit;
-- PostgreSQL enforces the constraints on all new/changed references.
CREATE UNIQUE INDEX IF NOT EXISTS chat_sessions_account_key ON public.chat_sessions (id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS created_invoices_account_key ON public.created_invoices (id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS inv_categories_account_key ON public.inv_categories (id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS inv_locations_account_key ON public.inv_locations (id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS inv_products_account_key ON public.inv_products (id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS inv_suppliers_account_key ON public.inv_suppliers (id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS inv_variants_account_key ON public.inv_variants (id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS invoices_account_key ON public.invoices (id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_entries_account_key ON public.ledger_entries (id, user_id);
CREATE UNIQUE INDEX IF NOT EXISTS ledger_parties_account_key ON public.ledger_parties (id, user_id);
ALTER TABLE public.inv_categories ADD CONSTRAINT inv_categories_parent_id_account_fk FOREIGN KEY (parent_id, user_id) REFERENCES public.inv_categories(id,user_id) NOT VALID;
ALTER TABLE public.inv_products ADD CONSTRAINT inv_products_category_id_account_fk FOREIGN KEY (category_id, user_id) REFERENCES public.inv_categories(id,user_id) NOT VALID;
ALTER TABLE public.inv_variants ADD CONSTRAINT inv_variants_product_id_account_fk FOREIGN KEY (product_id, user_id) REFERENCES public.inv_products(id,user_id) NOT VALID;
ALTER TABLE public.inv_levels ADD CONSTRAINT inv_levels_variant_id_account_fk FOREIGN KEY (variant_id, user_id) REFERENCES public.inv_variants(id,user_id) NOT VALID;
ALTER TABLE public.inv_levels ADD CONSTRAINT inv_levels_location_id_account_fk FOREIGN KEY (location_id, user_id) REFERENCES public.inv_locations(id,user_id) NOT VALID;
ALTER TABLE public.inv_movements ADD CONSTRAINT inv_movements_variant_id_account_fk FOREIGN KEY (variant_id, user_id) REFERENCES public.inv_variants(id,user_id) NOT VALID;
ALTER TABLE public.inv_movements ADD CONSTRAINT inv_movements_location_id_account_fk FOREIGN KEY (location_id, user_id) REFERENCES public.inv_locations(id,user_id) NOT VALID;
ALTER TABLE public.inv_purchase_orders ADD CONSTRAINT inv_purchase_orders_supplier_id_account_fk FOREIGN KEY (supplier_id, user_id) REFERENCES public.inv_suppliers(id,user_id) NOT VALID;
ALTER TABLE public.inv_purchase_orders ADD CONSTRAINT inv_purchase_orders_location_id_account_fk FOREIGN KEY (location_id, user_id) REFERENCES public.inv_locations(id,user_id) NOT VALID;
ALTER TABLE public.inv_sales_orders ADD CONSTRAINT inv_sales_orders_location_id_account_fk FOREIGN KEY (location_id, user_id) REFERENCES public.inv_locations(id,user_id) NOT VALID;
ALTER TABLE public.inv_transfers ADD CONSTRAINT inv_transfers_source_location_id_account_fk FOREIGN KEY (source_location_id, user_id) REFERENCES public.inv_locations(id,user_id) NOT VALID;
ALTER TABLE public.inv_transfers ADD CONSTRAINT inv_transfers_destination_location_id_account_fk FOREIGN KEY (destination_location_id, user_id) REFERENCES public.inv_locations(id,user_id) NOT VALID;
ALTER TABLE public.chat_messages ADD CONSTRAINT chat_messages_session_id_account_fk FOREIGN KEY (session_id, user_id) REFERENCES public.chat_sessions(id,user_id) NOT VALID;
ALTER TABLE public.ledger_entries ADD CONSTRAINT ledger_entries_party_id_account_fk FOREIGN KEY (party_id, user_id) REFERENCES public.ledger_parties(id,user_id) NOT VALID;
ALTER TABLE public.ledger_entries ADD CONSTRAINT ledger_entries_linked_created_invoice_id_account_fk FOREIGN KEY (linked_created_invoice_id, user_id) REFERENCES public.created_invoices(id,user_id) NOT VALID;
ALTER TABLE public.ledger_entries ADD CONSTRAINT ledger_entries_linked_uploaded_invoice_id_account_fk FOREIGN KEY (linked_uploaded_invoice_id, user_id) REFERENCES public.invoices(id,user_id) NOT VALID;
ALTER TABLE public.ledger_entry_audits ADD CONSTRAINT ledger_entry_audits_entry_id_account_fk FOREIGN KEY (entry_id, user_id) REFERENCES public.ledger_entries(id,user_id) NOT VALID;
ALTER TABLE public.business_expenses ADD CONSTRAINT business_expenses_linked_uploaded_invoice_id_account_fk FOREIGN KEY (linked_uploaded_invoice_id, user_id) REFERENCES public.invoices(id,user_id) NOT VALID;

ALTER TABLE public.inv_levels ADD CONSTRAINT inv_levels_reservations_valid CHECK (reserved_qty <= physical_qty) NOT VALID;

-- Order line tables have no account column; verify both ends of each association.
CREATE OR REPLACE FUNCTION public.check_inventory_item_account()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE owner_id uuid;
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'inv_purchase_order_items' THEN SELECT user_id INTO owner_id FROM public.inv_purchase_orders WHERE id = NEW.po_id;
    WHEN 'inv_sales_order_items' THEN SELECT user_id INTO owner_id FROM public.inv_sales_orders WHERE id = NEW.so_id;
    WHEN 'inv_transfer_items' THEN SELECT user_id INTO owner_id FROM public.inv_transfers WHERE id = NEW.transfer_id;
    ELSE RAISE EXCEPTION 'Unexpected inventory table';
  END CASE;
  IF owner_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.inv_variants WHERE id = NEW.variant_id AND user_id = owner_id) THEN
    RAISE EXCEPTION 'Inventory item belongs to a different account' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_po_account BEFORE INSERT OR UPDATE ON public.inv_purchase_order_items FOR EACH ROW EXECUTE FUNCTION public.check_inventory_item_account();
CREATE TRIGGER inventory_so_account BEFORE INSERT OR UPDATE ON public.inv_sales_order_items FOR EACH ROW EXECUTE FUNCTION public.check_inventory_item_account();
CREATE TRIGGER inventory_transfer_account BEFORE INSERT OR UPDATE ON public.inv_transfer_items FOR EACH ROW EXECUTE FUNCTION public.check_inventory_item_account();

-- Existing inventory functions: same API signatures, guarded and tenant-checked.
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
SET search_path = ''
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
  PERFORM public.assert_active_account(p_user_id);
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Expected 1-100 order items' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.inv_locations WHERE id = p_location_id AND user_id = p_user_id AND is_active) THEN
    RAISE EXCEPTION 'Location unavailable' USING ERRCODE = '42501';
  END IF;
  v_order_num := 'SO-' || to_char(NOW(), 'YYYY') || '-' || LPAD((floor(random()*900000)+100000)::TEXT, 6, '0');

  INSERT INTO public.inv_sales_orders (user_id, order_number, location_id, customer_name, status, notes)
  VALUES (p_user_id, v_order_num, p_location_id, p_customer_name, 'PENDING', p_notes)
  RETURNING id INTO v_so_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) ORDER BY (value->>'variant_id')
  LOOP
    v_var_id := (v_item->>'variant_id')::UUID;
    v_qty    := (v_item->>'quantity')::INTEGER;
    IF v_qty IS NULL OR v_qty NOT BETWEEN 1 AND 1000000 THEN RAISE EXCEPTION 'Invalid quantity' USING ERRCODE = '22023'; END IF;

    SELECT sku, selling_price, tax_rate INTO v_sku, v_price, v_tax_rate
    FROM public.inv_variants WHERE id = v_var_id AND user_id = p_user_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Variant not found'; END IF;

    INSERT INTO public.inv_levels (user_id, variant_id, location_id, physical_qty, reserved_qty)
    VALUES (p_user_id, v_var_id, p_location_id, 0, 0)
    ON CONFLICT (variant_id, location_id) DO NOTHING;

    SELECT physical_qty, reserved_qty INTO v_phys, v_res
    FROM public.inv_levels WHERE user_id = p_user_id AND variant_id = v_var_id AND location_id = p_location_id
    FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Stock unavailable' USING ERRCODE = '42501'; END IF;

    v_avail := v_phys - v_res;
    IF v_avail < v_qty THEN
      RAISE EXCEPTION 'Insufficient available stock for %: available %, requested %', v_sku, v_avail, v_qty;
    END IF;

    UPDATE public.inv_levels SET reserved_qty = reserved_qty + v_qty, updated_at = NOW()
    WHERE user_id = p_user_id AND variant_id = v_var_id AND location_id = p_location_id;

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
SET search_path = ''
AS $$
DECLARE
  v_so   RECORD;
  v_item RECORD;
  v_phys INTEGER;
  v_res  INTEGER;
BEGIN
  PERFORM public.assert_active_account(p_user_id);
  SELECT * INTO v_so FROM public.inv_sales_orders WHERE id = p_so_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sales order not found'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.inv_locations WHERE id = v_so.location_id AND user_id = p_user_id) THEN RAISE EXCEPTION 'Location unavailable' USING ERRCODE = '42501'; END IF;
  IF v_so.status = 'CONFIRMED' THEN RETURN; END IF;
  IF v_so.status <> 'PENDING' THEN RAISE EXCEPTION 'Only PENDING orders can be confirmed'; END IF;

  FOR v_item IN SELECT * FROM public.inv_sales_order_items WHERE so_id = p_so_id ORDER BY variant_id
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.inv_variants WHERE id = v_item.variant_id AND user_id = p_user_id) THEN RAISE EXCEPTION 'Order item unavailable' USING ERRCODE = '42501'; END IF;
    SELECT physical_qty, reserved_qty INTO v_phys, v_res
    FROM public.inv_levels WHERE user_id = p_user_id AND variant_id = v_item.variant_id AND location_id = v_so.location_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Stock unavailable' USING ERRCODE = '42501'; END IF;

    IF v_phys < v_item.quantity OR v_res < v_item.quantity THEN
      RAISE EXCEPTION 'Insufficient reserved/physical stock to confirm order';
    END IF;

    UPDATE public.inv_levels
    SET physical_qty = physical_qty - v_item.quantity,
        reserved_qty = reserved_qty - v_item.quantity,
        updated_at = NOW()
    WHERE user_id = p_user_id AND variant_id = v_item.variant_id AND location_id = v_so.location_id;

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
SET search_path = ''
AS $$
DECLARE
  v_so   RECORD;
  v_item RECORD;
BEGIN
  PERFORM public.assert_active_account(p_user_id);
  SELECT * INTO v_so FROM public.inv_sales_orders WHERE id = p_so_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sales order not found'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.inv_locations WHERE id = v_so.location_id AND user_id = p_user_id) THEN RAISE EXCEPTION 'Location unavailable' USING ERRCODE = '42501'; END IF;
  IF v_so.status = 'CANCELLED' THEN RETURN; END IF;
  IF v_so.status <> 'PENDING' THEN RAISE EXCEPTION 'Only PENDING orders can be cancelled'; END IF;

  FOR v_item IN SELECT * FROM public.inv_sales_order_items WHERE so_id = p_so_id ORDER BY variant_id
  LOOP
    UPDATE public.inv_levels
    SET reserved_qty = reserved_qty - v_item.quantity, updated_at = NOW()
    WHERE user_id = p_user_id AND variant_id = v_item.variant_id AND location_id = v_so.location_id
      AND reserved_qty >= v_item.quantity;
    IF NOT FOUND THEN RAISE EXCEPTION 'Reservation unavailable'; END IF;
  END LOOP;

  UPDATE public.inv_sales_orders SET status = 'CANCELLED' WHERE id = p_so_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.inv_receive_po(p_user_id UUID, p_po_id UUID, p_items JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_po      RECORD;
  v_item    JSONB;
  v_var_id  UUID;
  v_qty     INTEGER;
  v_po_item RECORD;
  v_all_done BOOLEAN;
BEGIN
  PERFORM public.assert_active_account(p_user_id);
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Expected 1-100 receipt items' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_po FROM public.inv_purchase_orders WHERE id = p_po_id AND user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Purchase order not found'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.inv_locations WHERE id = v_po.location_id AND user_id = p_user_id) THEN RAISE EXCEPTION 'Location unavailable' USING ERRCODE = '42501'; END IF;
  IF v_po.status IN ('RECEIVED', 'CANCELLED') THEN RAISE EXCEPTION 'PO already closed'; END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_var_id := (v_item->>'variant_id')::UUID;
    v_qty    := (v_item->>'receive_qty')::INTEGER;
    IF v_qty IS NULL OR v_qty NOT BETWEEN 1 AND 1000000 THEN RAISE EXCEPTION 'Invalid receipt quantity'; END IF;

    IF NOT EXISTS (SELECT 1 FROM public.inv_variants WHERE id = v_var_id AND user_id = p_user_id) THEN RAISE EXCEPTION 'Variant unavailable' USING ERRCODE = '42501'; END IF;
    SELECT * INTO v_po_item FROM public.inv_purchase_order_items WHERE po_id = p_po_id AND variant_id = v_var_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Item not on PO'; END IF;
    IF v_qty > (v_po_item.ordered_qty - v_po_item.received_qty) THEN
      RAISE EXCEPTION 'Receive qty exceeds remaining ordered qty';
    END IF;

    UPDATE public.inv_purchase_order_items SET received_qty = received_qty + v_qty WHERE id = v_po_item.id;

    INSERT INTO public.inv_levels (user_id, variant_id, location_id, physical_qty, reserved_qty)
    VALUES (p_user_id, v_var_id, v_po.location_id, v_qty, 0)
    ON CONFLICT (variant_id, location_id)
    DO UPDATE SET physical_qty = public.inv_levels.physical_qty + v_qty, updated_at = NOW() WHERE public.inv_levels.user_id = p_user_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Stock unavailable' USING ERRCODE = '42501'; END IF;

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
SET search_path = ''
AS $$
DECLARE
  v_tr_id  UUID;
  v_tr_num TEXT;
  v_phys   INTEGER;
  v_res    INTEGER;
  v_avail  INTEGER;
BEGIN
  PERFORM public.assert_active_account(p_user_id);
  IF NOT EXISTS (SELECT 1 FROM public.inv_variants WHERE id = p_var_id AND user_id = p_user_id)
     OR (SELECT count(*) FROM public.inv_locations WHERE id IN (p_src_id, p_dst_id) AND user_id = p_user_id AND is_active) <> 2 THEN
     RAISE EXCEPTION 'Transfer resources unavailable' USING ERRCODE = '42501';
  END IF;
  IF p_src_id = p_dst_id THEN RAISE EXCEPTION 'Source and destination must differ'; END IF;
  IF p_qty IS NULL OR p_qty NOT BETWEEN 1 AND 1000000 THEN RAISE EXCEPTION 'Quantity must be positive'; END IF;

  INSERT INTO public.inv_levels (user_id, variant_id, location_id, physical_qty, reserved_qty)
  VALUES (p_user_id, p_var_id, p_src_id, 0, 0) ON CONFLICT (variant_id, location_id) DO NOTHING;

  SELECT physical_qty, reserved_qty INTO v_phys, v_res
  FROM public.inv_levels WHERE user_id = p_user_id AND variant_id = p_var_id AND location_id = p_src_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stock unavailable' USING ERRCODE = '42501'; END IF;
  v_avail := v_phys - v_res;
  IF v_avail < p_qty THEN
    RAISE EXCEPTION 'Insufficient available stock at source: % available, % requested', v_avail, p_qty;
  END IF;

  v_tr_num := 'TRF-' || to_char(NOW(), 'YYYY') || '-' || LPAD((floor(random()*900000)+100000)::TEXT, 6, '0');
  INSERT INTO public.inv_transfers (user_id, transfer_number, source_location_id, destination_location_id, status, notes)
  VALUES (p_user_id, v_tr_num, p_src_id, p_dst_id, 'COMPLETED', p_notes) RETURNING id INTO v_tr_id;

  INSERT INTO public.inv_transfer_items (transfer_id, variant_id, quantity) VALUES (v_tr_id, p_var_id, p_qty);

  UPDATE public.inv_levels SET physical_qty = physical_qty - p_qty, updated_at = NOW()
  WHERE user_id = p_user_id AND variant_id = p_var_id AND location_id = p_src_id;

  INSERT INTO public.inv_levels (user_id, variant_id, location_id, physical_qty, reserved_qty)
  VALUES (p_user_id, p_var_id, p_dst_id, p_qty, 0)
  ON CONFLICT (variant_id, location_id)
  DO UPDATE SET physical_qty = public.inv_levels.physical_qty + p_qty, updated_at = NOW() WHERE public.inv_levels.user_id = p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stock unavailable' USING ERRCODE = '42501'; END IF;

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
SET search_path = ''
AS $$
DECLARE
  v_phys INTEGER;
  v_res  INTEGER;
  v_next INTEGER;
BEGIN
  PERFORM public.assert_active_account(p_user_id);
  IF NOT EXISTS (SELECT 1 FROM public.inv_variants WHERE id = p_var_id AND user_id = p_user_id)
     OR NOT EXISTS (SELECT 1 FROM public.inv_locations WHERE id = p_loc_id AND user_id = p_user_id AND is_active) THEN
     RAISE EXCEPTION 'Adjustment resources unavailable' USING ERRCODE = '42501';
  END IF;
  IF p_type IS NULL OR p_type NOT IN ('DAMAGE', 'RETURN', 'ADJUSTMENT') OR p_delta IS NULL
     OR abs(p_delta::bigint) > 1000000 OR (p_type = 'DAMAGE' AND p_delta >= 0) THEN
    RAISE EXCEPTION 'Invalid adjustment' USING ERRCODE = '22023';
  END IF;
  IF p_delta = 0 THEN RAISE EXCEPTION 'Quantity delta cannot be zero'; END IF;
  IF length(trim(COALESCE(p_reason, ''))) < 3 THEN RAISE EXCEPTION 'Reason note is required'; END IF;

  INSERT INTO public.inv_levels (user_id, variant_id, location_id, physical_qty, reserved_qty)
  VALUES (p_user_id, p_var_id, p_loc_id, 0, 0) ON CONFLICT (variant_id, location_id) DO NOTHING;

  SELECT physical_qty, reserved_qty INTO v_phys, v_res
  FROM public.inv_levels WHERE user_id = p_user_id AND variant_id = p_var_id AND location_id = p_loc_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Stock unavailable' USING ERRCODE = '42501'; END IF;

  v_next := v_phys + p_delta;
  IF (v_next - v_res) < 0 THEN
    RAISE EXCEPTION 'Adjustment would make available stock negative (physical: %, reserved: %, delta: %)', v_phys, v_res, p_delta;
  END IF;

  UPDATE public.inv_levels SET physical_qty = v_next, updated_at = NOW()
  WHERE user_id = p_user_id AND variant_id = p_var_id AND location_id = p_loc_id;

  INSERT INTO public.inv_movements (user_id, variant_id, location_id, type, quantity_delta, reference_type, reference_id, reason)
  VALUES (p_user_id, p_var_id, p_loc_id, p_type, p_delta, 'ADJUSTMENT', 'ADJ-' || extract(epoch from now())::bigint::text, p_reason);
END;
$$;


DO $$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS signature FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN ('inv_create_sales_order','inv_confirm_sales_order','inv_cancel_sales_order','inv_receive_po','inv_transfer_stock','inv_adjust_stock')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f.signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.signature);
  END LOOP;
END $$;

-- Audit writes are generated by database, not clients. The legacy API receives
-- the reason separately; the note in the new row is preserved in the snapshot.
CREATE OR REPLACE FUNCTION public.audit_ledger_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF OLD.status = 'cancelled' THEN RAISE EXCEPTION 'Cancelled entries cannot be modified'; END IF;
  INSERT INTO public.ledger_entry_audits(user_id,entry_id,action,previous_state,new_state,reason)
  VALUES (NEW.user_id,NEW.id,CASE WHEN NEW.status='cancelled' THEN 'cancelled' ELSE 'edited' END,to_jsonb(OLD),to_jsonb(NEW),nullif(current_setting('negociu.audit_reason',true),''));
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.audit_ledger_change() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER audit_ledger_entry_update AFTER UPDATE ON public.ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.audit_ledger_change();
REVOKE INSERT, UPDATE, DELETE ON public.ledger_entry_audits FROM PUBLIC, anon, authenticated;
REVOKE DELETE ON public.ledger_entries FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.update_ledger_entry(p_entry_id uuid, p_updates jsonb, p_reason text DEFAULT NULL)
RETURNS public.ledger_entries LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE current_row public.ledger_entries; result public.ledger_entries;
BEGIN
  PERFORM public.assert_active_account(auth.uid());
  SELECT * INTO current_row FROM public.ledger_entries WHERE id=p_entry_id AND user_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Entry unavailable' USING ERRCODE = '42501'; END IF;
  IF current_row.status='cancelled' THEN RAISE EXCEPTION 'Cancelled entries cannot be edited'; END IF;
  IF jsonb_typeof(p_updates) IS DISTINCT FROM 'object' OR p_updates - ARRAY['direction','amount_paise','entry_date','payment_mode','note','status'] <> '{}'::jsonb THEN RAISE EXCEPTION 'Invalid update'; END IF;
  IF p_updates ? 'status' AND p_updates->>'status' <> 'cancelled' THEN RAISE EXCEPTION 'Invalid status'; END IF;
  PERFORM set_config('negociu.audit_reason',coalesce(left(p_reason,400),''),true);
  UPDATE public.ledger_entries SET
    direction=coalesce((p_updates->>'direction')::public.ledger_direction,direction),
    amount_paise=coalesce((p_updates->>'amount_paise')::bigint,amount_paise),
    entry_date=coalesce((p_updates->>'entry_date')::date,entry_date),
    payment_mode=coalesce((p_updates->>'payment_mode')::public.ledger_payment_mode,payment_mode),
    note=CASE WHEN p_updates?'note' THEN left(p_updates->>'note',1000) ELSE note END,
    status=coalesce((p_updates->>'status')::public.ledger_entry_status,status)
    WHERE id=p_entry_id AND user_id=auth.uid() RETURNING * INTO result;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.update_ledger_entry(uuid,jsonb,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.update_ledger_entry(uuid,jsonb,text) TO authenticated;
REVOKE UPDATE ON public.ledger_entries FROM PUBLIC,anon,authenticated;

-- Durable per-identifier throttling, consistent across app instances.
CREATE TABLE public.auth_attempt_windows (
  action text NOT NULL CHECK (action IN ('login','reset','verify')),
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  window_start timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 1 CHECK (attempts > 0),
  PRIMARY KEY (action,fingerprint)
);
ALTER TABLE public.auth_attempt_windows ENABLE ROW LEVEL SECURITY;
CREATE INDEX auth_attempt_windows_expiry_idx ON public.auth_attempt_windows(window_start);
REVOKE ALL ON public.auth_attempt_windows FROM PUBLIC,anon,authenticated;
CREATE OR REPLACE FUNCTION public.consume_auth_attempt(p_action text,p_key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE count_value integer; max_attempts integer; current_time_value timestamptz:=clock_timestamp();
BEGIN
  IF p_action NOT IN ('login','reset','verify') OR p_key IS NULL OR p_key !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid attempt';
  END IF;
  max_attempts:=CASE WHEN p_action IN ('login','verify') THEN 8 ELSE 3 END;
  INSERT INTO public.auth_attempt_windows(action,fingerprint,window_start,attempts)
  VALUES(p_action,p_key,current_time_value,1)
  ON CONFLICT(action,fingerprint) DO UPDATE SET
    attempts=CASE WHEN public.auth_attempt_windows.window_start<=current_time_value-interval '15 minutes' THEN 1 ELSE least(public.auth_attempt_windows.attempts+1,1000) END,
    window_start=CASE WHEN public.auth_attempt_windows.window_start<=current_time_value-interval '15 minutes' THEN current_time_value ELSE public.auth_attempt_windows.window_start END
  RETURNING attempts INTO count_value;
  RETURN count_value<=max_attempts;
END;
$$;
REVOKE ALL ON FUNCTION public.consume_auth_attempt(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.consume_auth_attempt(text,text) TO service_role;
COMMIT;
NOTIFY pgrst, 'reload schema';
