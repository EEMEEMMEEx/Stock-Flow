-- ==============================================================================
-- Migration 111: Harden process_stock_in (100% Atomic Server-Side Items,
--                Idempotency Key & Duplicate PO Guard)
-- ==============================================================================
-- Why:
--   1. Move all item lookup, auto-creation (with unique_violation race recovery),
--      and missing-metadata sync into process_stock_in so the frontend no longer
--      runs N+1 client-side inserts/updates or unsafe direct-insert fallbacks.
--   2. Add idempotency_key to public.stock_in_orders (partial UNIQUE index) and
--      p_idempotency_key to process_stock_in so double-submits, network retries,
--      and duplicate CSV uploads converge cleanly without doubling inventory.
--   3. Guard against duplicate non-empty po_number within the same warehouse
--      inside process_stock_in using pg_advisory_xact_lock (without adding a
--      table-wide UNIQUE constraint that would break internal repair/harvest
--      stock-ins from Migration 108).
--   4. Respect Migration 110 item name/unit placeholder guards.
--
-- Reversibility:
--   Re-run Migration 64 to restore 5-arg process_stock_in, then:
--   DROP INDEX IF EXISTS public.idx_stock_in_orders_idempotency_key_unique;
--   DROP INDEX IF EXISTS public.idx_stock_in_orders_project_po_lookup;
--   ALTER TABLE public.stock_in_orders DROP COLUMN IF EXISTS idempotency_key;
-- ==============================================================================

BEGIN;

-- 1. Idempotency column & lookup indexes on stock_in_orders
ALTER TABLE public.stock_in_orders
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_in_orders_idempotency_key_unique
  ON public.stock_in_orders (idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_stock_in_orders_project_po_lookup
  ON public.stock_in_orders (project_id, LOWER(BTRIM(po_number)))
  WHERE po_number IS NOT NULL AND BTRIM(po_number) <> '';

-- 2. Drop legacy overload to avoid PostgREST/PostgreSQL ambiguity
DROP FUNCTION IF EXISTS public.process_stock_in(UUID, TEXT, TEXT, TEXT, JSONB);
DROP FUNCTION IF EXISTS public.process_stock_in(UUID, TEXT, TEXT, TEXT, JSONB, TEXT);

CREATE OR REPLACE FUNCTION public.process_stock_in(
  p_project_id UUID,
  p_supplier TEXT DEFAULT NULL,
  p_po_number TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_items JSONB DEFAULT '[]'::jsonb,
  p_idempotency_key TEXT DEFAULT NULL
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

  v_supplier := NULLIF(BTRIM(p_supplier), '');
  v_po_number := NULLIF(BTRIM(p_po_number), '');
  v_notes := NULLIF(BTRIM(p_notes), '');
  v_idempotency_key := NULLIF(BTRIM(p_idempotency_key), '');

  -- 1. Idempotency guard (serialized per key across concurrent retries)
  IF v_idempotency_key IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('stock_in_idem:' || v_idempotency_key));

    SELECT id, project_id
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
        'message', 'Duplicate stock-in submission ignored (idempotent replay).'
      );
    END IF;
  END IF;

  -- 2. Duplicate PO number guard within the same warehouse
  IF v_po_number IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('stock_in_po:' || p_project_id::text || ':' || LOWER(v_po_number)));

    SELECT id
    INTO v_duplicate_po_order_id
    FROM public.stock_in_orders
    WHERE project_id = p_project_id
      AND po_number IS NOT NULL
      AND LOWER(BTRIM(po_number)) = LOWER(v_po_number)
    LIMIT 1;

    IF FOUND THEN
      RAISE EXCEPTION 'Duplicate PO number: "%" already exists in this warehouse (order %).', v_po_number, v_duplicate_po_order_id
        USING ERRCODE = '23505';
    END IF;
  END IF;

  -- 3. Insert order record
  INSERT INTO public.stock_in_orders (
    project_id,
    supplier,
    po_number,
    notes,
    received_date,
    created_by,
    idempotency_key
  ) VALUES (
    p_project_id,
    v_supplier,
    v_po_number,
    v_notes,
    CURRENT_DATE,
    v_user_id,
    v_idempotency_key
  ) RETURNING id INTO v_order_id;

  -- 4. Process all line items atomically in one transaction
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

    -- Resolve existing item or auto-create inside this transaction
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

    -- Sync missing metadata on matched existing items only when changed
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

    -- Resolve parent_id from parent_sku (works even when PARENT was created earlier in the same batch)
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

    v_processed_count := v_processed_count + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'duplicate', false,
    'order_id', v_order_id,
    'items_count', v_processed_count,
    'message', 'Stock in recorded successfully with atomic item resolution and idempotency.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.process_stock_in(UUID, TEXT, TEXT, TEXT, JSONB, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.process_stock_in(UUID, TEXT, TEXT, TEXT, JSONB, TEXT) TO authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
