-- ==============================================================================
-- Migration 120: Restore Canonical Warehouse Transfer RPC (process_item_transfer)
-- ==============================================================================
-- Root cause:
--   Migrations 86 and 88 accidentally replaced public.process_item_transfer with
--   a minimal stub that inserted two stock_transactions rows with
--   transaction_type = 'TRANSFER' (-qty / +qty) and omitted destination
--   stock_in_orders / stock_in_items creation, balance checks, and locking.
--   Because public.stock_balance sums stock_in_items for total_in and only
--   counts ('stock_out', 'checkout_out', 'transfer_out', 'OUT', 'CHECKOUT')
--   for total_out, 'TRANSFER' rows are ignored and stock never moves.
--
-- Fix:
--   Restore the canonical implementation from 20260910120000 while preserving
--   all RBAC, actor-id, and EXECUTE grant hardenings from migrations 86/88/20260922,
--   explicitly setting stock_in_orders.status = 'completed', fixing NULL balance
--   comparison via COALESCE, and linking stock_transactions.reference_id to the
--   created transfer stock_in_orders.id.
-- ==============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.process_item_transfer(UUID, UUID, UUID, INTEGER, TEXT, UUID) CASCADE;
DROP FUNCTION IF EXISTS public.process_item_transfer(UUID, UUID, UUID, NUMERIC, TEXT, UUID) CASCADE;
DROP FUNCTION IF EXISTS public.process_item_transfer(UUID, UUID, UUID, NUMERIC, TEXT) CASCADE;
DROP FUNCTION IF EXISTS public.process_item_transfer(JSONB) CASCADE;

CREATE OR REPLACE FUNCTION public.process_item_transfer(
  p_source_project_id UUID,
  p_dest_project_id UUID,
  p_item_id UUID,
  p_quantity NUMERIC,
  p_notes TEXT DEFAULT NULL,
  p_actor_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_item RECORD;
  v_source_project RECORD;
  v_dest_project RECORD;
  v_source_balance NUMERIC := 0;
  v_transfer_order_id UUID;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized: User is not authenticated.';
  END IF;

  IF p_actor_id IS NOT NULL AND p_actor_id <> v_caller_id AND NOT public.is_super_admin(v_caller_id) THEN
    RAISE EXCEPTION 'Actor ID mismatch.';
  END IF;

  IF NOT (
    public.is_super_admin(v_caller_id)
    OR public.has_permission(v_caller_id, 'inventory.transfer')
    OR public.has_permission(v_caller_id, 'items.transfer')
    OR public.has_permission(v_caller_id, 'inventory.manage')
  ) THEN
    RAISE EXCEPTION 'Unauthorized: Requires inventory.transfer, items.transfer, or inventory.manage permission.';
  END IF;

  IF p_source_project_id IS NULL OR p_dest_project_id IS NULL THEN
    RAISE EXCEPTION 'กรุณาระบุคลังต้นทางและคลังปลายทางให้ครบถ้วน';
  END IF;

  IF p_source_project_id = p_dest_project_id THEN
    RAISE EXCEPTION 'คลังต้นทางและคลังปลายทางต้องไม่เป็นสถานที่เดียวกัน';
  END IF;

  IF p_item_id IS NULL OR p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'รายการวัสดุและจำนวนที่โอนต้องถูกต้อง';
  END IF;

  -- Per-item mutex on base table public.items (stock_balance is a GROUP BY view).
  SELECT * INTO v_item
  FROM public.items
  WHERE id = p_item_id
  FOR UPDATE;

  IF NOT FOUND OR NULLIF(BTRIM(v_item.name), '') IS NULL THEN
    RAISE EXCEPTION 'ไม่พบข้อมูลรายการวัสดุในระบบ (ID: %)', p_item_id;
  END IF;

  SELECT * INTO v_source_project
  FROM public.projects
  WHERE id = p_source_project_id AND status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบคลัง/โครงการต้นทาง หรือไม่ได้อยู่ในสถานะใช้งาน';
  END IF;

  SELECT * INTO v_dest_project
  FROM public.projects
  WHERE id = p_dest_project_id AND status = 'active';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ไม่พบคลัง/โครงการปลายทาง หรือไม่ได้อยู่ในสถานะใช้งาน';
  END IF;

  SELECT COALESCE(balance, 0) INTO v_source_balance
  FROM public.stock_balance
  WHERE project_id = p_source_project_id AND item_id = p_item_id;

  IF COALESCE(v_source_balance, 0) < p_quantity THEN
    RAISE EXCEPTION 'ยอดคงเหลือที่คลังต้นทางไม่เพียงพอ (คงเหลือ %, ต้องการโอน %)',
      COALESCE(v_source_balance, 0), p_quantity;
  END IF;

  -- Destination allocation using the same canonical item_id.
  INSERT INTO public.stock_in_orders (
    project_id, supplier, notes, received_date, created_by, status
  ) VALUES (
    p_dest_project_id,
    'Warehouse Transfer',
    'รับโอนจาก: ' || v_source_project.name || COALESCE(' | ' || NULLIF(BTRIM(p_notes), ''), ''),
    CURRENT_DATE,
    v_caller_id,
    'completed'
  ) RETURNING id INTO v_transfer_order_id;

  INSERT INTO public.stock_in_items (
    order_id, item_id, quantity, model, item_type,
    parent_id, parent_sku, seq_no, notes
  ) VALUES (
    v_transfer_order_id,
    v_item.id,
    p_quantity,
    v_item.model,
    v_item.item_type,
    v_item.parent_id,
    v_item.parent_sku,
    v_item.seq_no,
    'รับโอนจาก: ' || v_source_project.name
  );

  -- Outbound ledger entry (positive quantity; stock_balance deducts transfer_out).
  INSERT INTO public.stock_transactions (
    project_id, item_id, quantity, transaction_type,
    reference_type, reference_id, notes, created_by
  ) VALUES (
    p_source_project_id, p_item_id, p_quantity, 'transfer_out',
    'warehouse_transfer', v_transfer_order_id,
    'โอนย้ายไปยัง: ' || v_dest_project.name || COALESCE(' | ' || NULLIF(BTRIM(p_notes), ''), ''),
    v_caller_id
  );

  RETURN jsonb_build_object(
    'success', true,
    'item_id', v_item.id,
    'item_name', v_item.name,
    'item_type', v_item.item_type,
    'parent_id', v_item.parent_id,
    'parent_sku', v_item.parent_sku,
    'transferred_quantity', p_quantity,
    'source_project', v_source_project.name,
    'destination_project', v_dest_project.name,
    'transfer_order_id', v_transfer_order_id,
    'message', 'โอนย้าย ' || v_item.name || ' สำเร็จ'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.process_item_transfer(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
  RETURN public.process_item_transfer(
    (p_payload->>'source_project_id')::UUID,
    (p_payload->>'dest_project_id')::UUID,
    (p_payload->>'item_id')::UUID,
    (p_payload->>'quantity')::NUMERIC,
    p_payload->>'notes',
    NULLIF(p_payload->>'actor_id', '')::UUID
  );
END;
$$;

REVOKE ALL ON FUNCTION public.process_item_transfer(UUID, UUID, UUID, NUMERIC, TEXT, UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.process_item_transfer(JSONB) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.process_item_transfer(UUID, UUID, UUID, NUMERIC, TEXT, UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.process_item_transfer(JSONB) TO authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
