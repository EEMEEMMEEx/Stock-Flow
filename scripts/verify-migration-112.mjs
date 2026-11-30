import { readFileSync } from 'node:fs';
import path from 'node:path';

const MIGRATION_PATH = path.resolve(
  'supabase/migrations/112_stock_in_workflow_attachments_and_approval.sql'
);
const sql = readFileSync(MIGRATION_PATH, 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
const check = (label, pass, detail = '') => {
  if (!pass) failures += 1;
  console.log((pass ? '[PASS] ' : '[FAIL] ') + label + (detail ? ' :: ' + detail : ''));
};

check(
  'runs inside BEGIN/COMMIT + schema reload',
  /^BEGIN;$/m.test(sql) && /^COMMIT;$/m.test(sql) && /NOTIFY pgrst, 'reload schema';/.test(sql)
);
check(
  'adds status, attachment_urls, approved_by, approved_at, rejection_reason columns with safe defaults',
  /ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'completed'/.test(sql) &&
    /ADD COLUMN IF NOT EXISTS attachment_urls JSONB NOT NULL DEFAULT '\[\]'::jsonb/.test(sql) &&
    /ADD COLUMN IF NOT EXISTS approved_by UUID/.test(sql) &&
    /ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ/.test(sql) &&
    /ADD COLUMN IF NOT EXISTS rejection_reason TEXT/.test(sql)
);
check(
  'enforces stock_in_orders_status_check constraint',
  /CHECK \(status IN \('draft', 'pending_approval', 'completed', 'rejected'\)\)/.test(sql)
);
check(
  'drops 6-arg process_stock_in overload before creating 8-arg signature',
  /DROP FUNCTION IF EXISTS public\.process_stock_in\(UUID, TEXT, TEXT, TEXT, JSONB, TEXT\);/.test(sql) &&
    /CREATE OR REPLACE FUNCTION public\.process_stock_in\([\s\S]*p_status TEXT DEFAULT 'completed'[\s\S]*p_attachment_urls JSONB DEFAULT '\[\]'::jsonb/.test(sql)
);
check(
  'only posts stock_transactions in process_stock_in when v_status = completed',
  /IF v_status = 'completed' THEN[\s\S]*INSERT INTO public\.stock_transactions/.test(sql)
);
check(
  'defines submit_stock_in_for_approval, approve_stock_in_order, and reject_stock_in_order with SECURITY DEFINER',
  /CREATE OR REPLACE FUNCTION public\.submit_stock_in_for_approval\(p_order_id UUID\)/.test(sql) &&
    /CREATE OR REPLACE FUNCTION public\.approve_stock_in_order\(p_order_id UUID\)/.test(sql) &&
    /CREATE OR REPLACE FUNCTION public\.reject_stock_in_order\(/.test(sql) &&
    (sql.match(/SET search_path = public, auth/g) || []).length >= 5
);
check(
  'approve_stock_in_order locks row FOR UPDATE and prevents double-posting stock_transactions',
  /FROM public\.stock_in_orders[\s\S]*WHERE id = p_order_id[\s\S]*FOR UPDATE;/.test(sql) &&
    /Ledger integrity guard: Transactions already posted/.test(sql)
);
check(
  'revokes PUBLIC/anon on all new and updated RPCs',
  /REVOKE ALL ON FUNCTION public\.process_stock_in\(UUID, TEXT, TEXT, TEXT, JSONB, TEXT, TEXT, JSONB\) FROM PUBLIC, anon;/.test(sql) &&
    /REVOKE ALL ON FUNCTION public\.submit_stock_in_for_approval\(UUID\) FROM PUBLIC, anon;/.test(sql) &&
    /REVOKE ALL ON FUNCTION public\.approve_stock_in_order\(UUID\) FROM PUBLIC, anon;/.test(sql) &&
    /REVOKE ALL ON FUNCTION public\.reject_stock_in_order\(UUID, TEXT\) FROM PUBLIC, anon;/.test(sql) &&
    /REVOKE ALL ON FUNCTION public\.search_stock_in_orders\(TEXT, UUID, INT, INT, TEXT\) FROM PUBLIC, anon;/.test(sql)
);

if (failures > 0) {
  console.error(`[FAIL] Migration 112 verification failed (${failures} checks)`);
  process.exit(1);
}
console.log('[PASS] Migration 112 verification passed');
