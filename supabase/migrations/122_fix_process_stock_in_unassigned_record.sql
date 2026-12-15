-- ==============================================================================
-- Migration 122: Fix process_stock_in Unassigned RECORD Error (v_existing_item)
-- ==============================================================================
-- Root cause:
--   Migrations 111-117 declared `v_existing_item RECORD` and executed
--   `v_existing_item := NULL;` before the optional SKU lookup. In PL/pgSQL,
--   assigning NULL to an untyped RECORD clears its tuple descriptor and leaves
--   it "not assigned yet" (SQLSTATE 55000). When a new item was submitted
--   without an item_id and without a sku (e.g. name only), the `IF v_sku IS NOT
--   NULL` block was skipped and `IF v_existing_item.id IS NULL` threw:
--   ERROR: record "v_existing_item" is not assigned yet
--
-- Fix:
--   Replace `v_existing_item RECORD` in _resolve_stock_in_master_item with
--   scalar variables initialized to NULL (v_existing_id, v_existing_name, ...).
--   Scalar SELECT ... INTO targets are always safely assigned (NULL when no row
--   matches), and `IF NOT FOUND THEN RAISE` guards the explicit item_id lookup.
--   Modify / create behavior, locking, metadata sync, and RPC signatures/return
--   shapes remain identical to Migration 117.
--
-- Included functions (keeps DB at 116 or 117 consistent after apply):
--   1. public._resolve_stock_in_master_item(JSONB, TEXT) -> UUID
--   2. public.process_stock_in(UUID, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, JSONB) -> JSONB
--   3. public.update_stock_in_draft(UUID, UUID, TEXT, TEXT, TEXT, JSONB, TEXT, JSONB) -> JSONB
--
-- Reversibility:
--   Re-run supabase/migrations/117_stock_in_master_item_metadata_sync.sql
--   (or 116 if 117 was never applied).
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- Fixed private SECURITY DEFINER helper shared by process_stock_in and update_stock_in_draft
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._resolve_stock_in_master_item(
  p_item JSONB,
  p_default_vendor TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_item_id UUID;
  v_existing_id UUID := NULL;
  v_existing_name TEXT := NULL;
  v_existing_model TEXT := NULL;
  v_existing_description TEXT := NULL;
  v_existing_notes TEXT := NULL;
  v_existing_source TEXT := NULL;
  v_existing_vendor TEXT := NULL;
  v_existing_category_id UUID := NULL;
  v_existing_image_url TEXT := NULL;
  v_was_created BOOLEAN := false;
  v_sku TEXT;
  v_raw_name TEXT;
  v_resolved_name TEXT;
  v_unit TEXT;
  v_model TEXT;
  v_item_type TEXT;
  v_parent_sku TEXT;
  v_item_notes TEXT;
  v_source TEXT;
  v_vendor TEXT;
  v_category_id_raw TEXT;
  v_category_id UUID;
  v_image_url TEXT;
  v_next_model TEXT;
  v_next_description TEXT;
  v_next_notes TEXT;
  v_next_name TEXT;
  v_next_source TEXT;
  v_next_vendor TEXT;
  v_next_category_id UUID;
  v_next_image_url TEXT;
BEGIN
  v_item_id := NULLIF(BTRIM(p_item->>'item_id'), '')::UUID;
  v_sku := NULLIF(BTRIM(p_item->>'sku'), '');
  v_raw_name := NULLIF(BTRIM(p_item->>'name'), '');
  v_unit := NULLIF(BTRIM(p_item->>'unit'), '');
  v_model := NULLIF(BTRIM(p_item->>'model'), '');
  v_item_type := UPPER(COALESCE(NULLIF(BTRIM(p_item->>'item_type'), ''), 'PARENT'));
  IF v_item_type NOT IN ('PARENT', 'CHILD') THEN
    v_item_type := 'PARENT';
  END IF;
  v_parent_sku := NULLIF(BTRIM(p_item->>'parent_sku'), '');
  v_item_notes := NULLIF(BTRIM(p_item->>'notes'), '');

  v_source := NULLIF(BTRIM(p_item->>'source'), '');
  IF v_source IS NOT NULL AND v_source ~ '^[\s\-–—_./?]+$' THEN
    v_source := NULL;
  END IF;

  v_vendor := COALESCE(
    NULLIF(BTRIM(p_item->>'vendor'), ''),
    NULLIF(BTRIM(p_default_vendor), '')
  );
  IF v_vendor IS NOT NULL AND v_vendor ~ '^[\s\-–—_./?]+$' THEN
    v_vendor := NULL;
  END IF;

  v_category_id_raw := NULLIF(BTRIM(p_item->>'category_id'), '');
  IF v_category_id_raw IS NOT NULL
     AND v_category_id_raw ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    SELECT c.id INTO v_category_id
    FROM public.categories c
    WHERE c.id = v_category_id_raw::UUID
    LIMIT 1;
  END IF;

  v_image_url := NULLIF(BTRIM(p_item->>'image_url'), '');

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
    SELECT id, name, model, description, notes, source, vendor, category_id, image_url
    INTO v_existing_id, v_existing_name, v_existing_model, v_existing_description,
         v_existing_notes, v_existing_source, v_existing_vendor,
         v_existing_category_id, v_existing_image_url
    FROM public.items
    WHERE id = v_item_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Item not found: %', v_item_id;
    END IF;
  ELSE
    v_existing_id := NULL;
    v_existing_name := NULL;
    v_existing_model := NULL;
    v_existing_description := NULL;
    v_existing_notes := NULL;
    v_existing_source := NULL;
    v_existing_vendor := NULL;
    v_existing_category_id := NULL;
    v_existing_image_url := NULL;

    IF v_sku IS NOT NULL THEN
      SELECT id, name, model, description, notes, source, vendor, category_id, image_url
      INTO v_existing_id, v_existing_name, v_existing_model, v_existing_description,
           v_existing_notes, v_existing_source, v_existing_vendor,
           v_existing_category_id, v_existing_image_url
      FROM public.items
      WHERE LOWER(BTRIM(sku)) = LOWER(v_sku)
      LIMIT 1
      FOR UPDATE;
    END IF;

    IF v_existing_id IS NULL AND v_resolved_name IS NOT NULL THEN
      SELECT id, name, model, description, notes, source, vendor, category_id, image_url
      INTO v_existing_id, v_existing_name, v_existing_model, v_existing_description,
           v_existing_notes, v_existing_source, v_existing_vendor,
           v_existing_category_id, v_existing_image_url
      FROM public.items
      WHERE LOWER(BTRIM(name)) = LOWER(v_resolved_name)
      LIMIT 1
      FOR UPDATE;
    END IF;

    IF v_existing_id IS NULL THEN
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
          notes,
          source,
          vendor,
          category_id,
          image_url
        ) VALUES (
          v_resolved_name,
          v_sku,
          v_model,
          v_unit,
          v_item_type,
          v_parent_sku,
          v_item_notes,
          v_item_notes,
          v_source,
          v_vendor,
          v_category_id,
          v_image_url
        )
        RETURNING id, name, model, description, notes, source, vendor, category_id, image_url
        INTO v_existing_id, v_existing_name, v_existing_model, v_existing_description,
             v_existing_notes, v_existing_source, v_existing_vendor,
             v_existing_category_id, v_existing_image_url;

        v_was_created := true;
      EXCEPTION
        WHEN unique_violation THEN
          SELECT id, name, model, description, notes, source, vendor, category_id, image_url
          INTO v_existing_id, v_existing_name, v_existing_model, v_existing_description,
               v_existing_notes, v_existing_source, v_existing_vendor,
               v_existing_category_id, v_existing_image_url
          FROM public.items
          WHERE v_sku IS NOT NULL AND LOWER(BTRIM(sku)) = LOWER(v_sku)
          LIMIT 1
          FOR UPDATE;

          IF v_existing_id IS NULL THEN
            RAISE;
          END IF;
      END;
    END IF;

    v_item_id := v_existing_id;
  END IF;

  IF NOT v_was_created THEN
    v_next_model := v_existing_model;
    v_next_description := v_existing_description;
    v_next_notes := v_existing_notes;
    v_next_name := v_existing_name;
    v_next_source := v_existing_source;
    v_next_vendor := v_existing_vendor;
    v_next_category_id := v_existing_category_id;
    v_next_image_url := v_existing_image_url;

    IF v_model IS NOT NULL AND v_model <> '-'
       AND (v_existing_model IS NULL OR BTRIM(v_existing_model) = '' OR BTRIM(v_existing_model) = '-') THEN
      v_next_model := v_model;
    END IF;

    IF v_item_notes IS NOT NULL
       AND (v_existing_description IS NULL OR BTRIM(v_existing_description) = '') THEN
      v_next_description := v_item_notes;
    END IF;

    IF v_item_notes IS NOT NULL
       AND (v_existing_notes IS NULL OR BTRIM(v_existing_notes) = '') THEN
      v_next_notes := v_item_notes;
    END IF;

    IF v_resolved_name IS NOT NULL
       AND UPPER(v_resolved_name) NOT IN ('PARENT', 'CHILD')
       AND UPPER(BTRIM(COALESCE(v_existing_name, ''))) IN ('PARENT', 'CHILD') THEN
      v_next_name := v_resolved_name;
    END IF;

    IF v_source IS NOT NULL
       AND (v_existing_source IS NULL OR BTRIM(v_existing_source) = '' OR BTRIM(v_existing_source) = '-') THEN
      v_next_source := v_source;
    END IF;

    IF v_vendor IS NOT NULL
       AND (v_existing_vendor IS NULL OR BTRIM(v_existing_vendor) = '' OR BTRIM(v_existing_vendor) = '-') THEN
      v_next_vendor := v_vendor;
    END IF;

    IF v_category_id IS NOT NULL AND v_existing_category_id IS NULL THEN
      v_next_category_id := v_category_id;
    END IF;

    IF v_image_url IS NOT NULL
       AND (v_existing_image_url IS NULL OR BTRIM(v_existing_image_url) = '') THEN
      v_next_image_url := v_image_url;
    END IF;

    IF v_next_model IS DISTINCT FROM v_existing_model
       OR v_next_description IS DISTINCT FROM v_existing_description
       OR v_next_notes IS DISTINCT FROM v_existing_notes
       OR v_next_name IS DISTINCT FROM v_existing_name
       OR v_next_source IS DISTINCT FROM v_existing_source
       OR v_next_vendor IS DISTINCT FROM v_existing_vendor
       OR v_next_category_id IS DISTINCT FROM v_existing_category_id
       OR v_next_image_url IS DISTINCT FROM v_existing_image_url THEN
      UPDATE public.items
      SET
        model = v_next_model,
        description = v_next_description,
        notes = v_next_notes,
        name = v_next_name,
        source = v_next_source,
        vendor = v_next_vendor,
        category_id = v_next_category_id,
        image_url = v_next_image_url,
        updated_at = NOW()
      WHERE id = v_item_id;
    END IF;
  END IF;

  RETURN v_item_id;
