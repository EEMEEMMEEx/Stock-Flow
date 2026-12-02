-- ==============================================================================
-- Migration 113: Configurable Stock-In Approvers (Per-Warehouse + Global Default)
--                with Email Resolution, Admin CRUD + Audit Log & Approval Gate
-- ==============================================================================
-- Why:
--   1. Allow configuring a primary approver (and optional backup approvers) per
--      warehouse/project, plus a global default fallback seeded to
--      'sureerat.r@forth.co.th'.
--   2. Resolve approver display name, position, and signature_url from
--      auth.users + public.profiles by canonical email via SECURITY DEFINER RPC.
--   3. Provide admin-only CRUD RPCs with email format validation and audit_logs
--      recording on every change.
--   4. Enforce in approve_stock_in_order that only the assigned approver
--      (primary/backup for that warehouse or global default) or an administrator
--      can approve, and avoid stamping recorder as approver in process_stock_in
--      unless the caller is actually the assigned approver.
--
-- Reversibility:
--   DROP FUNCTION IF EXISTS public.admin_delete_stock_in_approver(UUID);
--   DROP FUNCTION IF EXISTS public.admin_upsert_stock_in_approver(UUID, TEXT, TEXT[]);
--   DROP FUNCTION IF EXISTS public.get_stock_in_approvers();
--   DROP FUNCTION IF EXISTS public.resolve_stock_in_approver(UUID);
--   DROP TABLE IF EXISTS public.stock_in_approvers;
--   Re-run Migration 112 to restore previous process_stock_in & approve_stock_in_order.
-- ==============================================================================

BEGIN;

-- 1. Approver configuration table (project_id NULL = global default fallback)
CREATE TABLE IF NOT EXISTS public.stock_in_approvers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID REFERENCES public.projects(id) ON DELETE CASCADE,
  primary_approver_email TEXT NOT NULL,
  backup_approver_emails TEXT[] NOT NULL DEFAULT '{}'::text[],
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT stock_in_approvers_primary_email_check
    CHECK (primary_approver_email ~* '^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$')
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_in_approvers_global_unique
  ON public.stock_in_approvers ((project_id IS NULL))
  WHERE project_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_in_approvers_project_unique
  ON public.stock_in_approvers (project_id)
  WHERE project_id IS NOT NULL;

ALTER TABLE public.stock_in_approvers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "stock_in_approvers_read_auth" ON public.stock_in_approvers;
CREATE POLICY "stock_in_approvers_read_auth"
  ON public.stock_in_approvers
  FOR SELECT
  TO authenticated
  USING (true);

-- Seed global default primary approver (idempotent)
INSERT INTO public.stock_in_approvers (
  project_id,
  primary_approver_email,
  backup_approver_emails,
  is_active
)
SELECT NULL, 'sureerat.r@forth.co.th', '{}'::text[], true
WHERE NOT EXISTS (
  SELECT 1 FROM public.stock_in_approvers WHERE project_id IS NULL
);

-- 2. Resolve assigned approver (warehouse-specific -> global default -> system fallback)
CREATE OR REPLACE FUNCTION public.resolve_stock_in_approver(
  p_project_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_cfg RECORD;
  v_scope TEXT := 'system_fallback';
  v_primary_email TEXT := 'sureerat.r@forth.co.th';
  v_backup_emails TEXT[] := '{}'::text[];
  v_primary_rec RECORD;
  v_backups_json JSONB := '[]'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.';
  END IF;

  IF p_project_id IS NOT NULL THEN
    SELECT * INTO v_cfg
    FROM public.stock_in_approvers
    WHERE project_id = p_project_id
      AND is_active = true
    LIMIT 1;

    IF FOUND THEN
      v_scope := 'warehouse';
      v_primary_email := LOWER(BTRIM(v_cfg.primary_approver_email));
      v_backup_emails := COALESCE(v_cfg.backup_approver_emails, '{}'::text[]);
    END IF;
  END IF;

  IF v_scope = 'system_fallback' THEN
    SELECT * INTO v_cfg
    FROM public.stock_in_approvers
    WHERE project_id IS NULL
      AND is_active = true
    LIMIT 1;

    IF FOUND THEN
      v_scope := 'global_default';
      v_primary_email := LOWER(BTRIM(v_cfg.primary_approver_email));
      v_backup_emails := COALESCE(v_cfg.backup_approver_emails, '{}'::text[]);
    END IF;
  END IF;

  SELECT
    u.id AS user_id,
    LOWER(BTRIM(u.email))::TEXT AS email,
    p.full_name::TEXT AS full_name,
    p."position"::TEXT AS "position",
    p.signature_url::TEXT AS signature_url,
    p.status::TEXT AS status
  INTO v_primary_rec
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  WHERE LOWER(BTRIM(u.email)) = v_primary_email
  LIMIT 1;

  IF COALESCE(array_length(v_backup_emails, 1), 0) > 0 THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'email', n.email_norm,
          'user_id', u.id,
          'full_name', p.full_name,
          'position', p."position",
          'signature_url', p.signature_url,
          'found', (u.id IS NOT NULL)
        )
        ORDER BY b.ord
      ),
      '[]'::jsonb
    )
    INTO v_backups_json
    FROM unnest(v_backup_emails) WITH ORDINALITY AS b(email_raw, ord)
    CROSS JOIN LATERAL (SELECT LOWER(BTRIM(b.email_raw)) AS email_norm) n
    LEFT JOIN auth.users u ON LOWER(BTRIM(u.email)) = n.email_norm
    LEFT JOIN public.profiles p ON p.id = u.id
    WHERE n.email_norm <> '';
  END IF;

  RETURN jsonb_build_object(
    'scope', v_scope,
    'project_id', p_project_id,
    'primary_email', v_primary_email,
    'backup_emails', to_jsonb(v_backup_emails),
    'primary', jsonb_build_object(
      'user_id', v_primary_rec.user_id,
      'email', v_primary_email,
      'full_name', v_primary_rec.full_name,
      'position', v_primary_rec."position",
      'signature_url', v_primary_rec.signature_url,
      'found', (v_primary_rec.user_id IS NOT NULL)
    ),
    'backups', v_backups_json
  );
