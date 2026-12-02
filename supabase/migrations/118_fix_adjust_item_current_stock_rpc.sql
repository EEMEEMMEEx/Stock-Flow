-- =============================================================================
-- Migration 118: Fix adjust_item_current_stock RPC (Decrease Ledger & Locking)
-- =============================================================================
-- Why:
--   1. Migration 86 rewrote `public.adjust_item_current_stock` with three
--      breaking bugs on the stock-decrease branch (`v_diff < 0`):
--      - Inserted into non-existent `withdrawal_orders.order_number`
--      - Inserted into non-existent `withdrawal_items.notes` while omitting
--        NOT NULL `withdrawal_items.project_id`
--      - Inserted `transaction_type = 'ADJUSTMENT_OUT'`, which violates
--        `stock_transactions_transaction_type_check` and is ignored by
--        `public.stock_balance` (counts only `'stock_out'`, `'checkout_out'`,
--        `'transfer_out'`, `'OUT'`, `'CHECKOUT'`).
--   2. Every decrease RPC call rolled back, triggering a broken client fallback
--      in `Items.jsx` that swallowed RLS errors on `stock_transactions` while
--      writing phantom rows to `stock_adjustment_logs`.
--   3. Fix `public.adjust_item_current_stock` atomically:
--      - Lock `public.items` row (`FOR UPDATE`) before reading `stock_balance`
--      - On increase (`v_diff > 0`): insert `stock_in_orders` (`completed`),
--        `stock_in_items`, and `stock_transactions` (`'stock_in'`)
--      - On decrease (`v_diff < 0`): insert `stock_transactions` (`'stock_out'`)
--        directly without fabricating `withdrawal_orders` / `withdrawal_items`
--      - Verify post-adjustment `public.stock_balance` equals `p_new_quantity`
--        inside the same transaction so silent drift is impossible.
--
-- Reversibility:
--   Re-run `public.adjust_item_current_stock` from
--   `supabase/migrations/86_remediate_supabase_security_linter_warnings.sql`.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.adjust_item_current_stock(
  p_item_id UUID,
  p_project_id UUID,
  p_new_quantity INTEGER,
  p_reason TEXT,
  p_actor_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_caller_role TEXT;
  v_setting_val JSONB;
  v_allow_editing BOOLEAN := false;
  v_reason TEXT;
  v_item_name TEXT;
  v_item_sku TEXT;
  v_item_unit TEXT;
  v_project_name TEXT;
  v_project_loc TEXT;
  v_project_display TEXT;
  v_current_balance INTEGER;
  v_verified_balance INTEGER;
  v_diff INTEGER;
  v_abs_diff INTEGER;
  v_order_id UUID;
  v_log_id UUID;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.';
  END IF;

  IF p_actor_id IS NOT NULL AND p_actor_id <> v_caller_id THEN
    RAISE EXCEPTION 'Actor ID mismatch.';
  END IF;

  SELECT value INTO v_setting_val
  FROM public.system_settings
  WHERE key = 'allow_direct_stock_adjustment';

  IF v_setting_val IS NOT NULL THEN
    v_allow_editing := (v_setting_val::text = 'true' OR v_setting_val = '"true"'::jsonb);
  END IF;

  IF NOT v_allow_editing THEN
    RAISE EXCEPTION 'ระบบถูกปิดการแก้ไขยอดสต็อกคงเหลือปัจจุบัน กรุณาเปิดใช้งานในการตั้งค่าระบบ (Settings) ก่อนทำรายการ';
  END IF;

  SELECT role INTO v_caller_role
  FROM public.profiles
  WHERE id = v_caller_id;

  IF NOT (
    public.is_super_admin(v_caller_id)
    OR LOWER(COALESCE(v_caller_role, '')) = 'admin'
    OR public.has_permission(v_caller_id, 'items.adjust_stock')
    OR public.has_permission(v_caller_id, 'items.update')
  ) THEN
    RAISE EXCEPTION 'Unauthorized: คุณไม่มีสิทธิ์ปรับยอดสต็อกคงเหลือ (ต้องการสิทธิ์ items.adjust_stock)';
  END IF;

  IF p_item_id IS NULL THEN
    RAISE EXCEPTION 'กรุณาระบุรายการวัสดุ (Item ID)';
  END IF;

  IF p_project_id IS NULL THEN
    RAISE EXCEPTION 'กรุณาระบุโครงการ/คลังสินค้า (Project ID)';
  END IF;

  IF p_new_quantity IS NULL OR p_new_quantity < 0 THEN
    RAISE EXCEPTION 'จำนวนสต็อกใหม่ต้องเป็นตัวเลขที่ไม่ติดลบ (>= 0)';
  END IF;

  v_reason := BTRIM(COALESCE(p_reason, ''));
  IF v_reason = '' THEN
    RAISE EXCEPTION 'กรุณาระบุเหตุผลในการปรับปรุงยอดสต็อก (Reason is required)';
  END IF;

  -- Lock base item row to serialize concurrent mutations; stock_balance is a GROUP BY view.
  SELECT name, sku, unit
  INTO v_item_name, v_item_sku, v_item_unit
  FROM public.items
  WHERE id = p_item_id
  FOR UPDATE;

  IF v_item_name IS NULL THEN
    RAISE EXCEPTION 'ไม่พบข้อมูลรายการวัสดุในระบบ (ID: %)', p_item_id;
  END IF;

  v_item_unit := COALESCE(NULLIF(BTRIM(v_item_unit), ''), 'ชิ้น');

  SELECT name, location
  INTO v_project_name, v_project_loc
  FROM public.projects
  WHERE id = p_project_id AND status = 'active';

  IF v_project_name IS NULL THEN
    RAISE EXCEPTION 'ไม่พบข้อมูลโครงการ/คลังสินค้า หรือโครงการไม่ได้อยู่ในสถานะ active (ID: %)', p_project_id;
  END IF;

  v_project_display := v_project_name || CASE
    WHEN NULLIF(BTRIM(v_project_loc), '') IS NOT NULL THEN ' (' || BTRIM(v_project_loc) || ')'
    ELSE ''
  END;

  SELECT COALESCE(balance, 0)::INTEGER
  INTO v_current_balance
  FROM public.stock_balance
  WHERE item_id = p_item_id AND project_id = p_project_id;

  v_current_balance := COALESCE(v_current_balance, 0);
  v_diff := p_new_quantity - v_current_balance;

  IF v_diff = 0 THEN
    RETURN jsonb_build_object(
      'success', true,
      'changed', false,
      'message', 'ยอดสต็อกคงเหลือเท่าเดิม ไม่มีการเปลี่ยนแปลง',
      'item_id', p_item_id,
      'item_name', v_item_name,
      'project_id', p_project_id,
      'previous_quantity', v_current_balance,
      'new_quantity', p_new_quantity,
      'difference', 0
    );
  END IF;

  v_abs_diff := ABS(v_diff);

  INSERT INTO public.stock_adjustment_logs (
    item_id,
    project_id,
    previous_quantity,
    new_quantity,
    difference,
    reason,
    created_by
  ) VALUES (
    p_item_id,
    p_project_id,
    v_current_balance,
    p_new_quantity,
    v_diff,
    v_reason,
    v_caller_id
  ) RETURNING id INTO v_log_id;

  IF v_diff > 0 THEN
    INSERT INTO public.stock_in_orders (
      project_id,
      supplier,
      po_number,
      received_date,
      notes,
      created_by,
      status,
      approved_by,
      approved_at
    ) VALUES (
      p_project_id,
      'System Inventory Adjustment',
      'ADJ-' || TO_CHAR(NOW(), 'YYYYMMDD-HH24MISS'),
      CURRENT_DATE,
      'ปรับยอดสต็อกคงเหลือเพิ่ม (+' || v_abs_diff || ' ' || v_item_unit || ') | เหตุผล: ' || v_reason,
      v_caller_id,
      'completed',
      v_caller_id,
      NOW()
    ) RETURNING id INTO v_order_id;

    INSERT INTO public.stock_in_items (
      order_id,
      item_id,
      quantity,
      notes
    ) VALUES (
      v_order_id,
      p_item_id,
      v_abs_diff,
      'ปรับยอดเพิ่มจาก ' || v_current_balance || ' เป็น ' || p_new_quantity || ' | เหตุผล: ' || v_reason
    );

    INSERT INTO public.stock_transactions (
      project_id,
      item_id,
      transaction_type,
      quantity,
      reference_id,
      reference_type,
      created_by,
      notes
    ) VALUES (
      p_project_id,
      p_item_id,
      'stock_in',
      v_abs_diff,
      v_log_id,
      'stock_adjustment',
      v_caller_id,
      'ปรับยอดสต็อกคงเหลือเพิ่ม (+' || v_abs_diff || ' ' || v_item_unit || ') | เหตุผล: ' || v_reason
    );
  ELSE
    INSERT INTO public.stock_transactions (
      project_id,
      item_id,
      transaction_type,
      quantity,
      reference_id,
      reference_type,
      created_by,
      notes
    ) VALUES (
      p_project_id,
      p_item_id,
      'stock_out',
      v_abs_diff,
      v_log_id,
      'stock_adjustment',
      v_caller_id,
      'ปรับยอดสต็อกคงเหลือลดลง (-' || v_abs_diff || ' ' || v_item_unit || ') | เหตุผล: ' || v_reason
    );
  END IF;

  SELECT COALESCE(balance, 0)::INTEGER
  INTO v_verified_balance
  FROM public.stock_balance
  WHERE item_id = p_item_id AND project_id = p_project_id;

  IF COALESCE(v_verified_balance, 0) <> p_new_quantity THEN
    RAISE EXCEPTION 'Stock adjustment integrity check failed: expected %, got %',
      p_new_quantity, COALESCE(v_verified_balance, 0);
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, details)
  VALUES (
    v_caller_id,
    'STOCK_DIRECT_ADJUSTMENT',
    jsonb_build_object(
      'item_id', p_item_id,
      'item_name', v_item_name,
      'sku', v_item_sku,
      'unit', v_item_unit,
      'project_id', p_project_id,
      'project_name', v_project_display,
      'previous_quantity', v_current_balance,
      'new_quantity', p_new_quantity,
      'difference', v_diff,
      'reason', v_reason,
      'adjustment_log_id', v_log_id,
      'reference_order_id', v_order_id,
      'timestamp', NOW()
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'changed', true,
    'message', 'ปรับยอดสต็อก ' || v_item_name || ' จาก ' || v_current_balance || ' เป็น ' || p_new_quantity || ' ' || v_item_unit || ' (' || (CASE WHEN v_diff > 0 THEN '+' || v_diff ELSE '' || v_diff END) || ') สำเร็จ',
    'item_id', p_item_id,
    'item_name', v_item_name,
    'sku', v_item_sku,
    'unit', v_item_unit,
    'project_id', p_project_id,
    'project_name', v_project_display,
    'previous_quantity', v_current_balance,
    'new_quantity', p_new_quantity,
    'difference', v_diff,
    'log_id', v_log_id
  );
END;
$$;

DROP FUNCTION IF EXISTS public.adjust_item_current_stock(UUID, UUID, NUMERIC, TEXT, UUID);
REVOKE ALL ON FUNCTION public.adjust_item_current_stock(UUID, UUID, INTEGER, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.adjust_item_current_stock(UUID, UUID, INTEGER, TEXT, UUID) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
