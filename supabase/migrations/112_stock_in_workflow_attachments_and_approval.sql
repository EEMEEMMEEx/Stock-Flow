-- ==============================================================================
-- Migration 112: Stock-In Draft/Approval Workflow, R2 Attachments & Search RPC
-- ==============================================================================
-- Why:
--   1. Support storing Cloudflare R2 reference documents/photos (attachment_urls)
--      on stock_in_orders.
--   2. Add Draft & Pending-Approval workflow states (draft, pending_approval,
--      completed, rejected) so unapproved stock-in orders do NOT post to
--      stock_transactions / stock_balance until explicitly approved.
--   3. Provide atomic SECURITY DEFINER workflow RPCs:
--      - process_stock_in(..., p_status, p_attachment_urls)
--      - submit_stock_in_for_approval(p_order_id)
--      - approve_stock_in_order(p_order_id)
--      - reject_stock_in_order(p_order_id, p_reason)
--   4. Extend search_stock_in_orders with status filtering and workflow metadata.
--
-- Reversibility:
--   DROP FUNCTION IF EXISTS public.submit_stock_in_for_approval(UUID);
--   DROP FUNCTION IF EXISTS public.approve_stock_in_order(UUID);
--   DROP FUNCTION IF EXISTS public.reject_stock_in_order(UUID, TEXT);
--   Re-run Migration 111 + Migration 93 to restore previous RPC signatures.
-- ==============================================================================

BEGIN;