END;
$$;

REVOKE ALL ON FUNCTION public.resolve_stock_in_approver(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_stock_in_approver(UUID) TO authenticated, service_role;

-- 3. List all stock-in approver configurations (enriched with project & user profiles)
CREATE OR REPLACE FUNCTION public.get_stock_in_approvers()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_rows JSONB;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.';
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', a.id,
        'project_id', a.project_id,
        'project_name', p.name,
        'project_code', p.project_code,
        'project_location', p.location,
        'primary_approver_email', LOWER(BTRIM(a.primary_approver_email)),
        'backup_approver_emails', to_jsonb(COALESCE(a.backup_approver_emails, '{}'::text[])),
        'is_active', a.is_active,
        'updated_at', a.updated_at,
        'primary', jsonb_build_object(
          'user_id', u.id,
          'email', LOWER(BTRIM(a.primary_approver_email)),
          'full_name', prof.full_name,
          'position', prof."position",
          'signature_url', prof.signature_url,
          'found', (u.id IS NOT NULL)
        )
      )
      ORDER BY (a.project_id IS NOT NULL), p.location NULLS FIRST, p.name NULLS FIRST
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.stock_in_approvers a
  LEFT JOIN public.projects p ON p.id = a.project_id
  LEFT JOIN auth.users u ON LOWER(BTRIM(u.email)) = LOWER(BTRIM(a.primary_approver_email))
  LEFT JOIN public.profiles prof ON prof.id = u.id;

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_stock_in_approvers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_stock_in_approvers() TO authenticated, service_role;

