import { readFileSync } from 'node:fs';
import path from 'node:path';

const MIGRATION_PATH = path.resolve(
  'supabase/migrations/111_harden_process_stock_in_atomic_idempotent.sql'
);
const STOCK_IN_PAGE_PATH = path.resolve('src/pages/StockIn.jsx');
const STOCK_IN_SUBMISSION_PATH = path.resolve('src/lib/stockInSubmission.js');

const sql = readFileSync(MIGRATION_PATH, 'utf8').replace(/\r\n/g, '\n');
const stockInPage = readFileSync(STOCK_IN_PAGE_PATH, 'utf8').replace(/\r\n/g, '\n');
const stockInSubmission = readFileSync(STOCK_IN_SUBMISSION_PATH, 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
const check = (label, pass, detail = '') => {
  if (!pass) failures += 1;
  console.log((pass ? '[PASS] ' : '[FAIL] ') + label + (detail ? ' :: ' + detail : ''));
};

// 1. Transaction & security contract
check(
  'runs inside BEGIN/COMMIT + schema reload',
  /^BEGIN;$/m.test(sql) && /^COMMIT;$/m.test(sql) && /NOTIFY pgrst, 'reload schema';/.test(sql)
);
check(
  'uses SECURITY DEFINER with pinned search_path',
  /SECURITY DEFINER/.test(sql) && /SET search_path = public, auth, pg_temp/.test(sql)
);
check(
  'checks auth.uid() and stock_in.create / is_super_admin permission',
  /v_user_id := auth\.uid\(\);/.test(sql) &&
    /public\.has_permission\(v_user_id, 'stock_in\.create'\) OR public\.is_super_admin\(v_user_id\)/.test(sql)
);
check(
  'drops legacy 5-arg overload and revokes PUBLIC/anon before granting authenticated/service_role',
  /DROP FUNCTION IF EXISTS public\.process_stock_in\(UUID, TEXT, TEXT, TEXT, JSONB\);/.test(sql) &&
    /REVOKE ALL ON FUNCTION public\.process_stock_in\(UUID, TEXT, TEXT, TEXT, JSONB, TEXT\) FROM PUBLIC, anon;/.test(sql) &&
    /GRANT EXECUTE ON FUNCTION public\.process_stock_in\(UUID, TEXT, TEXT, TEXT, JSONB, TEXT\) TO authenticated, service_role;/.test(sql)
);

// 2. Idempotency & duplicate PO guard
check(
  'adds idempotency_key column with partial unique index',
  /ADD COLUMN IF NOT EXISTS idempotency_key TEXT;/.test(sql) &&
    /CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_in_orders_idempotency_key_unique/.test(sql) &&
    /WHERE idempotency_key IS NOT NULL;/.test(sql)
);
check(
  'serializes idempotency replay and duplicate PO checks with pg_advisory_xact_lock',
  /pg_advisory_xact_lock\(hashtext\('stock_in_idem:' \|\| v_idempotency_key\)\)/.test(sql) &&
    /pg_advisory_xact_lock\(hashtext\('stock_in_po:' \|\| p_project_id::text \|\| ':' \|\| LOWER\(v_po_number\)\)\)/.test(sql)
);
check(
  'returns idempotent replay payload with duplicate: true without re-inserting',
  /'duplicate', true/.test(sql) && /'order_id', v_existing_order\.id/.test(sql)
);
check(
  'raises 23505 on duplicate PO number in same warehouse',
  /Duplicate PO number: "%" already exists in this warehouse/.test(sql) && /USING ERRCODE = '23505';/.test(sql)
);

// 3. Atomic server-side items resolution & Migration 110 compatibility
check(
  'handles concurrent unique_violation on item insert inside transaction',
  /WHEN unique_violation THEN/.test(sql) && /INSERT INTO public\.items/.test(sql)
);
check(
  'guards placeholder item names and units (Migration 110 invariant)',
  /\^\[\\s\\-–—_\.\/\?\]\+\$/.test(sql) && /v_unit := 'ชิ้น';/.test(sql)
);
check(
  'writes canonical stock_in_items and stock_transactions columns',
  /INSERT INTO public\.stock_in_items/.test(sql) &&
    /INSERT INTO public\.stock_transactions/.test(sql) &&
    /'stock_in'/.test(sql) &&
    /'stock_in_order'/.test(sql)
);

// 4. Frontend guard: zero client-side item mutation or direct fallback insert in StockIn.jsx
check(
  'StockIn.jsx has NO client-side items insert/update loop',
  !/\.from\(['"]items['"]\)\s*\.\s*(insert|update)\(/.test(stockInPage)
);
check(
  'StockIn.jsx has NO client-side direct fallback insert into stock_in_orders/stock_in_items/stock_transactions',
  !/\.from\(['"]stock_in_orders['"]\)\s*\.\s*insert\(/.test(stockInPage) &&
    !/\.from\(['"]stock_in_items['"]\)\s*\.\s*insert\(/.test(stockInPage) &&
    !/\.from\(['"]stock_transactions['"]\)\s*\.\s*insert\(/.test(stockInPage)
);
check(
  'StockIn.jsx delegates submission via submitStockInViaRpc with idempotencyKey',
  /submitStockInViaRpc\(/.test(stockInPage) && /idempotencyKey/.test(stockInPage)
);
check(
  'stockInSubmission.js invokes process_stock_in RPC with p_idempotency_key and no table fallback',
  /rpc\(['"]process_stock_in['"]/.test(stockInSubmission) &&
    /p_idempotency_key/.test(stockInSubmission) &&
    !/\.from\(/.test(stockInSubmission)
);

if (failures > 0) {
  console.error(`[FAIL] Migration 111 verification failed (${failures} checks)`);
  process.exit(1);
}

console.log('[PASS] Migration 111 & StockIn atomic submission verification passed');
