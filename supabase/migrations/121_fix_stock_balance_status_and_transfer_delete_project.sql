-- ==============================================================================
-- Migration 121: Fix stock_balance Approval Status Filter &
--                Restore transfer_and_delete_project RPC
-- ==============================================================================
-- Root causes:
--   1. Migration 112 added stock_in_orders.status ('draft', 'pending_approval',
--      'completed', 'rejected') so unapproved stock-in orders must not affect
--      inventory, but public.stock_balance (last updated in Migration 84) still
--      aggregated all stock_in_orders regardless of status.
--   2. Migration 86 overwrote public.transfer_and_delete_project with a stub
--      referencing nonexistent legacy table public.pos_orders and omitting
--      stock_in_orders, checkout_orders, withdrawal_items, and
--      stock_in_item_serials reassignment.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Authoritative stock_balance view: include only completed stock_in_orders
-- ------------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.stock_balance AS
SELECT
  sio.project_id,
  sii.item_id,
  i.name AS item_name,
  i.unit,
  p.name AS project_name,
  COALESCE(SUM(sii.quantity), 0) AS total_in,
  COALESCE((
    SELECT SUM(CASE
        WHEN st.transaction_type IN ('stock_out', 'checkout_out', 'transfer_out', 'OUT', 'CHECKOUT') THEN st.quantity
        WHEN st.transaction_type IN ('return_in', 'RETURN') THEN -st.quantity
        ELSE 0 END)
    FROM public.stock_transactions st
    WHERE st.project_id = sio.project_id
      AND st.item_id = sii.item_id
  ), 0) AS total_out,
  COALESCE(SUM(sii.quantity), 0) - COALESCE((
    SELECT SUM(CASE
        WHEN st.transaction_type IN ('stock_out', 'checkout_out', 'transfer_out', 'OUT', 'CHECKOUT') THEN st.quantity
        WHEN st.transaction_type IN ('return_in', 'RETURN') THEN -st.quantity
        ELSE 0 END)
    FROM public.stock_transactions st
    WHERE st.project_id = sio.project_id
      AND st.item_id = sii.item_id
  ), 0) AS balance
FROM public.stock_in_items sii
JOIN public.stock_in_orders sio ON sio.id = sii.order_id
JOIN public.items i ON i.id = sii.item_id
JOIN public.projects p ON p.id = sio.project_id
WHERE COALESCE(sio.status, 'completed') = 'completed'
GROUP BY sio.project_id, sii.item_id, i.name, i.unit, p.name;

