-- ==============================================================================
-- Migration 116: Stock-In Approval Notifications & Completed-Only Stock Received
-- ==============================================================================
-- Why:
--   1. Fix `notify_stock_in_received()` (`trg_stock_in_notifications`) so it
--      ONLY emits `stock.received` when the parent `stock_in_orders.status` is
--      `'completed'` (never on `'draft'`, `'pending_approval'`, or `'rejected'`).
--   2. Add SECURITY DEFINER helper `public.notify_stock_in_approvers(p_order_id, p_actor_id)`
--      that resolves the assigned primary & backup approvers from
--      `public.stock_in_approvers` (warehouse override -> global default ->
--      system fallback `'sureerat.r@forth.co.th'`) and notifies active users via
--      `public.push_notifications(...)` with event `'stock_in.pending_approval'`.
--   3. Trigger `notify_stock_in_approvers` whenever an order enters
--      `'pending_approval'` across:
--      - `process_stock_in` (`p_status = 'pending_approval'`)
--      - `update_stock_in_draft` (`p_status = 'pending_approval'`)
--      - `submit_stock_in_for_approval` (`draft` -> `pending_approval`)
--   4. Notify the requester (`created_by`, when distinct from actor) on:
--      - `approve_stock_in_order` (`'stock_in.approved'`) AND emit
--        `'stock.received'` to inventory/stock-in recipients (since items were
--        inserted before approval).
--      - `reject_stock_in_order` (`'stock_in.rejected'`, including reason).
--   5. Preserve 100% of Migration 113 approver enforcement and Migration 115
--      multi-S/N + atomic draft-edit rules.
--
-- Reversibility:
--   DROP FUNCTION IF EXISTS public.notify_stock_in_approvers(UUID, UUID);
--   DROP FUNCTION IF EXISTS public.notify_stock_in_received_order(UUID, UUID);
--   Re-run `20261002174500` (notify_stock_in_received), Migration 112
--   (reject_stock_in_order), and Migration 115 (process_stock_in,
--   update_stock_in_draft, submit_stock_in_for_approval, approve_stock_in_order).
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Helper: Emit 'stock.received' notification for a completed stock-in order
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_stock_in_received_order(
  p_order_id UUID,
  p_actor_id UUID DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_order RECORD;
  v_item_count INTEGER := 0;
  v_total_qty NUMERIC := 0;
  v_warehouse_label TEXT;
  v_recipients UUID[];
  v_inserted INTEGER := 0;
BEGIN
  IF p_order_id IS NULL THEN
    RETURN 0;
  END IF;

  IF to_regprocedure('public.push_notifications(uuid[],text,text,text,text,uuid,uuid,jsonb)') IS NULL THEN
    RETURN 0;
  END IF;

  SELECT
    o.id,
    o.project_id,
    o.created_by,
    o.supplier,
    o.po_number,
    COALESCE(o.status, 'completed') AS status,
    p.name AS project_name,
    p.location AS project_location,
    p.project_code
  INTO v_order
  FROM public.stock_in_orders o
  LEFT JOIN public.projects p ON p.id = o.project_id
  WHERE o.id = p_order_id;

  IF NOT FOUND OR v_order.status <> 'completed' THEN
    RETURN 0;
  END IF;

  SELECT COUNT(*), COALESCE(SUM(quantity), 0)
  INTO v_item_count, v_total_qty
  FROM public.stock_in_items
  WHERE order_id = v_order.id;

  IF v_item_count <= 0 THEN
    RETURN 0;
  END IF;

  v_warehouse_label := COALESCE(
    NULLIF(BTRIM(v_order.project_location), ''),
    NULLIF(BTRIM(v_order.project_name), ''),
    '-'
  );

  SELECT array_agg(pr.id)
  INTO v_recipients
  FROM public.profiles pr
  WHERE pr.status = 'active'
    AND (v_order.created_by IS NULL OR pr.id <> v_order.created_by)
    AND (p_actor_id IS NULL OR pr.id <> p_actor_id)
    AND (public.has_permission(pr.id, 'inventory.manage') OR public.has_permission(pr.id, 'stock_in.create'));

  SELECT public.push_notifications(
    v_recipients,
    'stock.received',
    'รับพัสดุเข้าคลัง',
    'รับพัสดุ ' || v_item_count || ' รายการ (รวม ' || v_total_qty || ' ชิ้น) เข้าโครงการ ' || v_warehouse_label,
    '/stock-in',
    v_order.id,
    v_order.project_id,
    jsonb_build_object(
      'order_id', v_order.id,
      'item_count', v_item_count,
      'total_qty', v_total_qty,
      'project_name', COALESCE(v_order.project_name, ''),
      'project_location', COALESCE(v_order.project_location, ''),
      'project_code', COALESCE(v_order.project_code, ''),
      'supplier', COALESCE(v_order.supplier, ''),
      'po_number', COALESCE(v_order.po_number, '')
    )
  ) INTO v_inserted;

  RETURN COALESCE(v_inserted, 0);
EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING '[notifications] notify_stock_in_received_order failed for order % -> SQLSTATE % / %',
      p_order_id, SQLSTATE, SQLERRM;
    RETURN -1;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_stock_in_received_order(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_stock_in_received_order(UUID, UUID) TO service_role;

-- ------------------------------------------------------------------------------
-- 2. Fix trg_stock_in_notifications: ONLY fire 'stock.received' when completed
-- ------------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_stock_in_notifications ON public.stock_in_items;

CREATE OR REPLACE FUNCTION public.notify_stock_in_received()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_order RECORD;
BEGIN
  FOR v_order IN
    SELECT DISTINCT o.id, o.created_by
    FROM public.stock_in_orders o
    JOIN (SELECT DISTINCT order_id FROM inserted_items) i ON i.order_id = o.id
    WHERE COALESCE(o.status, 'completed') = 'completed'
  LOOP
    PERFORM public.notify_stock_in_received_order(v_order.id, v_order.created_by);
  END LOOP;

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_stock_in_received() FROM PUBLIC, anon;

CREATE TRIGGER trg_stock_in_notifications
  AFTER INSERT ON public.stock_in_items
  REFERENCING NEW TABLE AS inserted_items
  FOR EACH STATEMENT
  EXECUTE FUNCTION public.notify_stock_in_received();

-- ------------------------------------------------------------------------------
-- 3. Helper: Notify assigned primary & backup stock-in approvers
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notify_stock_in_approvers(
  p_order_id UUID,
  p_actor_id UUID DEFAULT NULL
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_order RECORD;
  v_cfg RECORD;
  v_actor_id UUID;
  v_primary_email TEXT := 'sureerat.r@forth.co.th';
  v_backup_emails TEXT[] := '{}'::text[];
  v_target_emails TEXT[];
  v_recipients UUID[];
  v_item_count INTEGER := 0;
  v_total_qty NUMERIC := 0;
  v_warehouse_label TEXT;
  v_supplier TEXT;
  v_po_number TEXT;
  v_message TEXT;
  v_inserted INTEGER := 0;
BEGIN
  IF p_order_id IS NULL THEN
    RETURN 0;
  END IF;

  IF to_regprocedure('public.push_notifications(uuid[],text,text,text,text,uuid,uuid,jsonb)') IS NULL THEN
    RETURN 0;
  END IF;

  SELECT
    o.id,
    o.project_id,
    o.supplier,
    o.po_number,
    o.created_by,
    COALESCE(o.status, 'completed') AS status,
    p.name AS project_name,
    p.location AS project_location,
    p.project_code,
    COALESCE(
      NULLIF(BTRIM(actor_prof.full_name), ''),
      NULLIF(BTRIM(creator_prof.full_name), ''),
      'ผู้บันทึก'
    ) AS requester_name
  INTO v_order
  FROM public.stock_in_orders o
  LEFT JOIN public.projects p ON p.id = o.project_id
  LEFT JOIN public.profiles creator_prof ON creator_prof.id = o.created_by
  LEFT JOIN public.profiles actor_prof ON actor_prof.id = COALESCE(p_actor_id, o.created_by)
  WHERE o.id = p_order_id;

  IF NOT FOUND OR v_order.status <> 'pending_approval' THEN
    RETURN 0;
  END IF;

  v_actor_id := COALESCE(p_actor_id, v_order.created_by);

  SELECT COUNT(*), COALESCE(SUM(quantity), 0)
  INTO v_item_count, v_total_qty
  FROM public.stock_in_items
  WHERE order_id = v_order.id;

  -- Resolve approver config: warehouse override -> global default -> system fallback
  IF to_regclass('public.stock_in_approvers') IS NOT NULL THEN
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
  END IF;

  SELECT ARRAY_AGG(DISTINCT norm.em)
  INTO v_target_emails
  FROM (
    SELECT LOWER(BTRIM(v_primary_email)) AS em
    UNION ALL
    SELECT LOWER(BTRIM(b.em)) AS em
    FROM unnest(COALESCE(v_backup_emails, '{}'::text[])) AS b(em)
  ) norm
  WHERE norm.em IS NOT NULL AND norm.em <> '';

  IF v_target_emails IS NULL OR COALESCE(array_length(v_target_emails, 1), 0) = 0 THEN
    RETURN 0;
  END IF;

  SELECT ARRAY_AGG(DISTINCT pr.id)
  INTO v_recipients
  FROM auth.users u
  JOIN public.profiles pr ON pr.id = u.id
  WHERE pr.status = 'active'
    AND LOWER(BTRIM(u.email)) = ANY(v_target_emails)
    AND (v_actor_id IS NULL OR pr.id <> v_actor_id);

  IF v_recipients IS NULL OR COALESCE(array_length(v_recipients, 1), 0) = 0 THEN
    RETURN 0;
  END IF;

  v_warehouse_label := COALESCE(
    NULLIF(BTRIM(v_order.project_location), ''),
    NULLIF(BTRIM(v_order.project_name), ''),
    '-'
  );
  v_supplier := NULLIF(BTRIM(v_order.supplier), '');
  v_po_number := NULLIF(BTRIM(v_order.po_number), '');

  v_message :=
    v_order.requester_name
    || ' ส่งใบรับพัสดุเข้าคลัง ' || v_warehouse_label
    || CASE WHEN v_supplier IS NOT NULL THEN ' จาก ' || v_supplier ELSE '' END
    || CASE WHEN v_po_number IS NOT NULL THEN ' (PO: ' || v_po_number || ')' ELSE '' END
    || ' จำนวน ' || v_item_count || ' รายการ (' || v_total_qty || ' ชิ้น) รอการอนุมัติ';

  SELECT public.push_notifications(
    v_recipients,
    'stock_in.pending_approval',
    'ใบรับพัสดุรออนุมัติ',
    v_message,
    '/stock-in?status=pending_approval&id=' || v_order.id::TEXT,
    v_order.id,
    v_order.project_id,
    jsonb_build_object(
      'order_id', v_order.id,
      'status', 'pending_approval',
      'supplier', COALESCE(v_supplier, ''),
      'po_number', COALESCE(v_po_number, ''),
      'project_name', COALESCE(v_order.project_name, ''),
      'project_location', COALESCE(v_order.project_location, ''),
      'project_code', COALESCE(v_order.project_code, ''),
      'item_count', v_item_count,
      'total_qty', v_total_qty,
      'requester_name', v_order.requester_name
    )
  ) INTO v_inserted;

  RETURN COALESCE(v_inserted, 0);
EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING '[notifications] notify_stock_in_approvers failed for order % -> SQLSTATE % / %',
      p_order_id, SQLSTATE, SQLERRM;
    RETURN -1;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_stock_in_approvers(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_stock_in_approvers(UUID, UUID) TO service_role;

-- ------------------------------------------------------------------------------
-- 4. Upgrade process_stock_in (preserve Migration 113 + 115 + notify approvers)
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

  -- 6. Notify assigned approvers when submitted directly for approval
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
-- 5. Upgrade update_stock_in_draft (preserve Migration 115 + notify approvers)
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

  -- 6. Notify assigned approvers when draft transitions to pending_approval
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

-- ------------------------------------------------------------------------------
-- 6. Upgrade submit_stock_in_for_approval (preserve Migration 115 + notify)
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

  PERFORM public.notify_stock_in_approvers(p_order_id, v_user_id);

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
-- 7. Upgrade approve_stock_in_order (preserve Migration 113 + 115 + notify)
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
  v_approver_name TEXT;
  v_is_admin BOOLEAN := false;
  v_is_assigned_approver BOOLEAN := false;
  v_order RECORD;
  v_project RECORD;
  v_cfg RECORD;
  v_primary_email TEXT := 'sureerat.r@forth.co.th';
  v_backup_emails TEXT[] := '{}'::text[];
  v_already_posted BOOLEAN := false;
  v_posted_count INTEGER := 0;
  v_total_qty NUMERIC := 0;
  v_warehouse_label TEXT;
  v_supplier TEXT;
  v_po_number TEXT;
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

  SELECT role, COALESCE(NULLIF(BTRIM(full_name), ''), 'ผู้อนุมัติ')
  INTO v_actor_role, v_approver_name
  FROM public.profiles
  WHERE id = v_user_id;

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
    v_total_qty := v_total_qty + COALESCE(v_line.quantity, 0);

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

  -- Notify requester (when distinct from approver)
  IF v_order.created_by IS NOT NULL
     AND v_order.created_by <> v_user_id
     AND to_regprocedure('public.push_notifications(uuid[],text,text,text,text,uuid,uuid,jsonb)') IS NOT NULL THEN
    v_warehouse_label := COALESCE(
      NULLIF(BTRIM(v_project.location), ''),
      NULLIF(BTRIM(v_project.name), ''),
      '-'
    );
    v_supplier := NULLIF(BTRIM(v_order.supplier), '');
    v_po_number := NULLIF(BTRIM(v_order.po_number), '');

    PERFORM public.push_notifications(
      ARRAY[v_order.created_by],
      'stock_in.approved',
      'ใบรับพัสดุได้รับการอนุมัติ',
      'ใบรับพัสดุเข้าคลัง ' || v_warehouse_label
        || CASE WHEN v_supplier IS NOT NULL THEN ' จาก ' || v_supplier ELSE '' END
        || CASE WHEN v_po_number IS NOT NULL THEN ' (PO: ' || v_po_number || ')' ELSE '' END
        || ' จำนวน ' || v_posted_count || ' รายการ (' || v_total_qty || ' ชิ้น) ได้รับการอนุมัติและรับเข้าคลังแล้ว',
      '/stock-in?status=completed&id=' || p_order_id::TEXT,
      p_order_id,
      v_order.project_id,
      jsonb_build_object(
        'order_id', p_order_id,
        'status', 'completed',
        'supplier', COALESCE(v_supplier, ''),
        'po_number', COALESCE(v_po_number, ''),
        'project_name', COALESCE(v_project.name, ''),
        'project_location', COALESCE(v_project.location, ''),
        'project_code', COALESCE(v_project.project_code, ''),
        'item_count', v_posted_count,
        'total_qty', v_total_qty,
        'approved_by', v_user_id,
        'approver_name', COALESCE(v_approver_name, '')
      )
    );
  END IF;

  -- Emit 'stock.received' to inventory/stock-in recipients (items were inserted earlier)
  PERFORM public.notify_stock_in_received_order(p_order_id, v_user_id);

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
-- 8. Upgrade reject_stock_in_order (allow assigned approver + notify requester)
-- ------------------------------------------------------------------------------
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
  v_project RECORD;
  v_cfg RECORD;
  v_caller_email TEXT;
  v_approver_name TEXT;
  v_primary_email TEXT := 'sureerat.r@forth.co.th';
  v_backup_emails TEXT[] := '{}'::text[];
  v_is_assigned_approver BOOLEAN := false;
  v_can_reject BOOLEAN := false;
  v_reason TEXT;
  v_warehouse_label TEXT;
  v_supplier TEXT;
  v_po_number TEXT;
  v_item_count INTEGER := 0;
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

  SELECT LOWER(BTRIM(email)) INTO v_caller_email FROM auth.users WHERE id = v_user_id;
  SELECT COALESCE(NULLIF(BTRIM(full_name), ''), 'ผู้อนุมัติ')
  INTO v_approver_name
  FROM public.profiles
  WHERE id = v_user_id;

  IF to_regclass('public.stock_in_approvers') IS NOT NULL THEN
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
  END IF;

  IF v_caller_email IS NOT NULL AND v_caller_email <> '' THEN
    v_is_assigned_approver :=
      v_caller_email = v_primary_email
      OR EXISTS (
        SELECT 1 FROM unnest(v_backup_emails) AS b(em)
        WHERE LOWER(BTRIM(b.em)) = v_caller_email
      );
  END IF;

  v_can_reject :=
    v_is_assigned_approver
    OR public.has_permission(v_user_id, 'stock_in.cancel')
    OR public.has_permission(v_user_id, 'stock_in.update')
    OR public.has_permission(v_user_id, 'withdrawals.approve')
    OR public.is_super_admin(v_user_id)
    OR (v_order.status = 'draft' AND v_order.created_by = v_user_id);

  IF NOT v_can_reject THEN
    RAISE EXCEPTION 'Unauthorized: Insufficient permission to reject or cancel this stock-in order.'
      USING ERRCODE = '42501';
  END IF;

  IF v_order.status NOT IN ('draft', 'pending_approval') THEN
    RAISE EXCEPTION 'Invalid state transition: Only draft or pending orders can be rejected (current: %).', v_order.status
      USING ERRCODE = '23514';
  END IF;

  v_reason := NULLIF(BTRIM(p_reason), '');

  UPDATE public.stock_in_orders
  SET
    status = 'rejected',
    rejection_reason = v_reason,
    approved_by = v_user_id,
    approved_at = NOW(),
    updated_at = NOW()
  WHERE id = p_order_id;

  -- Notify requester when rejected by another user
  IF v_order.created_by IS NOT NULL
     AND v_order.created_by <> v_user_id
     AND to_regprocedure('public.push_notifications(uuid[],text,text,text,text,uuid,uuid,jsonb)') IS NOT NULL THEN
    SELECT name, location, project_code
    INTO v_project
    FROM public.projects
    WHERE id = v_order.project_id;

    SELECT COUNT(*)
    INTO v_item_count
    FROM public.stock_in_items
    WHERE order_id = p_order_id;

    v_warehouse_label := COALESCE(
      NULLIF(BTRIM(v_project.location), ''),
      NULLIF(BTRIM(v_project.name), ''),
      '-'
    );
    v_supplier := NULLIF(BTRIM(v_order.supplier), '');
    v_po_number := NULLIF(BTRIM(v_order.po_number), '');

    PERFORM public.push_notifications(
      ARRAY[v_order.created_by],
      'stock_in.rejected',
      'ใบรับพัสดุไม่ได้รับการอนุมัติ',
      'ใบรับพัสดุเข้าคลัง ' || v_warehouse_label
        || CASE WHEN v_supplier IS NOT NULL THEN ' จาก ' || v_supplier ELSE '' END
        || CASE WHEN v_po_number IS NOT NULL THEN ' (PO: ' || v_po_number || ')' ELSE '' END
        || ' ถูกปฏิเสธ'
        || CASE WHEN v_reason IS NOT NULL THEN ': ' || v_reason ELSE '' END,
      '/stock-in?status=rejected&id=' || p_order_id::TEXT,
      p_order_id,
      v_order.project_id,
      jsonb_build_object(
        'order_id', p_order_id,
        'status', 'rejected',
        'supplier', COALESCE(v_supplier, ''),
        'po_number', COALESCE(v_po_number, ''),
        'project_name', COALESCE(v_project.name, ''),
        'project_location', COALESCE(v_project.location, ''),
        'project_code', COALESCE(v_project.project_code, ''),
        'item_count', v_item_count,
        'rejection_reason', COALESCE(v_reason, ''),
        'rejected_by', v_user_id,
        'approver_name', COALESCE(v_approver_name, '')
      )
    );
  END IF;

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

COMMIT;

NOTIFY pgrst, 'reload schema';