-- 4. Admin Upsert Stock-In Approver (Admin/SUPER only + email validation + audit log)
CREATE OR REPLACE FUNCTION public.admin_upsert_stock_in_approver(
  p_project_id UUID DEFAULT NULL,
  p_primary_email TEXT DEFAULT NULL,
  p_backup_emails TEXT[] DEFAULT '{}'::text[]
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_actor_role TEXT;
  v_is_admin BOOLEAN := false;
  v_primary_email TEXT;
  v_clean_backups TEXT[] := '{}'::text[];
  v_raw_backup TEXT;
  v_norm_backup TEXT;
  v_existing RECORD;
  v_saved RECORD;
  v_before_json JSONB := NULL;
  v_email_regex CONSTANT TEXT := '^[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}$';
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.';
  END IF;

  SELECT role INTO v_actor_role FROM public.profiles WHERE id = v_user_id;
  v_is_admin :=
    public.is_super_admin(v_user_id)
    OR public.has_permission(v_user_id, 'settings.update')
    OR LOWER(COALESCE(v_actor_role, '')) IN ('admin', 'super', 'system administrator');

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Access Denied: Only administrators can manage stock-in approvers.';
  END IF;

  v_primary_email := LOWER(BTRIM(COALESCE(p_primary_email, '')));
  IF v_primary_email = '' OR v_primary_email !~* v_email_regex THEN
    RAISE EXCEPTION 'Invalid primary approver email: "%"', COALESCE(p_primary_email, '')
      USING ERRCODE = '23514';
  END IF;

  IF p_backup_emails IS NOT NULL THEN
    FOREACH v_raw_backup IN ARRAY p_backup_emails LOOP
      v_norm_backup := LOWER(BTRIM(COALESCE(v_raw_backup, '')));
      IF v_norm_backup = '' THEN
        CONTINUE;
      END IF;
      IF v_norm_backup !~* v_email_regex THEN
        RAISE EXCEPTION 'Invalid backup approver email: "%"', v_raw_backup
          USING ERRCODE = '23514';
      END IF;
      IF v_norm_backup <> v_primary_email AND NOT (v_norm_backup = ANY(v_clean_backups)) THEN
        v_clean_backups := array_append(v_clean_backups, v_norm_backup);
      END IF;
    END LOOP;
  END IF;

  IF p_project_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.projects WHERE id = p_project_id) THEN
      RAISE EXCEPTION 'Project / warehouse not found: %', p_project_id;
    END IF;

    SELECT * INTO v_existing
    FROM public.stock_in_approvers
    WHERE project_id = p_project_id
    FOR UPDATE;
  ELSE
    SELECT * INTO v_existing
    FROM public.stock_in_approvers
    WHERE project_id IS NULL
    FOR UPDATE;
  END IF;

  IF FOUND THEN
    v_before_json := jsonb_build_object(
      'project_id', v_existing.project_id,
      'primary_approver_email', v_existing.primary_approver_email,
      'backup_approver_emails', to_jsonb(COALESCE(v_existing.backup_approver_emails, '{}'::text[]))
    );

    UPDATE public.stock_in_approvers
    SET
      primary_approver_email = v_primary_email,
      backup_approver_emails = v_clean_backups,
      is_active = true,
      updated_by = v_user_id,
      updated_at = NOW()
    WHERE id = v_existing.id
    RETURNING * INTO v_saved;
  ELSE
    INSERT INTO public.stock_in_approvers (
      project_id,
      primary_approver_email,
      backup_approver_emails,
      is_active,
      created_by,
      updated_by
    ) VALUES (
      p_project_id,
      v_primary_email,
      v_clean_backups,
      true,
      v_user_id,
      v_user_id
    )
    RETURNING * INTO v_saved;
  END IF;

  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    INSERT INTO public.audit_logs (
      actor_id,
      actor_role,
      action,
      action_type,
      target_table,
      target_id,
      details
    ) VALUES (
      v_user_id,
      v_actor_role,
      'STOCK_IN_APPROVER_UPSERTED',
      'STOCK_IN_APPROVER_UPSERTED',
      'stock_in_approvers',
      v_saved.id,
      jsonb_build_object(
        'scope', CASE WHEN p_project_id IS NULL THEN 'global_default' ELSE 'warehouse' END,
        'project_id', p_project_id,
        'before', v_before_json,
        'after', jsonb_build_object(
          'project_id', v_saved.project_id,
          'primary_approver_email', v_saved.primary_approver_email,
          'backup_approver_emails', to_jsonb(v_saved.backup_approver_emails)
        )
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'id', v_saved.id,
    'resolved', public.resolve_stock_in_approver(p_project_id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_upsert_stock_in_approver(UUID, TEXT, TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_upsert_stock_in_approver(UUID, TEXT, TEXT[]) TO authenticated, service_role;

-- 5. Admin Delete Warehouse-Specific Approver Override (cannot delete global default)
CREATE OR REPLACE FUNCTION public.admin_delete_stock_in_approver(p_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_actor_role TEXT;
  v_is_admin BOOLEAN := false;
  v_existing RECORD;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.';
  END IF;

  SELECT role INTO v_actor_role FROM public.profiles WHERE id = v_user_id;
  v_is_admin :=
    public.is_super_admin(v_user_id)
    OR public.has_permission(v_user_id, 'settings.update')
    OR LOWER(COALESCE(v_actor_role, '')) IN ('admin', 'super', 'system administrator');

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Access Denied: Only administrators can remove stock-in approvers.';
  END IF;

  SELECT * INTO v_existing
  FROM public.stock_in_approvers
  WHERE id = p_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Approver configuration not found: %', p_id;
  END IF;

  IF v_existing.project_id IS NULL THEN
    RAISE EXCEPTION 'Cannot delete global default approver; update its email instead.'
      USING ERRCODE = '23514';
  END IF;

  DELETE FROM public.stock_in_approvers WHERE id = p_id;

  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    INSERT INTO public.audit_logs (
      actor_id,
      actor_role,
      action,
      action_type,
      target_table,
      target_id,
      details
    ) VALUES (
      v_user_id,
      v_actor_role,
      'STOCK_IN_APPROVER_DELETED',
      'STOCK_IN_APPROVER_DELETED',
      'stock_in_approvers',
      v_existing.id,
      jsonb_build_object(
        'project_id', v_existing.project_id,
        'before', jsonb_build_object(
          'primary_approver_email', v_existing.primary_approver_email,
          'backup_approver_emails', to_jsonb(COALESCE(v_existing.backup_approver_emails, '{}'::text[]))
        )
      )
    );
  END IF;

  RETURN jsonb_build_object('success', true, 'id', p_id);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_delete_stock_in_approver(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_stock_in_approver(UUID) TO authenticated, service_role;

-- 6. Harden approve_stock_in_order: only assigned approver (primary/backup) or admin may approve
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
    RAISE EXCEPTION 'Unauthorized: Only the assigned approver (%) or an administrator can approve this stock-in order.', v_primary_email;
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
    'approved_by', v_user_id,
    'posted_items_count', v_posted_count,
    'message', 'Stock-in order approved and posted to inventory.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_stock_in_order(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_stock_in_order(UUID) TO authenticated, service_role;

-- 7. Update process_stock_in so direct completed stock-ins do NOT falsely stamp
--    recorder / System Administrator as approver unless caller IS the assigned approver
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

  -- Check if caller is the assigned approver for this warehouse (for direct completed receipts)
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

  -- 3. Insert order header (stamp approved_by/approved_at ONLY if completed by assigned approver)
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

COMMIT;

NOTIFY pgrst, 'reload schema';