-- 1. Extend stock_in_orders schema (100% backward-compatible defaults)
ALTER TABLE public.stock_in_orders
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'completed',
  ADD COLUMN IF NOT EXISTS attachment_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'stock_in_orders_status_check'
      AND conrelid = 'public.stock_in_orders'::regclass
  ) THEN
    ALTER TABLE public.stock_in_orders
      ADD CONSTRAINT stock_in_orders_status_check
      CHECK (status IN ('draft', 'pending_approval', 'completed', 'rejected'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_stock_in_orders_status_created
  ON public.stock_in_orders (status, created_at DESC);

-- 2. Upgrade process_stock_in (drop 6-arg overload to keep PostgREST unambiguous)
DROP FUNCTION IF EXISTS public.process_stock_in(UUID, TEXT, TEXT, TEXT, JSONB, TEXT);
DROP FUNCTION IF EXISTS public.process_stock_in(UUID, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, JSONB);

CREATE OR REPLACE FUNCTION public.process_stock_in(
  p_project_id UUID,
  p_supplier TEXT DEFAULT NULL,
  p_po_number TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_items JSONB DEFAULT '[]'::jsonb,
  p_idempotency_key TEXT DEFAULT NULL,
  p_status TEXT DEFAULT 'completed',
  p_attachment_urls JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user_id UUID;
  v_project RECORD;
  v_supplier TEXT;
  v_po_number TEXT;
  v_notes TEXT;
  v_idempotency_key TEXT;
  v_status TEXT;
  v_attachments JSONB;
  v_existing_order RECORD;
  v_duplicate_po_order_id UUID;
  v_order_id UUID;
  v_item JSONB;
  v_item_id UUID;
  v_existing_item RECORD;
  v_was_created BOOLEAN;
  v_qty NUMERIC;
  v_unit_price NUMERIC;
  v_sku TEXT;
  v_raw_name TEXT;
  v_resolved_name TEXT;
  v_unit TEXT;
  v_model TEXT;
  v_part_number TEXT;
  v_delivery_to TEXT;
  v_serial_number TEXT;
  v_item_notes TEXT;
  v_parent_id UUID;
  v_parent_sku TEXT;
  v_item_type TEXT;
  v_seq_no INTEGER;
  v_next_model TEXT;
  v_next_description TEXT;
  v_next_name TEXT;
  v_processed_count INTEGER := 0;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.';
  END IF;

  IF NOT (public.has_permission(v_user_id, 'stock_in.create') OR public.is_super_admin(v_user_id)) THEN
    RAISE EXCEPTION 'Unauthorized: Requires stock_in.create permission.';
  END IF;

  IF p_project_id IS NULL THEN
    RAISE EXCEPTION 'Invalid project: Project ID cannot be empty.';
  END IF;

  SELECT * INTO v_project
  FROM public.projects
  WHERE id = p_project_id
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project not found: %', p_project_id;
  END IF;

  IF v_project.status <> 'active' THEN
    RAISE EXCEPTION 'Invalid project: Project "%" is currently % (only active projects can receive stock).', v_project.name, v_project.status;
  END IF;

  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'Invalid items: At least one item is required for stock in.';
  END IF;

  v_status := LOWER(COALESCE(NULLIF(BTRIM(p_status), ''), 'completed'));
  IF v_status NOT IN ('draft', 'pending_approval', 'completed') THEN
    RAISE EXCEPTION 'Invalid status: "%" (allowed: draft, pending_approval, completed).', v_status
      USING ERRCODE = '23514';
  END IF;

  IF p_attachment_urls IS NULL OR jsonb_typeof(p_attachment_urls) <> 'array' THEN
    v_attachments := '[]'::jsonb;
  ELSE
    v_attachments := p_attachment_urls;
  END IF;

  v_supplier := NULLIF(BTRIM(p_supplier), '');
  v_po_number := NULLIF(BTRIM(p_po_number), '');
  v_notes := NULLIF(BTRIM(p_notes), '');
  v_idempotency_key := NULLIF(BTRIM(p_idempotency_key), '');

  -- 1. Idempotency guard
  IF v_idempotency_key IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('stock_in_idem:' || v_idempotency_key));

    SELECT id, project_id, status
    INTO v_existing_order
    FROM public.stock_in_orders
    WHERE idempotency_key = v_idempotency_key
    LIMIT 1;

    IF FOUND THEN
      IF v_existing_order.project_id IS DISTINCT FROM p_project_id THEN
        RAISE EXCEPTION 'Idempotency key conflict: "%" is already bound to another warehouse.', v_idempotency_key
          USING ERRCODE = '23505';
      END IF;

      RETURN jsonb_build_object(
        'success', true,
        'duplicate', true,
        'order_id', v_existing_order.id,
        'status', COALESCE(v_existing_order.status, 'completed'),
        'message', 'Duplicate stock-in submission ignored (idempotent replay).'
      );
    END IF;
  END IF;

  -- 2. Duplicate PO number guard (ignores rejected orders so rejected POs can be resubmitted)
  IF v_po_number IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('stock_in_po:' || p_project_id::text || ':' || LOWER(v_po_number)));

    SELECT id
    INTO v_duplicate_po_order_id
    FROM public.stock_in_orders
    WHERE project_id = p_project_id
      AND po_number IS NOT NULL
      AND LOWER(BTRIM(po_number)) = LOWER(v_po_number)
      AND COALESCE(status, 'completed') <> 'rejected'
    LIMIT 1;

    IF FOUND THEN
      RAISE EXCEPTION 'Duplicate PO number: "%" already exists in this warehouse (order %).', v_po_number, v_duplicate_po_order_id
        USING ERRCODE = '23505';
    END IF;
  END IF;

  -- 3. Insert order header
  INSERT INTO public.stock_in_orders (
    project_id,
    supplier,
    po_number,
    notes,
    received_date,
    created_by,
    idempotency_key,
    status,
    attachment_urls,
    approved_by,
    approved_at
  ) VALUES (
    p_project_id,
    v_supplier,
    v_po_number,
    v_notes,
    CURRENT_DATE,
    v_user_id,
    v_idempotency_key,
    v_status,
    v_attachments,
    CASE WHEN v_status = 'completed' THEN v_user_id ELSE NULL END,
    CASE WHEN v_status = 'completed' THEN NOW() ELSE NULL END
  ) RETURNING id INTO v_order_id;

  -- 4. Process items atomically
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_item_id := NULLIF(BTRIM(v_item->>'item_id'), '')::UUID;
    v_qty := NULLIF(BTRIM(v_item->>'quantity'), '')::NUMERIC;
    v_unit_price := COALESCE(NULLIF(BTRIM(v_item->>'unit_price'), '')::NUMERIC, 0);
    v_sku := NULLIF(BTRIM(v_item->>'sku'), '');
    v_raw_name := NULLIF(BTRIM(v_item->>'name'), '');
    v_unit := NULLIF(BTRIM(v_item->>'unit'), '');
    v_delivery_to := NULLIF(BTRIM(v_item->>'delivery_to'), '');
    v_serial_number := NULLIF(BTRIM(v_item->>'serial_number'), '');
    v_part_number := NULLIF(BTRIM(v_item->>'part_number'), '');
    v_model := NULLIF(BTRIM(v_item->>'model'), '');
    v_item_type := UPPER(COALESCE(NULLIF(BTRIM(v_item->>'item_type'), ''), 'PARENT'));
    IF v_item_type NOT IN ('PARENT', 'CHILD') THEN
      v_item_type := 'PARENT';
    END IF;
    v_parent_sku := NULLIF(BTRIM(v_item->>'parent_sku'), '');
    v_seq_no := NULLIF(BTRIM(v_item->>'seq_no'), '')::INTEGER;
    v_item_notes := NULLIF(BTRIM(v_item->>'notes'), '');
    v_parent_id := NULLIF(BTRIM(v_item->>'parent_id'), '')::UUID;
    v_was_created := false;

    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Invalid quantity: % for item %', COALESCE(v_item->>'quantity', 'null'), COALESCE(v_raw_name, v_sku, v_item_id::text, 'unknown')
        USING ERRCODE = '23514';
    END IF;

    IF v_unit IS NULL OR v_unit ~ '^[\s\-–—_./?]+$' THEN
      v_unit := 'ชิ้น';
    END IF;

    IF v_raw_name IS NOT NULL AND v_raw_name !~ '^[\s\-–—_./?]+$' THEN
      v_resolved_name := v_raw_name;
    ELSIF v_sku IS NOT NULL AND v_sku !~ '^[\s\-–—_./?]+$' THEN
      v_resolved_name := v_sku;
    ELSE
      v_resolved_name := NULL;
    END IF;

    IF v_item_id IS NOT NULL THEN
      SELECT id, name, model, description
      INTO v_existing_item
      FROM public.items
      WHERE id = v_item_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Item not found: %', v_item_id;
      END IF;
    ELSE
      v_existing_item := NULL;

      IF v_sku IS NOT NULL THEN
        SELECT id, name, model, description
        INTO v_existing_item
        FROM public.items
        WHERE LOWER(BTRIM(sku)) = LOWER(v_sku)
        LIMIT 1
        FOR UPDATE;
      END IF;

      IF v_existing_item.id IS NULL AND v_resolved_name IS NOT NULL THEN
        SELECT id, name, model, description
        INTO v_existing_item
        FROM public.items
        WHERE LOWER(BTRIM(name)) = LOWER(v_resolved_name)
        LIMIT 1
        FOR UPDATE;
      END IF;

      IF v_existing_item.id IS NULL THEN
        IF v_resolved_name IS NULL THEN
          RAISE EXCEPTION 'Invalid item: Item name or SKU cannot be empty or a placeholder.'
            USING ERRCODE = '23514';
        END IF;

        BEGIN
          INSERT INTO public.items (
            name,
            sku,
            model,
            unit,
            item_type,
            parent_sku,
            description,
            notes
          ) VALUES (
            v_resolved_name,
            v_sku,
            v_model,
            v_unit,
            v_item_type,
            v_parent_sku,
            v_item_notes,
            v_item_notes
          )
          RETURNING id, name, model, description INTO v_existing_item;

          v_was_created := true;
        EXCEPTION
          WHEN unique_violation THEN
            SELECT id, name, model, description
            INTO v_existing_item
            FROM public.items
            WHERE v_sku IS NOT NULL AND LOWER(BTRIM(sku)) = LOWER(v_sku)
            LIMIT 1
            FOR UPDATE;

            IF v_existing_item.id IS NULL THEN
              RAISE;
            END IF;
        END;
      END IF;

      v_item_id := v_existing_item.id;
    END IF;

    IF NOT v_was_created THEN
      v_next_model := v_existing_item.model;
      v_next_description := v_existing_item.description;
      v_next_name := v_existing_item.name;

      IF v_model IS NOT NULL AND v_model <> '-'
         AND (v_existing_item.model IS NULL OR BTRIM(v_existing_item.model) = '' OR BTRIM(v_existing_item.model) = '-') THEN
        v_next_model := v_model;
      END IF;

      IF v_item_notes IS NOT NULL
         AND (v_existing_item.description IS NULL OR BTRIM(v_existing_item.description) = '') THEN
        v_next_description := v_item_notes;
      END IF;

      IF v_resolved_name IS NOT NULL
         AND UPPER(v_resolved_name) NOT IN ('PARENT', 'CHILD')
         AND UPPER(BTRIM(COALESCE(v_existing_item.name, ''))) IN ('PARENT', 'CHILD') THEN
        v_next_name := v_resolved_name;
      END IF;

      IF v_next_model IS DISTINCT FROM v_existing_item.model
         OR v_next_description IS DISTINCT FROM v_existing_item.description
         OR v_next_name IS DISTINCT FROM v_existing_item.name THEN
        UPDATE public.items
        SET
          model = v_next_model,
          description = v_next_description,
          name = v_next_name,
          updated_at = NOW()
        WHERE id = v_item_id;
      END IF;
    END IF;

    IF v_parent_id IS NULL AND v_parent_sku IS NOT NULL THEN
      SELECT id INTO v_parent_id
      FROM public.items
      WHERE LOWER(BTRIM(sku)) = LOWER(v_parent_sku)
      LIMIT 1;
    END IF;

    INSERT INTO public.stock_in_items (
      order_id,
      item_id,
      quantity,
      unit_price,
      delivery_to,
      serial_number,
      part_number,
      model,
      item_type,
      parent_id,
      parent_sku,
      seq_no,
      notes
    ) VALUES (
      v_order_id,
      v_item_id,
      v_qty,
      v_unit_price,
      v_delivery_to,
      v_serial_number,
      v_part_number,
      v_model,
      v_item_type,
      v_parent_id,
      v_parent_sku,
      v_seq_no,
      v_item_notes
    );

    -- Only post to stock ledger immediately when status = 'completed'
    IF v_status = 'completed' THEN
      INSERT INTO public.stock_transactions (
        project_id,
        item_id,
        quantity,
        transaction_type,
        reference_type,
        reference_id,
        notes,
        created_by
      ) VALUES (
        p_project_id,
        v_item_id,
        v_qty,
        'stock_in',
        'stock_in_order',
        v_order_id,
        v_item_notes,
        v_user_id
      );
    END IF;

    v_processed_count := v_processed_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'duplicate', false,
    'order_id', v_order_id,
    'status', v_status,
    'items_count', v_processed_count,
    'message', CASE
      WHEN v_status = 'completed' THEN 'Stock in recorded and posted to inventory.'
      WHEN v_status = 'pending_approval' THEN 'Stock in submitted for approval.'
      ELSE 'Stock in saved as draft.'
    END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.process_stock_in(UUID, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_stock_in(UUID, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, JSONB) TO authenticated, service_role;

-- 3. Submit Draft Stock-In for Approval
CREATE OR REPLACE FUNCTION public.submit_stock_in_for_approval(p_order_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_order RECORD;
  v_item_count INTEGER := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.';
  END IF;

  IF NOT (
    public.has_permission(v_user_id, 'stock_in.create')
    OR public.has_permission(v_user_id, 'stock_in.update')
    OR public.is_super_admin(v_user_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Requires stock_in.create or stock_in.update permission.';
  END IF;

  SELECT * INTO v_order
  FROM public.stock_in_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stock-in order not found: %', p_order_id;
  END IF;

  IF v_order.status = 'pending_approval' THEN
    RETURN jsonb_build_object(
      'success', true,
      'order_id', p_order_id,
      'status', 'pending_approval',
      'message', 'Order is already pending approval.'
    );
  END IF;

  IF v_order.status <> 'draft' THEN
    RAISE EXCEPTION 'Invalid state transition: Only draft orders can be submitted for approval (current: %).', v_order.status
      USING ERRCODE = '23514';
  END IF;

  SELECT COUNT(*) INTO v_item_count
  FROM public.stock_in_items
  WHERE order_id = p_order_id;

  IF v_item_count <= 0 THEN
    RAISE EXCEPTION 'Invalid items: Draft order has no line items.'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.stock_in_orders
  SET status = 'pending_approval'
  WHERE id = p_order_id;

  RETURN jsonb_build_object(
    'success', true,
    'order_id', p_order_id,
    'status', 'pending_approval',
    'message', 'Stock-in order submitted for approval.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_stock_in_for_approval(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_stock_in_for_approval(UUID) TO authenticated, service_role;

-- 4. Approve Stock-In Order (Atomically post stock_transactions)
CREATE OR REPLACE FUNCTION public.approve_stock_in_order(p_order_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_order RECORD;
  v_project RECORD;
  v_already_posted BOOLEAN := false;
  v_posted_count INTEGER := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.';
  END IF;

  IF NOT (
    public.has_permission(v_user_id, 'stock_in.update')
    OR public.has_permission(v_user_id, 'withdrawals.approve')
    OR public.is_super_admin(v_user_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Requires stock_in.update or withdrawals.approve permission.';
  END IF;

  SELECT * INTO v_order
  FROM public.stock_in_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stock-in order not found: %', p_order_id;
  END IF;

  IF v_order.status = 'completed' THEN
    RETURN jsonb_build_object(
      'success', true,
      'already_completed', true,
      'order_id', p_order_id,
      'status', 'completed',
      'message', 'Stock-in order is already approved and posted.'
    );
  END IF;

  IF v_order.status NOT IN ('draft', 'pending_approval') THEN
    RAISE EXCEPTION 'Invalid state transition: Cannot approve order in "%" status.', v_order.status
      USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_project
  FROM public.projects
  WHERE id = v_order.project_id
  FOR SHARE;

  IF NOT FOUND OR v_project.status <> 'active' THEN
    RAISE EXCEPTION 'Invalid project: Destination warehouse is missing or inactive.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.stock_transactions
    WHERE reference_type = 'stock_in_order'
      AND reference_id = p_order_id
  ) INTO v_already_posted;

  IF v_already_posted THEN
    RAISE EXCEPTION 'Ledger integrity guard: Transactions already posted for stock-in order %.', p_order_id
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.stock_transactions (
    project_id,
    item_id,
    quantity,
    transaction_type,
    reference_type,
    reference_id,
    notes,
    created_by
  )
  SELECT
    v_order.project_id,
    sii.item_id,
    sii.quantity,
    'stock_in',
    'stock_in_order',
    p_order_id,
    sii.notes,
    v_user_id
  FROM public.stock_in_items sii
  WHERE sii.order_id = p_order_id
  ORDER BY sii.id;

  GET DIAGNOSTICS v_posted_count = ROW_COUNT;

  IF v_posted_count <= 0 THEN
    RAISE EXCEPTION 'Invalid items: Stock-in order has no line items to post.'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.stock_in_orders
  SET
    status = 'completed',
    approved_by = v_user_id,
    approved_at = NOW(),
    rejection_reason = NULL
  WHERE id = p_order_id;

  RETURN jsonb_build_object(
    'success', true,
    'already_completed', false,
    'order_id', p_order_id,
    'status', 'completed',
    'posted_items_count', v_posted_count,
    'message', 'Stock-in order approved and posted to inventory.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_stock_in_order(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_stock_in_order(UUID) TO authenticated, service_role;

-- 5. Reject / Cancel Draft or Pending Stock-In Order
CREATE OR REPLACE FUNCTION public.reject_stock_in_order(
  p_order_id UUID,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_order RECORD;
  v_can_reject BOOLEAN := false;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.';
  END IF;

  SELECT * INTO v_order
  FROM public.stock_in_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stock-in order not found: %', p_order_id;
  END IF;

  v_can_reject :=
    public.has_permission(v_user_id, 'stock_in.cancel')
    OR public.has_permission(v_user_id, 'stock_in.update')
    OR public.has_permission(v_user_id, 'withdrawals.approve')
    OR public.is_super_admin(v_user_id)
    OR (v_order.status = 'draft' AND v_order.created_by = v_user_id);

  IF NOT v_can_reject THEN
    RAISE EXCEPTION 'Unauthorized: Insufficient permission to reject or cancel this stock-in order.';
  END IF;

  IF v_order.status NOT IN ('draft', 'pending_approval') THEN
    RAISE EXCEPTION 'Invalid state transition: Only draft or pending orders can be rejected (current: %).', v_order.status
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.stock_in_orders
  SET
    status = 'rejected',
    rejection_reason = NULLIF(BTRIM(p_reason), ''),
    approved_by = v_user_id,
    approved_at = NOW()
  WHERE id = p_order_id;

  RETURN jsonb_build_object(
    'success', true,
    'order_id', p_order_id,
    'status', 'rejected',
    'message', 'Stock-in order rejected.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reject_stock_in_order(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reject_stock_in_order(UUID, TEXT) TO authenticated, service_role;

-- 6. Extend search_stock_in_orders with status filter + workflow & attachment metadata
DROP FUNCTION IF EXISTS public.search_stock_in_orders(TEXT, UUID, INT, INT);
DROP FUNCTION IF EXISTS public.search_stock_in_orders(TEXT, UUID, INT, INT, TEXT);

CREATE OR REPLACE FUNCTION public.search_stock_in_orders(
  p_search TEXT DEFAULT NULL,
  p_project_id UUID DEFAULT NULL,
  p_limit INT DEFAULT 50,
  p_offset INT DEFAULT 0,
  p_status TEXT DEFAULT NULL
)
RETURNS TABLE (
  id UUID,
  project_id UUID,
  project_name TEXT,
  project_code TEXT,
  project_location TEXT,
  project_description TEXT,
  supplier TEXT,
  po_number TEXT,
  notes TEXT,
  received_date DATE,
  created_by UUID,
  received_by_name TEXT,
  created_at TIMESTAMPTZ,
  status TEXT,
  attachment_urls JSONB,
  approved_by UUID,
  approved_by_name TEXT,
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT,
  matched_items_snippet TEXT,
  total_count BIGINT
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions, pg_temp
AS $$
DECLARE
  v_search TEXT := NULLIF(BTRIM(p_search), '');
  v_status_filter TEXT := LOWER(NULLIF(BTRIM(p_status), ''));
  v_tokens TEXT[];
  v_token_count INT := 0;
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.';
  END IF;

  IF v_search IS NOT NULL THEN
    SELECT ARRAY_AGG(tok)
    INTO v_tokens
    FROM (
      SELECT BTRIM(tok) AS tok
      FROM unnest(string_to_array(v_search, ' ')) AS tok
      WHERE length(BTRIM(tok)) > 0
    ) s;
    v_token_count := COALESCE(array_length(v_tokens, 1), 0);
  END IF;

  RETURN QUERY
  SELECT
    sio.id,
    sio.project_id,
    p.name::TEXT AS project_name,
    p.project_code::TEXT,
    p.location::TEXT AS project_location,
    p.description::TEXT AS project_description,
    sio.supplier::TEXT,
    sio.po_number::TEXT,
    sio.notes::TEXT,
    sio.received_date,
    sio.created_by,
    prof.full_name::TEXT AS received_by_name,
    sio.created_at,
    COALESCE(sio.status, 'completed')::TEXT AS status,
    COALESCE(sio.attachment_urls, '[]'::jsonb) AS attachment_urls,
    sio.approved_by,
    approver.full_name::TEXT AS approved_by_name,
    sio.approved_at,
    sio.rejection_reason::TEXT,
    CASE
      WHEN v_search IS NOT NULL THEN (
        SELECT string_agg(DISTINCT COALESCE(i.name, sii.model, i.sku, sii.part_number)::TEXT, ', ')
        FROM public.stock_in_items sii
        JOIN public.items i ON i.id = sii.item_id
        WHERE sii.order_id = sio.id
          AND (
            i.sku ILIKE ('%' || v_search || '%')
            OR i.name ILIKE ('%' || v_search || '%')
            OR i.model ILIKE ('%' || v_search || '%')
            OR i.description ILIKE ('%' || v_search || '%')
            OR sii.serial_number ILIKE ('%' || v_search || '%')
            OR sii.part_number ILIKE ('%' || v_search || '%')
            OR (
              v_token_count > 0 AND EXISTS (
                SELECT 1 FROM unnest(v_tokens) AS t(tok)
                WHERE i.sku ILIKE ('%' || t.tok || '%')
                   OR i.name ILIKE ('%' || t.tok || '%')
                   OR i.model ILIKE ('%' || t.tok || '%')
                   OR i.description ILIKE ('%' || t.tok || '%')
                   OR sii.serial_number ILIKE ('%' || t.tok || '%')
                   OR sii.part_number ILIKE ('%' || t.tok || '%')
              )
            )
          )
      )
      ELSE NULL
    END AS matched_items_snippet,
    COUNT(*) OVER() AS total_count
  FROM public.stock_in_orders sio
  LEFT JOIN public.projects p ON p.id = sio.project_id
  LEFT JOIN public.profiles prof ON prof.id = sio.created_by
  LEFT JOIN public.profiles approver ON approver.id = sio.approved_by
  WHERE
    (p_project_id IS NULL OR sio.project_id = p_project_id)
    AND (v_status_filter IS NULL OR v_status_filter = 'all' OR COALESCE(sio.status, 'completed') = v_status_filter)
    AND (
      v_search IS NULL
      OR prof.full_name ILIKE ('%' || v_search || '%')
      OR sio.po_number ILIKE ('%' || v_search || '%')
      OR sio.supplier ILIKE ('%' || v_search || '%')
      OR sio.notes ILIKE ('%' || v_search || '%')
      OR p.name ILIKE ('%' || v_search || '%')
      OR p.project_code ILIKE ('%' || v_search || '%')
      OR EXISTS (
        SELECT 1
        FROM public.stock_in_items sii
        JOIN public.items i ON i.id = sii.item_id
        WHERE sii.order_id = sio.id
          AND (
            i.sku ILIKE ('%' || v_search || '%')
            OR i.name ILIKE ('%' || v_search || '%')
            OR i.model ILIKE ('%' || v_search || '%')
            OR i.description ILIKE ('%' || v_search || '%')
            OR sii.serial_number ILIKE ('%' || v_search || '%')
            OR sii.part_number ILIKE ('%' || v_search || '%')
          )
      )
      OR (
        v_token_count > 1 AND NOT EXISTS (
          SELECT 1
          FROM unnest(v_tokens) AS t(tok)
          WHERE NOT (
            prof.full_name ILIKE ('%' || t.tok || '%')
            OR sio.po_number ILIKE ('%' || t.tok || '%')
            OR sio.supplier ILIKE ('%' || t.tok || '%')
            OR sio.notes ILIKE ('%' || t.tok || '%')
            OR p.name ILIKE ('%' || t.tok || '%')
            OR p.project_code ILIKE ('%' || t.tok || '%')
            OR EXISTS (
              SELECT 1 FROM public.stock_in_items sii2
              JOIN public.items i2 ON i2.id = sii2.item_id
              WHERE sii2.order_id = sio.id
                AND (
                  i2.sku ILIKE ('%' || t.tok || '%')
                  OR i2.name ILIKE ('%' || t.tok || '%')
                  OR i2.model ILIKE ('%' || t.tok || '%')
                  OR i2.description ILIKE ('%' || t.tok || '%')
                  OR sii2.serial_number ILIKE ('%' || t.tok || '%')
                  OR sii2.part_number ILIKE ('%' || t.tok || '%')
                )
            )
          )
        )
      )
    )
  ORDER BY sio.created_at DESC
  LIMIT p_limit
  OFFSET p_offset;
END;
$$;

REVOKE ALL ON FUNCTION public.search_stock_in_orders(TEXT, UUID, INT, INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_stock_in_orders(TEXT, UUID, INT, INT, TEXT) TO authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
