-- ==============================================================================
-- Migration 115: Stock-In Multi-Serial Numbers (1:N) & Atomic Draft Editing
-- ==============================================================================
-- Why:
--   1. Support multiple Serial Numbers (S/N) per stock-in line item via a
--      dedicated normalized child table `public.stock_in_item_serials` while
--      keeping `stock_in_items.serial_number` synced as a comma-joined summary
--      for 100% backward compatibility.
--   2. Enforce server-side S/N integrity atomically inside transactions:
--      - Trim + uppercase normalization, optional when empty (0 S/Ns allowed)
--      - No duplicate S/Ns within the same order (UNIQUE + explicit 23505)
--      - No clashes against existing non-rejected in-stock orders
--        (`completed` / `pending_approval`) protected by sorted advisory locks
--      - Strict count == quantity for `pending_approval` and `completed`
--        (when S/Ns are provided), while allowing partial S/Ns (0 <= count <= qty)
--        during `draft` saves.
--   3. Provide `public.update_stock_in_draft` for atomic editing of draft
--      stock-in orders (including transitioning draft -> pending_approval or
--      completed with Migration 113 approver-stamp enforcement).
--   4. Provide `public.check_existing_stock_in_serials` for live clash detection.
--   5. Extend `submit_stock_in_for_approval`, `approve_stock_in_order`, and
--      `search_stock_in_orders` to enforce S/N rules and search all S/Ns.
--
-- Reversibility:
--   DROP FUNCTION IF EXISTS public.update_stock_in_draft(UUID, UUID, TEXT, TEXT, TEXT, JSONB, TEXT, JSONB);
--   DROP FUNCTION IF EXISTS public.check_existing_stock_in_serials(TEXT[], UUID);
--   DROP FUNCTION IF EXISTS public._extract_stock_in_item_serials(JSONB);
--   Re-run Migration 112 (submit_stock_in_for_approval, search_stock_in_orders)
--   and Migration 113 (process_stock_in, approve_stock_in_order), then:
--   DROP TABLE IF EXISTS public.stock_in_item_serials;
-- ==============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