-- ------------------------------------------------------------------------------
-- 2. Atomic transfer_and_delete_project RPC
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transfer_and_delete_project(
  p_source_project_ids UUID[],
  p_dest_project_id UUID DEFAULT NULL,
  p_actor_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_source_id UUID;
  v_source_name TEXT;
  v_dest_project RECORD;
  v_stock_record RECORD;
  v_active_checkouts INTEGER := 0;
  v_items_transferred INTEGER := 0;
  v_total_units_transferred NUMERIC := 0;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.';
  END IF;

  IF NOT (
    public.is_super_admin(v_actor)
    OR public.has_permission(v_actor, 'projects.delete')
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Requires projects.delete permission or super admin.';
  END IF;

  IF p_actor_id IS NOT NULL AND p_actor_id <> v_actor AND NOT public.is_super_admin(v_actor) THEN
    RAISE EXCEPTION 'Actor ID mismatch.';
  END IF;

  IF p_source_project_ids IS NULL OR COALESCE(array_length(p_source_project_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'กรุณาระบุโครงการที่ต้องการลบอย่างน้อย 1 รายการ';
  END IF;

  IF p_dest_project_id IS NOT NULL THEN
    IF p_dest_project_id = ANY(p_source_project_ids) THEN
      RAISE EXCEPTION 'คลังปลายทางต้องไม่ซ้ำกับโครงการที่กำลังจะลบ';
    END IF;

    SELECT * INTO v_dest_project
    FROM public.projects
    WHERE id = p_dest_project_id AND status = 'active'
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'ไม่พบคลัง/โครงการปลายทาง หรือไม่ได้อยู่ในสถานะใช้งาน';
    END IF;
  END IF;

  FOREACH v_source_id IN ARRAY p_source_project_ids LOOP
    SELECT name INTO v_source_name
    FROM public.projects
    WHERE id = v_source_id
    FOR UPDATE;

    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    -- Lock affected item master rows in deterministic order (per-item mutex).
    PERFORM 1
    FROM public.items i
    WHERE i.id IN (
      SELECT sb.item_id
      FROM public.stock_balance sb
      WHERE sb.project_id = v_source_id AND sb.balance > 0
    )
    ORDER BY i.id
    FOR UPDATE;

    FOR v_stock_record IN (
      SELECT item_id, balance, item_name
      FROM public.stock_balance
      WHERE project_id = v_source_id AND balance > 0
    ) LOOP
      IF p_dest_project_id IS NULL THEN
        RAISE EXCEPTION 'โครงการ "%" ยังมียอดคงเหลือ "%" จำนวน % หน่วย กรุณาเลือกคลังปลายทางเพื่อโอนย้ายก่อนลบ',
          v_source_name, v_stock_record.item_name, v_stock_record.balance;
      END IF;

      v_items_transferred := v_items_transferred + 1;
      v_total_units_transferred := v_total_units_transferred + v_stock_record.balance;
    END LOOP;

    IF p_dest_project_id IS NOT NULL THEN
      -- Reassign all inventory, ledger, serial, withdrawal, and checkout records
      -- to the destination project so stock_balance and history stay intact.
      UPDATE public.stock_in_orders SET project_id = p_dest_project_id WHERE project_id = v_source_id;
      UPDATE public.stock_transactions SET project_id = p_dest_project_id WHERE project_id = v_source_id;
      UPDATE public.withdrawal_orders SET project_id = p_dest_project_id WHERE project_id = v_source_id;

      IF to_regclass('public.withdrawal_items') IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'withdrawal_items' AND column_name = 'project_id'
         ) THEN
        UPDATE public.withdrawal_items SET project_id = p_dest_project_id WHERE project_id = v_source_id;
      END IF;

      IF to_regclass('public.stock_in_item_serials') IS NOT NULL THEN
        UPDATE public.stock_in_item_serials SET project_id = p_dest_project_id WHERE project_id = v_source_id;
      END IF;

      IF to_regclass('public.checkout_orders') IS NOT NULL THEN
        UPDATE public.checkout_orders SET project_id = p_dest_project_id WHERE project_id = v_source_id;
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'checkout_orders' AND column_name = 'destination_project_id'
        ) THEN
          UPDATE public.checkout_orders SET destination_project_id = p_dest_project_id WHERE destination_project_id = v_source_id;
        END IF;
      END IF;

      IF to_regclass('public.stock_adjustment_logs') IS NOT NULL THEN
        UPDATE public.stock_adjustment_logs SET project_id = p_dest_project_id WHERE project_id = v_source_id;
      END IF;

      IF to_regclass('public.user_notifications') IS NOT NULL THEN
        UPDATE public.user_notifications SET project_id = p_dest_project_id WHERE project_id = v_source_id;
      END IF;

      IF to_regclass('public.caim_webhook_events') IS NOT NULL THEN
        UPDATE public.caim_webhook_events SET project_id = p_dest_project_id WHERE project_id = v_source_id;
      END IF;
    ELSE
      -- No destination project: ensure no active/pending checkouts remain.
      IF to_regclass('public.checkout_orders') IS NOT NULL THEN
        SELECT COUNT(*) INTO v_active_checkouts
        FROM public.checkout_orders
        WHERE project_id = v_source_id
          AND status IN ('pending', 'active', 'overdue');

        IF v_active_checkouts > 0 THEN
          RAISE EXCEPTION 'โครงการ "%" ยังมีรายการยืม-คืนค้างอยู่ % รายการ กรุณาเลือกคลังปลายทางหรือปิดรายการก่อนลบ',
            v_source_name, v_active_checkouts;
        END IF;

        DELETE FROM public.checkout_orders WHERE project_id = v_source_id;
      END IF;

      DELETE FROM public.stock_transactions WHERE project_id = v_source_id;

      IF to_regclass('public.withdrawal_items') IS NOT NULL
         AND EXISTS (
           SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'withdrawal_items' AND column_name = 'project_id'
         ) THEN
        DELETE FROM public.withdrawal_items WHERE project_id = v_source_id;
      END IF;

      DELETE FROM public.withdrawal_orders WHERE project_id = v_source_id;
      DELETE FROM public.stock_in_orders WHERE project_id = v_source_id;
    END IF;

    IF to_regclass('public.user_project_assignments') IS NOT NULL THEN
      DELETE FROM public.user_project_assignments WHERE project_id = v_source_id;
    END IF;

    IF to_regclass('public.user_projects') IS NOT NULL THEN
      DELETE FROM public.user_projects WHERE project_id = v_source_id;
    END IF;

    IF to_regclass('public.stock_in_approvers') IS NOT NULL THEN
      DELETE FROM public.stock_in_approvers WHERE project_id = v_source_id;
    END IF;

    DELETE FROM public.projects WHERE id = v_source_id;
  END LOOP;

  RETURN jsonb_build_object(
    'success', true,
    'items_transferred', v_items_transferred,
    'units_transferred', v_total_units_transferred,
    'message', 'ลบโครงการและโอนย้ายสต็อกเรียบร้อยแล้ว'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.transfer_and_delete_project(UUID[], UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_and_delete_project(UUID[], UUID, UUID) TO authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
