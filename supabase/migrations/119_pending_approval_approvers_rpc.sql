-- ==============================================================================
-- Migration 119: Guarded RPC for Pending Approval Approvers Contact Info
-- ==============================================================================
-- Context:
--   - public.profiles intentionally has NO email column (emails live in auth.users).
--   - Migration 98 dropped public.get_user_emails() when decommissioning SMTP.
--   - Requesters viewing pending /checkouts or /withdrawals orders need the
--     responsible operational approvers' name, phone, and email to follow up,
--     excluding System Administrator (SUPER).
--
-- Security:
--   - SECURITY DEFINER with search_path = public, auth, pg_temp.
--   - Revoked from PUBLIC and anon; granted only to authenticated and service_role.
--   - Caller must either hold approval/delegate/super privileges OR own at least
--     one active pending requisition of the requested kind; otherwise returns 0 rows.
--   - Excludes SUPER / System Administrator and root admin@stockflow.com.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.get_pending_approval_approvers(
  p_kind TEXT
)
RETURNS TABLE (
  id UUID,
  full_name TEXT,
  role_code TEXT,
  role_name TEXT,
  phone TEXT,
  email TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_kind TEXT := LOWER(BTRIM(COALESCE(p_kind, '')));
  v_is_service_role BOOLEAN := (
    COALESCE(current_setting('request.jwt.claim.role', true), '') = 'service_role'
    OR COALESCE(current_setting('role', true), '') = 'service_role'
    OR current_user = 'service_role'
  );
  v_can_view BOOLEAN := FALSE;
BEGIN
  IF NOT v_is_service_role AND v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.';
  END IF;

  IF v_kind NOT IN ('checkout', 'withdrawal') THEN
    RAISE EXCEPTION 'Invalid approval kind: %. Expected checkout or withdrawal.', p_kind;
  END IF;

  IF v_is_service_role THEN
    v_can_view := TRUE;
  ELSIF v_kind = 'checkout' THEN
    v_can_view := (
      public.is_super_admin(v_caller_id)
      OR public.has_permission(v_caller_id, 'checkouts.approve')
      OR public.is_checkout_delegate(v_caller_id)
      OR EXISTS (
        SELECT 1
        FROM public.checkout_orders co
        WHERE co.status = 'pending'
          AND (co.created_by = v_caller_id OR co.borrower_id = v_caller_id)
      )
    );
  ELSE
    v_can_view := (
      public.is_super_admin(v_caller_id)
      OR public.has_permission(v_caller_id, 'withdrawals.approve')
      OR public.has_permission(v_caller_id, 'inventory.approve')
      OR EXISTS (
        SELECT 1
        FROM public.withdrawal_orders wo
        WHERE wo.status = 'pending'
          AND wo.requested_by = v_caller_id
      )
    );
  END IF;

  IF NOT v_can_view THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    COALESCE(NULLIF(BTRIM(p.full_name), ''), 'Approver')::TEXT AS full_name,
    UPPER(BTRIM(COALESCE(r.code, p.role, '')))::TEXT AS role_code,
    COALESCE(NULLIF(BTRIM(r.name), ''), NULLIF(BTRIM(r.code), ''), p.role)::TEXT AS role_name,
    NULLIF(BTRIM(COALESCE(p.phone, '')), '')::TEXT AS phone,
    NULLIF(BTRIM(COALESCE(u.email::TEXT, '')), '')::TEXT AS email
  FROM public.profiles p
  LEFT JOIN LATERAL (
    SELECT rl.id, rl.code, rl.name
    FROM public.roles rl
    WHERE rl.id = p.role_id
       OR UPPER(BTRIM(COALESCE(rl.code, ''))) = UPPER(BTRIM(COALESCE(p.role, '')))
    ORDER BY (rl.id = p.role_id) DESC
    LIMIT 1
  ) r ON TRUE
  LEFT JOIN auth.users u ON u.id = p.id
  WHERE p.status = 'active'
    AND NOT public.is_super_admin(p.id)
    AND UPPER(BTRIM(COALESCE(r.code, p.role, ''))) NOT IN ('SUPER', 'SUPERADMIN', 'SUPER_ADMIN', 'SYSTEM ADMINISTRATOR')
    AND LOWER(BTRIM(COALESCE(p.full_name, ''))) <> 'system administrator'
    AND LOWER(BTRIM(COALESCE(u.email::TEXT, ''))) <> 'admin@stockflow.com'
    AND (
      (v_kind = 'checkout' AND (
        public.has_permission(p.id, 'checkouts.approve')
        OR public.is_checkout_delegate(p.id)
      ))
      OR
      (v_kind = 'withdrawal' AND (
        public.has_permission(p.id, 'withdrawals.approve')
        OR public.has_permission(p.id, 'inventory.approve')
      ))
    )
  ORDER BY
    CASE UPPER(BTRIM(COALESCE(r.code, p.role, '')))
      WHEN 'SUPERVISOR' THEN 0
      WHEN 'APPROVER' THEN 0
      WHEN 'MANAGER' THEN 0
      WHEN 'ADMIN' THEN 1
      WHEN 'ADMINISTRATOR' THEN 1
      ELSE 2
    END,
    LOWER(COALESCE(p.full_name, ''));
END;
$$;

REVOKE ALL ON FUNCTION public.get_pending_approval_approvers(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_pending_approval_approvers(TEXT) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