-- ------------------------------------------------------------------------------
-- 1. Normalized Child Table: public.stock_in_item_serials
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stock_in_item_serials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stock_in_item_id UUID NOT NULL REFERENCES public.stock_in_items(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.stock_in_orders(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  serial_number TEXT NOT NULL,
  seq_no INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT stock_in_item_serials_sn_format_check
    CHECK (serial_number <> '' AND serial_number = UPPER(BTRIM(serial_number))),
  CONSTRAINT stock_in_item_serials_seq_no_check
    CHECK (seq_no >= 1),
  CONSTRAINT stock_in_item_serials_order_sn_unique
    UNIQUE (order_id, serial_number)
);

CREATE INDEX IF NOT EXISTS idx_stock_in_item_serials_item_line
  ON public.stock_in_item_serials (stock_in_item_id, seq_no);

CREATE INDEX IF NOT EXISTS idx_stock_in_item_serials_order_id
  ON public.stock_in_item_serials (order_id);

CREATE INDEX IF NOT EXISTS idx_stock_in_item_serials_item_id
  ON public.stock_in_item_serials (item_id);

CREATE INDEX IF NOT EXISTS idx_stock_in_item_serials_project_id
  ON public.stock_in_item_serials (project_id);

CREATE INDEX IF NOT EXISTS idx_stock_in_item_serials_sn_btree
  ON public.stock_in_item_serials (serial_number);

CREATE INDEX IF NOT EXISTS idx_stock_in_item_serials_sn_trgm
  ON public.stock_in_item_serials USING gin (serial_number extensions.gin_trgm_ops);

ALTER TABLE public.stock_in_item_serials ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "stock_in_item_serials_read_auth" ON public.stock_in_item_serials;
CREATE POLICY "stock_in_item_serials_read_auth"
  ON public.stock_in_item_serials
  FOR SELECT
  TO authenticated
  USING (true);

REVOKE ALL ON TABLE public.stock_in_item_serials FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.stock_in_item_serials TO authenticated;
GRANT ALL ON TABLE public.stock_in_item_serials TO service_role;

-- ------------------------------------------------------------------------------
-- 2. Backward-Compatible Idempotent Backfill from stock_in_items.serial_number
-- ------------------------------------------------------------------------------
WITH split_legacy AS (
  SELECT
    sii.id AS stock_in_item_id,
    sii.order_id,
    sii.item_id,
    sio.project_id,
    UPPER(BTRIM(tok.raw_sn)) AS serial_number,
    tok.ord::INTEGER AS raw_ord,
    sii.created_at
  FROM public.stock_in_items sii
  JOIN public.stock_in_orders sio ON sio.id = sii.order_id
  CROSS JOIN LATERAL regexp_split_to_table(
    COALESCE(sii.serial_number, ''),
    '[\r\n,;\t\s]+'
  ) WITH ORDINALITY AS tok(raw_sn, ord)
  WHERE sii.serial_number IS NOT NULL
    AND BTRIM(sii.serial_number) <> ''
    AND BTRIM(tok.raw_sn) <> ''
),
dedup_per_order AS (
  SELECT DISTINCT ON (order_id, serial_number)
    stock_in_item_id,
    order_id,
    item_id,
    project_id,
    serial_number,
    raw_ord,
    created_at
  FROM split_legacy
  ORDER BY order_id, serial_number, stock_in_item_id, raw_ord
),
numbered AS (
  SELECT
    stock_in_item_id,
    order_id,
    item_id,
    project_id,
    serial_number,
    ROW_NUMBER() OVER (PARTITION BY stock_in_item_id ORDER BY raw_ord)::INTEGER AS seq_no,
    created_at
  FROM dedup_per_order
)
INSERT INTO public.stock_in_item_serials (
  stock_in_item_id,
  order_id,
  item_id,
  project_id,
  serial_number,
  seq_no,
  created_at
)
SELECT
  stock_in_item_id,
  order_id,
  item_id,
  project_id,
  serial_number,
  seq_no,
  COALESCE(created_at, NOW())
FROM numbered
ON CONFLICT (order_id, serial_number) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 3. Internal Helper: Extract normalized ordered S/N tokens from item JSONB
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._extract_stock_in_item_serials(p_item JSONB)
RETURNS TEXT[]
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result TEXT[] := '{}'::text[];
  v_elem TEXT;
  v_tok TEXT;
  v_norm TEXT;
  v_legacy TEXT;
BEGIN
  IF p_item IS NULL THEN
    RETURN v_result;
  END IF;

  IF p_item ? 'serial_numbers'
     AND jsonb_typeof(p_item->'serial_numbers') = 'array'
     AND jsonb_array_length(p_item->'serial_numbers') > 0 THEN
    FOR v_elem IN SELECT value FROM jsonb_array_elements_text(p_item->'serial_numbers') LOOP
      IF v_elem IS NULL OR BTRIM(v_elem) = '' THEN
        CONTINUE;
      END IF;
      FOR v_tok IN SELECT tok FROM regexp_split_to_table(v_elem, '[\r\n,;\t\s]+') AS tok LOOP
        v_norm := UPPER(BTRIM(COALESCE(v_tok, '')));
        IF v_norm <> '' THEN
          v_result := array_append(v_result, v_norm);
        END IF;
      END LOOP;
    END LOOP;
    RETURN v_result;
  END IF;

  v_legacy := NULLIF(BTRIM(COALESCE(p_item->>'serial_number', '')), '');
  IF v_legacy IS NOT NULL THEN
    FOR v_tok IN SELECT tok FROM regexp_split_to_table(v_legacy, '[\r\n,;\t\s]+') AS tok LOOP
      v_norm := UPPER(BTRIM(COALESCE(v_tok, '')));
      IF v_norm <> '' THEN
        v_result := array_append(v_result, v_norm);
      END IF;
    END LOOP;
  END IF;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public._extract_stock_in_item_serials(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._extract_stock_in_item_serials(JSONB) TO service_role;

-- ------------------------------------------------------------------------------
-- 4. RPC: public.check_existing_stock_in_serials
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_existing_stock_in_serials(
  p_serial_numbers TEXT[],
  p_exclude_order_id UUID DEFAULT NULL
)
RETURNS TABLE (
  serial_number TEXT,
  order_id UUID,
  order_status TEXT,
  item_id UUID,
  item_name TEXT,
  sku TEXT,
  project_id UUID,
  project_name TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_normalized TEXT[];
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.'
      USING ERRCODE = '42501';
  END IF;

  SELECT ARRAY_AGG(DISTINCT norm.sn)
  INTO v_normalized
  FROM unnest(COALESCE(p_serial_numbers, '{}'::text[])) AS raw_sn
  CROSS JOIN LATERAL (
    SELECT UPPER(BTRIM(COALESCE(raw_sn, ''))) AS sn
  ) norm
  WHERE norm.sn <> '';

  IF v_normalized IS NULL OR COALESCE(array_length(v_normalized, 1), 0) = 0 THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT DISTINCT ON (matches.serial_number)
    matches.serial_number::TEXT,
    matches.order_id::UUID,
    matches.order_status::TEXT,
    matches.item_id::UUID,
    matches.item_name::TEXT,
    matches.sku::TEXT,
    matches.project_id::UUID,
    matches.project_name::TEXT
  FROM (
    SELECT
      sis.serial_number AS serial_number,
      sio.id AS order_id,
      COALESCE(sio.status, 'completed') AS order_status,
      sis.item_id AS item_id,
      i.name AS item_name,
      i.sku AS sku,
      sio.project_id AS project_id,
      p.name AS project_name,
      sio.created_at AS order_created_at
    FROM public.stock_in_item_serials sis
    JOIN public.stock_in_orders sio ON sio.id = sis.order_id
    LEFT JOIN public.items i ON i.id = sis.item_id
    LEFT JOIN public.projects p ON p.id = sio.project_id
    WHERE sis.serial_number = ANY(v_normalized)
      AND COALESCE(sio.status, 'completed') IN ('completed', 'pending_approval')
      AND (p_exclude_order_id IS NULL OR sio.id IS DISTINCT FROM p_exclude_order_id)

    UNION ALL

    SELECT
      UPPER(BTRIM(tok.raw_sn)) AS serial_number,
      sio.id AS order_id,
      COALESCE(sio.status, 'completed') AS order_status,
      sii.item_id AS item_id,
      i.name AS item_name,
      i.sku AS sku,
      sio.project_id AS project_id,
      p.name AS project_name,
      sio.created_at AS order_created_at
    FROM public.stock_in_items sii
    JOIN public.stock_in_orders sio ON sio.id = sii.order_id
    LEFT JOIN public.items i ON i.id = sii.item_id
    LEFT JOIN public.projects p ON p.id = sio.project_id
    CROSS JOIN LATERAL regexp_split_to_table(
      COALESCE(sii.serial_number, ''),
      '[\r\n,;\t\s]+'
    ) AS tok(raw_sn)
    WHERE sii.serial_number IS NOT NULL
      AND BTRIM(sii.serial_number) <> ''
      AND UPPER(BTRIM(tok.raw_sn)) = ANY(v_normalized)
      AND COALESCE(sio.status, 'completed') IN ('completed', 'pending_approval')
      AND (p_exclude_order_id IS NULL OR sio.id IS DISTINCT FROM p_exclude_order_id)
  ) matches
  ORDER BY
    matches.serial_number,
    CASE WHEN matches.order_status = 'completed' THEN 0 ELSE 1 END,
    matches.order_created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.check_existing_stock_in_serials(TEXT[], UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_existing_stock_in_serials(TEXT[], UUID) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 5. Upgrade process_stock_in (preserve exact 8-arg signature & Migration 113 rules)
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
  v_existing_item RECORD;
  v_was_created BOOLEAN;
  v_qty NUMERIC;
  v_unit_price NUMERIC;
  v_sku TEXT;
  v_raw_name TEXT;
  v_resolved_name TEXT;
  v_item_label TEXT;
  v_unit TEXT;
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
  v_next_model TEXT;
  v_next_description TEXT;
  v_next_name TEXT;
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

  -- Check if caller is the assigned approver for this warehouse (Migration 113 rule)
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

  -- 2. Duplicate PO number guard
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

  -- 3. Pre-validate quantities and Serial Numbers across all items before mutations
  -- Pass 3a: quantities + intra-order duplicate detection (report duplicates before count mismatch)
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

  -- Pass 3b: S/N count vs quantity validation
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
    -- Sorted advisory locks prevent concurrent race conditions and deadlocks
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

  -- 4. Insert order header (stamp approved_by/approved_at ONLY if completed by assigned approver)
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

  -- 5. Process items and serials atomically
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_item_id := NULLIF(BTRIM(v_item->>'item_id'), '')::UUID;
    v_qty := NULLIF(BTRIM(v_item->>'quantity'), '')::NUMERIC;
    v_unit_price := COALESCE(NULLIF(BTRIM(v_item->>'unit_price'), '')::NUMERIC, 0);
    v_sku := NULLIF(BTRIM(v_item->>'sku'), '');
    v_raw_name := NULLIF(BTRIM(v_item->>'name'), '');
    v_unit := NULLIF(BTRIM(v_item->>'unit'), '');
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
    v_was_created := false;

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
-- 6. New RPC: public.update_stock_in_draft (Atomic Draft Edit / Submit / Complete)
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
  v_existing_item RECORD;
  v_was_created BOOLEAN;
  v_qty NUMERIC;
  v_unit_price NUMERIC;
  v_sku TEXT;
  v_raw_name TEXT;
  v_resolved_name TEXT;
  v_item_label TEXT;
  v_unit TEXT;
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
  v_next_model TEXT;
  v_next_description TEXT;
  v_next_name TEXT;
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

  -- 1. Duplicate PO number guard (excluding this draft order)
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

  -- 2. Pre-validate quantities and Serial Numbers across all items
  -- Pass 2a: quantities + intra-order duplicate detection (report duplicates before count mismatch)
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

  -- Pass 2b: S/N count vs quantity validation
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

  -- 3. Ledger integrity guard & Migration 113 approver stamp resolution when completing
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

  -- 4. Update order header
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

  -- 5. Cleanly replace line items & serials
  DELETE FROM public.stock_in_item_serials WHERE order_id = p_order_id;
  DELETE FROM public.stock_in_items WHERE order_id = p_order_id;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_item_id := NULLIF(BTRIM(v_item->>'item_id'), '')::UUID;
    v_qty := NULLIF(BTRIM(v_item->>'quantity'), '')::NUMERIC;
    v_unit_price := COALESCE(NULLIF(BTRIM(v_item->>'unit_price'), '')::NUMERIC, 0);
    v_sku := NULLIF(BTRIM(v_item->>'sku'), '');
    v_raw_name := NULLIF(BTRIM(v_item->>'name'), '');
    v_unit := NULLIF(BTRIM(v_item->>'unit'), '');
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
    v_was_created := false;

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

-- ------------------------------------------------------------------------------
-- 7. Upgrade submit_stock_in_for_approval (enforce S/N count & no stock clashes)
-- ------------------------------------------------------------------------------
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
  v_line RECORD;
  v_line_serials TEXT[];
  v_line_sn_count INTEGER;
  v_sn TEXT;
  v_order_serials TEXT[] := '{}'::text[];
  v_order_dup_serials TEXT[] := '{}'::text[];
  v_clashing_serials TEXT[];
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT (
    public.has_permission(v_user_id, 'stock_in.create')
    OR public.has_permission(v_user_id, 'stock_in.update')
    OR public.is_super_admin(v_user_id)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Requires stock_in.create or stock_in.update permission.'
      USING ERRCODE = '42501';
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

  FOR v_line IN
    SELECT
      sii.id,
      sii.item_id,
      sii.quantity,
      sii.serial_number,
      COALESCE(i.name, i.sku, sii.item_id::text) AS item_label
    FROM public.stock_in_items sii
    LEFT JOIN public.items i ON i.id = sii.item_id
    WHERE sii.order_id = p_order_id
    ORDER BY sii.seq_no NULLS LAST, sii.id
  LOOP
    v_item_count := v_item_count + 1;

    SELECT ARRAY_AGG(sis.serial_number ORDER BY sis.seq_no, sis.id)
    INTO v_line_serials
    FROM public.stock_in_item_serials sis
    WHERE sis.stock_in_item_id = v_line.id;

    IF v_line_serials IS NULL AND v_line.serial_number IS NOT NULL AND BTRIM(v_line.serial_number) <> '' THEN
      v_line_serials := public._extract_stock_in_item_serials(
        jsonb_build_object('serial_number', v_line.serial_number)
      );
    END IF;

    v_line_sn_count := COALESCE(array_length(v_line_serials, 1), 0);

    IF v_line_sn_count > 0 THEN
      IF v_line_sn_count <> v_line.quantity THEN
        RAISE EXCEPTION 'Serial number count mismatch for item "%": provided % S/N(s), expected % to match quantity.',
          v_line.item_label, v_line_sn_count, v_line.quantity
          USING ERRCODE = '23514';
      END IF;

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

  IF v_item_count <= 0 THEN
    RAISE EXCEPTION 'Invalid items: Draft order has no line items.'
      USING ERRCODE = '23514';
  END IF;

  IF COALESCE(array_length(v_order_dup_serials, 1), 0) > 0 THEN
    RAISE EXCEPTION 'Duplicate serial numbers within order: %', array_to_string(v_order_dup_serials, ', ')
      USING ERRCODE = '23505';
  END IF;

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

  UPDATE public.stock_in_orders
  SET
    status = 'pending_approval',
    updated_at = NOW()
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

-- ------------------------------------------------------------------------------
-- 8. Upgrade approve_stock_in_order (preserve Migration 113 gate + enforce S/Ns)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.approve_stock_in_order(p_order_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_actor_role TEXT;
  v_caller_email TEXT;
  v_is_admin BOOLEAN := false;
  v_is_assigned_approver BOOLEAN := false;
  v_order RECORD;
  v_project RECORD;
  v_cfg RECORD;
  v_primary_email TEXT := 'sureerat.r@forth.co.th';
  v_backup_emails TEXT[] := '{}'::text[];
  v_already_posted BOOLEAN := false;
  v_posted_count INTEGER := 0;
  v_line RECORD;
  v_line_serials TEXT[];
  v_line_sn_count INTEGER;
  v_sn TEXT;
  v_order_serials TEXT[] := '{}'::text[];
  v_order_dup_serials TEXT[] := '{}'::text[];
  v_clashing_serials TEXT[];
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_order
  FROM public.stock_in_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Stock-in order not found: %', p_order_id;
  END IF;

  SELECT role INTO v_actor_role FROM public.profiles WHERE id = v_user_id;
  SELECT LOWER(BTRIM(email)) INTO v_caller_email FROM auth.users WHERE id = v_user_id;

  v_is_admin :=
    public.is_super_admin(v_user_id)
    OR public.has_permission(v_user_id, 'settings.update')
    OR LOWER(COALESCE(v_actor_role, '')) IN ('admin', 'super', 'system administrator');

  -- Resolve assigned approver for this warehouse (or global default)
  SELECT * INTO v_cfg
  FROM public.stock_in_approvers
  WHERE project_id = v_order.project_id
    AND is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    SELECT * INTO v_cfg
    FROM public.stock_in_approvers
    WHERE project_id IS NULL
      AND is_active = true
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

  IF NOT (v_is_assigned_approver OR v_is_admin) THEN
    RAISE EXCEPTION 'Unauthorized: Only the assigned approver (%) or an administrator can approve this stock-in order.', v_primary_email
      USING ERRCODE = '42501';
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

  -- Enforce S/N count == quantity (when S/Ns exist) and zero in-stock clashes before posting
  FOR v_line IN
    SELECT
      sii.id,
      sii.item_id,
      sii.quantity,
      sii.serial_number,
      COALESCE(i.name, i.sku, sii.item_id::text) AS item_label
    FROM public.stock_in_items sii
    LEFT JOIN public.items i ON i.id = sii.item_id
    WHERE sii.order_id = p_order_id
    ORDER BY sii.seq_no NULLS LAST, sii.id
  LOOP
    SELECT ARRAY_AGG(sis.serial_number ORDER BY sis.seq_no, sis.id)
    INTO v_line_serials
    FROM public.stock_in_item_serials sis
    WHERE sis.stock_in_item_id = v_line.id;

    IF v_line_serials IS NULL AND v_line.serial_number IS NOT NULL AND BTRIM(v_line.serial_number) <> '' THEN
      v_line_serials := public._extract_stock_in_item_serials(
        jsonb_build_object('serial_number', v_line.serial_number)
      );
    END IF;

    v_line_sn_count := COALESCE(array_length(v_line_serials, 1), 0);

    IF v_line_sn_count > 0 THEN
      IF v_line_sn_count <> v_line.quantity THEN
        RAISE EXCEPTION 'Serial number count mismatch for item "%": provided % S/N(s), expected % to match quantity.',
          v_line.item_label, v_line_sn_count, v_line.quantity
          USING ERRCODE = '23514';
      END IF;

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
    rejection_reason = NULL,
    updated_at = NOW()
  WHERE id = p_order_id;

  RETURN jsonb_build_object(
    'success', true,
    'already_completed', false,
    'order_id', p_order_id,
    'status', 'completed',
    'approved_by', v_user_id,
    'posted_items_count', v_posted_count,
    'message', 'Stock-in order approved and posted to inventory.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_stock_in_order(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_stock_in_order(UUID) TO authenticated, service_role;

-- ------------------------------------------------------------------------------
-- 9. Upgrade search_stock_in_orders (preserve 5-arg signature + search child S/Ns)
-- ------------------------------------------------------------------------------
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
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.'
      USING ERRCODE = '42501';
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
        SELECT string_agg(DISTINCT sn_items.matched_label, ', ')
        FROM (
          SELECT
            CASE
              WHEN matched_sn.sns IS NOT NULL THEN
                COALESCE(i.name, sii.model, i.sku, sii.part_number)::TEXT || ' (S/N: ' || matched_sn.sns || ')'
              ELSE
                COALESCE(i.name, sii.model, i.sku, sii.part_number)::TEXT
            END AS matched_label
          FROM public.stock_in_items sii
          JOIN public.items i ON i.id = sii.item_id
          LEFT JOIN LATERAL (
            SELECT string_agg(sis.serial_number, ', ' ORDER BY sis.seq_no) AS sns
            FROM public.stock_in_item_serials sis
            WHERE sis.stock_in_item_id = sii.id
              AND (
                sis.serial_number ILIKE ('%' || v_search || '%')
                OR (
                  v_token_count > 0 AND EXISTS (
                    SELECT 1 FROM unnest(v_tokens) AS t(tok)
                    WHERE sis.serial_number ILIKE ('%' || t.tok || '%')
                  )
                )
              )
          ) matched_sn ON true
          WHERE sii.order_id = sio.id
            AND (
              matched_sn.sns IS NOT NULL
              OR i.sku ILIKE ('%' || v_search || '%')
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
        ) sn_items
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
        FROM public.stock_in_item_serials sis
        WHERE sis.order_id = sio.id
          AND sis.serial_number ILIKE ('%' || v_search || '%')
      )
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
              SELECT 1
              FROM public.stock_in_item_serials sis2
              WHERE sis2.order_id = sio.id
                AND sis2.serial_number ILIKE ('%' || t.tok || '%')
            )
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
