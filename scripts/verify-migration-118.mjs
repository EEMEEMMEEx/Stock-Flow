import { readFileSync } from 'node:fs';
import path from 'node:path';

const MIGRATION_PATH = path.resolve(
  'supabase/migrations/118_fix_adjust_item_current_stock_rpc.sql'
);
const sql = readFileSync(MIGRATION_PATH, 'utf8').replace(/\r\n/g, '\n');
const sqlBody = sql.replace(/--[^\n]*/g, '');

let failures = 0;
const check = (label, pass, detail = '') => {
  if (!pass) failures += 1;
  console.log((pass ? '[PASS] ' : '[FAIL] ') + label + (detail ? ' :: ' + detail : ''));
};

check(
  'runs inside BEGIN/COMMIT + PostgREST schema reload',
  /^BEGIN;$/m.test(sql) && /^COMMIT;$/m.test(sql) && /NOTIFY pgrst, 'reload schema';/.test(sql)
);

check(
  'preserves 5-arg signature with SECURITY DEFINER and locked search_path',
  /CREATE OR REPLACE FUNCTION public\.adjust_item_current_stock\(\s*p_item_id UUID,\s*p_project_id UUID,\s*p_new_quantity INTEGER,\s*p_reason TEXT,\s*p_actor_id UUID DEFAULT NULL\s*\)/.test(sql) &&
    /SECURITY DEFINER/.test(sql) &&
    /SET search_path = public, auth, pg_temp/.test(sql)
);

check(
  'enforces authenticated caller and actor match without unauthenticated fallback',
  /v_caller_id UUID := auth\.uid\(\);/.test(sql) &&
    /IF v_caller_id IS NULL THEN/.test(sql) &&
    /IF p_actor_id IS NOT NULL AND p_actor_id <> v_caller_id THEN/.test(sql)
);

check(
  'locks public.items base row with FOR UPDATE instead of locking stock_balance view',
  /FROM public\.items\s+WHERE id = p_item_id\s+FOR UPDATE;/.test(sql) &&
    !/FROM public\.stock_balance[\s\S]{0,120}FOR UPDATE/.test(sql)
);

check(
  'removes broken withdrawal_orders/withdrawal_items inserts and invalid ADJUSTMENT_OUT type',
  !/INSERT INTO public\.withdrawal_orders/.test(sqlBody) &&
    !/INSERT INTO public\.withdrawal_items/.test(sqlBody) &&
    !/'ADJUSTMENT_OUT'/.test(sqlBody)
);

check(
  'uses valid stock_out ledger type for decreases and stock_in + stock_in_orders/items for increases',
  /'stock_out'/.test(sql) &&
    /'stock_in'/.test(sql) &&
    /INSERT INTO public\.stock_in_orders/.test(sql) &&
    /INSERT INTO public\.stock_in_items/.test(sql) &&
    /'stock_adjustment'/.test(sql)
);

check(
  'performs in-transaction post-adjustment stock_balance integrity verification',
  /Stock adjustment integrity check failed/.test(sql) &&
    /IF COALESCE\(v_verified_balance, 0\) <> p_new_quantity THEN/.test(sql)
);

check(
  'revokes PUBLIC/anon and grants authenticated/service_role',
  /REVOKE ALL ON FUNCTION public\.adjust_item_current_stock\(UUID, UUID, INTEGER, TEXT, UUID\) FROM PUBLIC, anon;/.test(sql) &&
    /GRANT EXECUTE ON FUNCTION public\.adjust_item_current_stock\(UUID, UUID, INTEGER, TEXT, UUID\) TO authenticated, service_role;/.test(sql)
);

if (failures > 0) {
  console.error(`[FAIL] Migration 118 verification failed (${failures} checks)`);
  process.exit(1);
}
console.log('[PASS] Migration 118 verification passed');
