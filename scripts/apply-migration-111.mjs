import { execSync } from 'child_process';
import { createClient } from '@supabase/supabase-js';
import * as dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

dotenv.config();

// Usage:
//   node scripts/apply-migration-111.mjs --dry-run
//   node scripts/apply-migration-111.mjs --yes

const args = new Set(process.argv.slice(2));
const isDryRun = args.has('--dry-run');
const isConfirmed = args.has('--yes');

const projectRef = process.env.VITE_SUPABASE_URL
  ? new URL(process.env.VITE_SUPABASE_URL).hostname.split('.')[0]
  : 'vrnutseacyejnzwcfamv';

const migrationFile = path.resolve(
  'supabase/migrations/111_harden_process_stock_in_atomic_idempotent.sql'
);
const dryRunFile = path.resolve('supabase/.temp/111_dry_run.sql');

function resolveDbUrl() {
  if (process.env.SUPABASE_DB_URL) return process.env.SUPABASE_DB_URL;

  const password = process.env.SUPABASE_DB_PASSWORD;
  const poolerPath = path.resolve('supabase/.temp/pooler-url');
  if (password && fs.existsSync(poolerPath)) {
    const pooler = fs.readFileSync(poolerPath, 'utf8').trim();
    if (pooler) {
      const connection = new URL(pooler);
      connection.password = password;
      return connection.toString();
    }
  }
  return null;
}

function buildDryRunScript() {
  const lines = fs.readFileSync(migrationFile, 'utf8').split(/\r?\n/);
  let replaced = false;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].trim() === 'COMMIT;') {
      lines[i] = lines[i].replace('COMMIT;', 'ROLLBACK;');
      replaced = true;
      break;
    }
  }
  if (!replaced) {
    throw new Error('Could not find COMMIT; in migration');
  }
  fs.mkdirSync(path.dirname(dryRunFile), { recursive: true });
  fs.writeFileSync(dryRunFile, lines.join('\n'), 'utf8');
  return dryRunFile;
}

async function verifyLiveMigration111Probe() {
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return false;
  }

  try {
    const adminSb = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const [{ error: colErr }, { error: rpcErr }] = await Promise.all([
      adminSb.from('stock_in_orders').select('id, idempotency_key, po_number').limit(1),
      adminSb.rpc('process_stock_in', {
        p_project_id: '00000000-0000-0000-0000-000000000000',
        p_supplier: null,
        p_po_number: null,
        p_notes: null,
        p_items: [],
        p_idempotency_key: null,
      }),
    ]);

    const rpcMsg = rpcErr?.message || '';
    const rpcProbeOk =
      Boolean(rpcErr) &&
      rpcMsg.includes('Unauthorized: User is not authenticated.') &&
      !rpcErr?.code?.startsWith('PGRST');

    return !colErr && rpcProbeOk;
  } catch {
    return false;
  }
}

async function main() {
  const fileToRun = isDryRun ? buildDryRunScript() : migrationFile;
  console.log('Migration 111 (Atomic & Idempotent process_stock_in) — project ' + projectRef);
  console.log('File: ' + fileToRun + (isDryRun ? ' [DRY RUN: Ends in ROLLBACK]' : ''));

  if (!isDryRun && !isConfirmed) {
    console.error('Cancelled: Pass --yes to apply to live database or --dry-run for non-destructive check');
    console.log('\nYou can also run the SQL in:');
    console.log(`  ${migrationFile}`);
    console.log('directly inside Supabase Dashboard > SQL Editor.');
    process.exit(2);
  }

  const dbUrl = resolveDbUrl();
  const queryCommand = dbUrl
    ? 'npx supabase db query --db-url "' + dbUrl + '" --file "' + fileToRun + '"'
    : 'npx supabase db query --linked --project-ref ' + projectRef + ' --file "' + fileToRun + '"';

  try {
    const result = execSync(queryCommand, { encoding: 'utf8', stdio: 'pipe' });
    console.log(
      isDryRun
        ? 'Dry run passed (rolled back, no live data modified)'
        : 'Migration 111 applied successfully:'
    );
    console.log(result);

    if (!isDryRun) {
      const verified = await verifyLiveMigration111Probe();
      if (verified) {
        console.log(
          `Verified on live database (${projectRef}): process_stock_in (6-arg) and stock_in_orders.idempotency_key are active.`
        );
      }
    }
  } catch (err) {
    const errText = (err.stdout || err.message || '').toString();
    console.error('Migration execution failed:');
    console.error(errText.slice(0, 1500));
    console.log('\nIf CLI permissions restrict execution, copy SQL in:');
    console.log(`  ${migrationFile}`);
    console.log('into Supabase Dashboard > SQL Editor and run it directly.');
    process.exitCode = 1;
  }
}

main();