END;
$$;

REVOKE ALL ON FUNCTION public._resolve_stock_in_master_item(JSONB, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._resolve_stock_in_master_item(JSONB, TEXT) TO service_role;

-- ------------------------------------------------------------------------------
-- Upgrade process_stock_in (preserve Migration 113 + 115 + 116 + sync metadata)
-- ------------------------------------------------------------------------------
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
  v_caller_email TEXT;
  v_cfg RECORD;
  v_primary_email TEXT := 'sureerat.r@forth.co.th';
  v_backup_emails TEXT[] := '{}'::text[];
  v_is_assigned_approver BOOLEAN := false;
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
  v_stock_in_item_id UUID;
  v_qty NUMERIC;
  v_unit_price NUMERIC;
  v_item_label TEXT;
  v_model TEXT;
  v_part_number TEXT;
  v_delivery_to TEXT;
  v_line_serials TEXT[];
  v_line_sn_count INTEGER;
  v_sn TEXT;
  v_order_serials TEXT[] := '{}'::text[];
  v_order_dup_serials TEXT[] := '{}'::text[];
  v_clashing_serials TEXT[];
  v_serial_summary TEXT;
  v_item_notes TEXT;
  v_parent_id UUID;
  v_parent_sku TEXT;
  v_item_type TEXT;
  v_seq_no INTEGER;
  v_processed_count INTEGER := 0;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT (public.has_permission(v_user_id, 'stock_in.create') OR public.is_super_admin(v_user_id)) THEN
    RAISE EXCEPTION 'Unauthorized: Requires stock_in.create permission.'
      USING ERRCODE = '42501';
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

  SELECT LOWER(BTRIM(email)) INTO v_caller_email FROM auth.users WHERE id = v_user_id;
  SELECT * INTO v_cfg
  FROM public.stock_in_approvers
  WHERE project_id = p_project_id AND is_active = true
  LIMIT 1;
  IF NOT FOUND THEN
    SELECT * INTO v_cfg
    FROM public.stock_in_approvers
    WHERE project_id IS NULL AND is_active = true
    LIMIT 1;
  END IF;
  IF FOUND THEN
    v_primary_email := LOWER(BTRIM(v_cfg.primary_approver_email));
    v_backup_emails := COALESCE(v_cfg.backup_approver_emails, '{}'::text[]);
  END IF;
  IF v_caller_email IS NOT NULL AND v_caller_email <> '' THEN
    v_is_assigned_approver :=
      v_caller_email = v_primary_email
      OR EXISTS (
        SELECT 1 FROM unnest(v_backup_emails) AS b(em)
        WHERE LOWER(BTRIM(b.em)) = v_caller_email
      );
  END IF;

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

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := NULLIF(BTRIM(v_item->>'quantity'), '')::NUMERIC;
    v_item_label := COALESCE(
      NULLIF(BTRIM(v_item->>'name'), ''),
      NULLIF(BTRIM(v_item->>'sku'), ''),
      NULLIF(BTRIM(v_item->>'item_id'), ''),
      'unknown'
    );

    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Invalid quantity: % for item %', COALESCE(v_item->>'quantity', 'null'), v_item_label
        USING ERRCODE = '23514';
    END IF;

    v_line_serials := public._extract_stock_in_item_serials(v_item);
    v_line_sn_count := COALESCE(array_length(v_line_serials, 1), 0);

    IF v_line_sn_count > 0 THEN
      FOREACH v_sn IN ARRAY v_line_serials LOOP
        IF v_sn = ANY(v_order_serials) THEN
          IF NOT (v_sn = ANY(v_order_dup_serials)) THEN
            v_order_dup_serials := array_append(v_order_dup_serials, v_sn);
          END IF;
        ELSE
          v_order_serials := array_append(v_order_serials, v_sn);
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  IF COALESCE(array_length(v_order_dup_serials, 1), 0) > 0 THEN
    RAISE EXCEPTION 'Duplicate serial numbers within order: %', array_to_string(v_order_dup_serials, ', ')
      USING ERRCODE = '23505';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := NULLIF(BTRIM(v_item->>'quantity'), '')::NUMERIC;
    v_item_label := COALESCE(
      NULLIF(BTRIM(v_item->>'name'), ''),
      NULLIF(BTRIM(v_item->>'sku'), ''),
      NULLIF(BTRIM(v_item->>'item_id'), ''),
      'unknown'
    );
    v_line_serials := public._extract_stock_in_item_serials(v_item);
    v_line_sn_count := COALESCE(array_length(v_line_serials, 1), 0);

    IF v_line_sn_count > 0 THEN
      IF v_status = 'draft' THEN
        IF v_line_sn_count > v_qty THEN
          RAISE EXCEPTION 'Serial number count mismatch for item "%": provided % S/N(s), cannot exceed quantity %.',
            v_item_label, v_line_sn_count, v_qty
            USING ERRCODE = '23514';
        END IF;
      ELSE
        IF v_line_sn_count <> v_qty THEN
          RAISE EXCEPTION 'Serial number count mismatch for item "%": provided % S/N(s), expected % to match quantity.',
            v_item_label, v_line_sn_count, v_qty
            USING ERRCODE = '23514';
        END IF;
      END IF;
    END IF;
  END LOOP;

  IF COALESCE(array_length(v_order_serials, 1), 0) > 0 THEN
    PERFORM pg_advisory_xact_lock(hashtext('stock_in_sn:' || s.sn))
    FROM (SELECT DISTINCT unnest(v_order_serials) AS sn ORDER BY 1) s;

    SELECT ARRAY_AGG(DISTINCT clash.serial_number ORDER BY clash.serial_number)
    INTO v_clashing_serials
    FROM (
      SELECT sis.serial_number
      FROM public.stock_in_item_serials sis
      JOIN public.stock_in_orders sio ON sio.id = sis.order_id
      WHERE sis.serial_number = ANY(v_order_serials)
        AND COALESCE(sio.status, 'completed') IN ('completed', 'pending_approval')

      UNION

      SELECT UPPER(BTRIM(tok.raw_sn)) AS serial_number
      FROM public.stock_in_items sii
      JOIN public.stock_in_orders sio ON sio.id = sii.order_id
      CROSS JOIN LATERAL regexp_split_to_table(
        COALESCE(sii.serial_number, ''),
        '[\r\n,;\t\s]+'
      ) AS tok(raw_sn)
      WHERE sii.serial_number IS NOT NULL
        AND BTRIM(sii.serial_number) <> ''
        AND UPPER(BTRIM(tok.raw_sn)) = ANY(v_order_serials)
        AND COALESCE(sio.status, 'completed') IN ('completed', 'pending_approval')
    ) clash;

    IF COALESCE(array_length(v_clashing_serials, 1), 0) > 0 THEN
      RAISE EXCEPTION 'Serial number conflict (already in stock): %', array_to_string(v_clashing_serials, ', ')
        USING ERRCODE = '23505';
    END IF;
  END IF;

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
    CASE WHEN v_status = 'completed' AND v_is_assigned_approver THEN v_user_id ELSE NULL END,
    CASE WHEN v_status = 'completed' AND v_is_assigned_approver THEN NOW() ELSE NULL END
  ) RETURNING id INTO v_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := NULLIF(BTRIM(v_item->>'quantity'), '')::NUMERIC;
    v_unit_price := COALESCE(NULLIF(BTRIM(v_item->>'unit_price'), '')::NUMERIC, 0);
    v_delivery_to := NULLIF(BTRIM(v_item->>'delivery_to'), '');
    v_line_serials := public._extract_stock_in_item_serials(v_item);
    v_serial_summary := CASE
      WHEN COALESCE(array_length(v_line_serials, 1), 0) > 0 THEN array_to_string(v_line_serials, ', ')
      ELSE NULL
    END;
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

    v_item_id := public._resolve_stock_in_master_item(v_item, v_supplier);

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
      v_serial_summary,
      v_part_number,
      v_model,
      v_item_type,
      v_parent_id,
      v_parent_sku,
      v_seq_no,
      v_item_notes
    )
    RETURNING id INTO v_stock_in_item_id;

    IF COALESCE(array_length(v_line_serials, 1), 0) > 0 THEN
      INSERT INTO public.stock_in_item_serials (
        stock_in_item_id,
        order_id,
        item_id,
        project_id,
        serial_number,
        seq_no
      )
      SELECT
        v_stock_in_item_id,
        v_order_id,
        v_item_id,
        p_project_id,
        sn_row.sn,
        sn_row.ord::INTEGER
      FROM unnest(v_line_serials) WITH ORDINALITY AS sn_row(sn, ord);
    END IF;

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

  IF v_status = 'pending_approval' THEN
    PERFORM public.notify_stock_in_approvers(v_order_id, v_user_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'duplicate', false,
    'order_id', v_order_id,
    'status', v_status,
    'items_count', v_processed_count,
    'serials_count', COALESCE(array_length(v_order_serials, 1), 0),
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

-- ------------------------------------------------------------------------------
-- Upgrade update_stock_in_draft (preserve Migration 115 + 116 + sync metadata)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_stock_in_draft(
  p_order_id UUID,
  p_project_id UUID,
  p_supplier TEXT DEFAULT NULL,
  p_po_number TEXT DEFAULT NULL,
  p_notes TEXT DEFAULT NULL,
  p_items JSONB DEFAULT '[]'::jsonb,
  p_status TEXT DEFAULT 'draft',
  p_attachment_urls JSONB DEFAULT '[]'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_order RECORD;
  v_can_edit BOOLEAN := false;
  v_caller_email TEXT;
  v_cfg RECORD;
  v_primary_email TEXT := 'sureerat.r@forth.co.th';
  v_backup_emails TEXT[] := '{}'::text[];
  v_is_assigned_approver BOOLEAN := false;
  v_project RECORD;
  v_supplier TEXT;
  v_po_number TEXT;
  v_notes TEXT;
  v_status TEXT;
  v_attachments JSONB;
  v_duplicate_po_order_id UUID;
  v_already_posted BOOLEAN := false;
  v_item JSONB;
  v_item_id UUID;
  v_stock_in_item_id UUID;
  v_qty NUMERIC;
  v_unit_price NUMERIC;
  v_item_label TEXT;
  v_model TEXT;
  v_part_number TEXT;
  v_delivery_to TEXT;
  v_line_serials TEXT[];
  v_line_sn_count INTEGER;
  v_sn TEXT;
  v_order_serials TEXT[] := '{}'::text[];
  v_order_dup_serials TEXT[] := '{}'::text[];
  v_clashing_serials TEXT[];
  v_serial_summary TEXT;
  v_item_notes TEXT;
  v_parent_id UUID;
  v_parent_sku TEXT;
  v_item_type TEXT;
  v_seq_no INTEGER;
  v_processed_count INTEGER := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.'
      USING ERRCODE = '42501';
  END IF;

  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'Invalid order: Order ID cannot be empty.';
  END IF;

  SELECT * INTO v_order
  FROM public.stock_in_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stock-in order not found: %', p_order_id;
  END IF;

  v_can_edit :=
    public.has_permission(v_user_id, 'stock_in.create')
    OR public.has_permission(v_user_id, 'stock_in.update')
    OR public.is_super_admin(v_user_id)
    OR v_order.created_by = v_user_id;

  IF NOT v_can_edit THEN
    RAISE EXCEPTION 'Unauthorized: Insufficient permission to edit this stock-in draft.'
      USING ERRCODE = '42501';
  END IF;

  IF v_order.status <> 'draft' THEN
    RAISE EXCEPTION 'Invalid state transition: Only draft stock-in orders can be edited (current: %).', v_order.status
      USING ERRCODE = '23514';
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

  v_status := LOWER(COALESCE(NULLIF(BTRIM(p_status), ''), 'draft'));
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

  IF v_po_number IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('stock_in_po:' || p_project_id::text || ':' || LOWER(v_po_number)));

    SELECT id
    INTO v_duplicate_po_order_id
    FROM public.stock_in_orders
    WHERE project_id = p_project_id
      AND id <> p_order_id
      AND po_number IS NOT NULL
      AND LOWER(BTRIM(po_number)) = LOWER(v_po_number)
      AND COALESCE(status, 'completed') <> 'rejected'
    LIMIT 1;

    IF FOUND THEN
      RAISE EXCEPTION 'Duplicate PO number: "%" already exists in this warehouse (order %).', v_po_number, v_duplicate_po_order_id
        USING ERRCODE = '23505';
    END IF;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := NULLIF(BTRIM(v_item->>'quantity'), '')::NUMERIC;
    v_item_label := COALESCE(
      NULLIF(BTRIM(v_item->>'name'), ''),
      NULLIF(BTRIM(v_item->>'sku'), ''),
      NULLIF(BTRIM(v_item->>'item_id'), ''),
      'unknown'
    );

    IF v_qty IS NULL OR v_qty <= 0 THEN
      RAISE EXCEPTION 'Invalid quantity: % for item %', COALESCE(v_item->>'quantity', 'null'), v_item_label
        USING ERRCODE = '23514';
    END IF;

    v_line_serials := public._extract_stock_in_item_serials(v_item);
    v_line_sn_count := COALESCE(array_length(v_line_serials, 1), 0);

    IF v_line_sn_count > 0 THEN
      FOREACH v_sn IN ARRAY v_line_serials LOOP
        IF v_sn = ANY(v_order_serials) THEN
          IF NOT (v_sn = ANY(v_order_dup_serials)) THEN
            v_order_dup_serials := array_append(v_order_dup_serials, v_sn);
          END IF;
        ELSE
          v_order_serials := array_append(v_order_serials, v_sn);
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  IF COALESCE(array_length(v_order_dup_serials, 1), 0) > 0 THEN
    RAISE EXCEPTION 'Duplicate serial numbers within order: %', array_to_string(v_order_dup_serials, ', ')
      USING ERRCODE = '23505';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := NULLIF(BTRIM(v_item->>'quantity'), '')::NUMERIC;
    v_item_label := COALESCE(
      NULLIF(BTRIM(v_item->>'name'), ''),
      NULLIF(BTRIM(v_item->>'sku'), ''),
      NULLIF(BTRIM(v_item->>'item_id'), ''),
      'unknown'
    );
    v_line_serials := public._extract_stock_in_item_serials(v_item);
    v_line_sn_count := COALESCE(array_length(v_line_serials, 1), 0);

    IF v_line_sn_count > 0 THEN
      IF v_status = 'draft' THEN
        IF v_line_sn_count > v_qty THEN
          RAISE EXCEPTION 'Serial number count mismatch for item "%": provided % S/N(s), cannot exceed quantity %.',
            v_item_label, v_line_sn_count, v_qty
            USING ERRCODE = '23514';
        END IF;
      ELSE
        IF v_line_sn_count <> v_qty THEN
          RAISE EXCEPTION 'Serial number count mismatch for item "%": provided % S/N(s), expected % to match quantity.',
            v_item_label, v_line_sn_count, v_qty
            USING ERRCODE = '23514';
        END IF;
      END IF;
    END IF;
  END LOOP;

  IF COALESCE(array_length(v_order_serials, 1), 0) > 0 THEN
    PERFORM pg_advisory_xact_lock(hashtext('stock_in_sn:' || s.sn))
    FROM (SELECT DISTINCT unnest(v_order_serials) AS sn ORDER BY 1) s;

    SELECT ARRAY_AGG(DISTINCT clash.serial_number ORDER BY clash.serial_number)
    INTO v_clashing_serials
    FROM (
      SELECT sis.serial_number
      FROM public.stock_in_item_serials sis
      JOIN public.stock_in_orders sio ON sio.id = sis.order_id
      WHERE sis.serial_number = ANY(v_order_serials)
        AND sio.id IS DISTINCT FROM p_order_id
        AND COALESCE(sio.status, 'completed') IN ('completed', 'pending_approval')

      UNION

      SELECT UPPER(BTRIM(tok.raw_sn)) AS serial_number
      FROM public.stock_in_items sii
      JOIN public.stock_in_orders sio ON sio.id = sii.order_id
      CROSS JOIN LATERAL regexp_split_to_table(
        COALESCE(sii.serial_number, ''),
        '[\r\n,;\t\s]+'
      ) AS tok(raw_sn)
      WHERE sii.serial_number IS NOT NULL
        AND BTRIM(sii.serial_number) <> ''
        AND sio.id IS DISTINCT FROM p_order_id
        AND UPPER(BTRIM(tok.raw_sn)) = ANY(v_order_serials)
        AND COALESCE(sio.status, 'completed') IN ('completed', 'pending_approval')
    ) clash;

    IF COALESCE(array_length(v_clashing_serials, 1), 0) > 0 THEN
      RAISE EXCEPTION 'Serial number conflict (already in stock): %', array_to_string(v_clashing_serials, ', ')
        USING ERRCODE = '23505';
    END IF;
  END IF;

  IF v_status = 'completed' THEN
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

    SELECT LOWER(BTRIM(email)) INTO v_caller_email FROM auth.users WHERE id = v_user_id;
    SELECT * INTO v_cfg
    FROM public.stock_in_approvers
    WHERE project_id = p_project_id AND is_active = true
    LIMIT 1;
    IF NOT FOUND THEN
      SELECT * INTO v_cfg
      FROM public.stock_in_approvers
      WHERE project_id IS NULL AND is_active = true
      LIMIT 1;
    END IF;
    IF FOUND THEN
      v_primary_email := LOWER(BTRIM(v_cfg.primary_approver_email));
      v_backup_emails := COALESCE(v_cfg.backup_approver_emails, '{}'::text[]);
    END IF;
    IF v_caller_email IS NOT NULL AND v_caller_email <> '' THEN
      v_is_assigned_approver :=
        v_caller_email = v_primary_email
        OR EXISTS (
          SELECT 1 FROM unnest(v_backup_emails) AS b(em)
          WHERE LOWER(BTRIM(b.em)) = v_caller_email
        );
    END IF;
  END IF;

  UPDATE public.stock_in_orders
  SET
    project_id = p_project_id,
    supplier = v_supplier,
    po_number = v_po_number,
    notes = v_notes,
    status = v_status,
    attachment_urls = v_attachments,
    approved_by = CASE WHEN v_status = 'completed' AND v_is_assigned_approver THEN v_user_id ELSE NULL END,
    approved_at = CASE WHEN v_status = 'completed' AND v_is_assigned_approver THEN NOW() ELSE NULL END,
    rejection_reason = NULL,
    updated_at = NOW()
  WHERE id = p_order_id;

  DELETE FROM public.stock_in_item_serials WHERE order_id = p_order_id;
  DELETE FROM public.stock_in_items WHERE order_id = p_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_qty := NULLIF(BTRIM(v_item->>'quantity'), '')::NUMERIC;
    v_unit_price := COALESCE(NULLIF(BTRIM(v_item->>'unit_price'), '')::NUMERIC, 0);
    v_delivery_to := NULLIF(BTRIM(v_item->>'delivery_to'), '');
    v_line_serials := public._extract_stock_in_item_serials(v_item);
    v_serial_summary := CASE
      WHEN COALESCE(array_length(v_line_serials, 1), 0) > 0 THEN array_to_string(v_line_serials, ', ')
      ELSE NULL
    END;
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

    v_item_id := public._resolve_stock_in_master_item(v_item, v_supplier);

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
      p_order_id,
      v_item_id,
      v_qty,
      v_unit_price,
      v_delivery_to,
      v_serial_summary,
      v_part_number,
      v_model,
      v_item_type,
      v_parent_id,
      v_parent_sku,
      v_seq_no,
      v_item_notes
    )
    RETURNING id INTO v_stock_in_item_id;

    IF COALESCE(array_length(v_line_serials, 1), 0) > 0 THEN
      INSERT INTO public.stock_in_item_serials (
        stock_in_item_id,
        order_id,
        item_id,
        project_id,
        serial_number,
        seq_no
      )
      SELECT
        v_stock_in_item_id,
        p_order_id,
        v_item_id,
        p_project_id,
        sn_row.sn,
        sn_row.ord::INTEGER
      FROM unnest(v_line_serials) WITH ORDINALITY AS sn_row(sn, ord);
    END IF;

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
        p_order_id,
        v_item_notes,
        v_user_id
      );
    END IF;

    v_processed_count := v_processed_count + 1;
  END LOOP;

  IF v_status = 'pending_approval' THEN
    PERFORM public.notify_stock_in_approvers(p_order_id, v_user_id);
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'order_id', p_order_id,
    'status', v_status,
    'items_count', v_processed_count,
    'serials_count', COALESCE(array_length(v_order_serials, 1), 0),
    'message', CASE
      WHEN v_status = 'completed' THEN 'Stock in draft completed and posted to inventory.'
      WHEN v_status = 'pending_approval' THEN 'Stock in draft updated and submitted for approval.'
      ELSE 'Stock in draft updated.'
    END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_stock_in_draft(UUID, UUID, TEXT, TEXT, TEXT, JSONB, TEXT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_stock_in_draft(UUID, UUID, TEXT, TEXT, TEXT, JSONB, TEXT, JSONB) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
