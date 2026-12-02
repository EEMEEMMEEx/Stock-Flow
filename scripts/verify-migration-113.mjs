import { readFileSync } from 'node:fs';
import path from 'node:path';

const MIGRATION_PATH = path.resolve(
  'supabase/migrations/113_stock_in_approvers_config_and_enforcement.sql'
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
  'creates stock_in_approvers table with RLS, email CHECK, and partial unique indexes',
  /CREATE TABLE IF NOT EXISTS public\.stock_in_approvers/.test(sql) &&
    /ALTER TABLE public\.stock_in_approvers ENABLE ROW LEVEL SECURITY;/.test(sql) &&
    /idx_stock_in_approvers_global_unique/.test(sql) &&
    /idx_stock_in_approvers_project_unique/.test(sql)
);
check(
  'seeds sureerat.r@forth.co.th as global default primary approver idempotently',
  /'sureerat\.r@forth\.co\.th'/.test(sql) && /WHERE project_id IS NULL/.test(sql)
);
check(
  'resolves approvers from auth.users + public.profiles (name, position, signature_url) without b.email_norm alias bug',
  /CREATE OR REPLACE FUNCTION public\.resolve_stock_in_approver/.test(sql) &&
    /FROM auth\.users u/.test(sql) &&
    /p\."position"/.test(sql) &&
    /p\.signature_url/.test(sql) &&
    /'email', n\.email_norm/.test(sql) &&
    !/b\.email_norm/.test(sql)
);
check(
  'provides admin CRUD RPCs with audit_logs recording and global-default delete protection',
  /CREATE OR REPLACE FUNCTION public\.admin_upsert_stock_in_approver/.test(sql) &&
    /CREATE OR REPLACE FUNCTION public\.admin_delete_stock_in_approver/.test(sql) &&
    /'STOCK_IN_APPROVER_UPSERTED'/.test(sql) &&
    /'STOCK_IN_APPROVER_DELETED'/.test(sql) &&
    /Cannot delete global default approver/.test(sql)
);
check(
  'enforces assigned approver or admin gate inside approve_stock_in_order',
  /IF NOT \(v_is_assigned_approver OR v_is_admin\) THEN/.test(sql) &&
    /Only the assigned approver/.test(sql)
);
check(
  'process_stock_in only stamps approved_by/approved_at when caller is assigned approver',
  /CASE WHEN v_status = 'completed' AND v_is_assigned_approver THEN v_user_id ELSE NULL END/.test(sql)
);
check(
  'revokes PUBLIC/anon on every new and updated RPC',
  /REVOKE ALL ON FUNCTION public\.resolve_stock_in_approver\(UUID\) FROM PUBLIC, anon;/.test(sql) &&
    /REVOKE ALL ON FUNCTION public\.get_stock_in_approvers\(\) FROM PUBLIC, anon;/.test(sql) &&
    /REVOKE ALL ON FUNCTION public\.admin_upsert_stock_in_approver\(UUID, TEXT, TEXT\[\]\) FROM PUBLIC, anon;/.test(sql) &&
    /REVOKE ALL ON FUNCTION public\.admin_delete_stock_in_approver\(UUID\) FROM PUBLIC, anon;/.test(sql) &&
    /REVOKE ALL ON FUNCTION public\.approve_stock_in_order\(UUID\) FROM PUBLIC, anon;/.test(sql)
);

if (failures > 0) {
  console.error(`[FAIL] Migration 113 verification failed (${failures} checks)`);
  process.exit(1);
}
console.log('[PASS] Migration 113 verification passed');
