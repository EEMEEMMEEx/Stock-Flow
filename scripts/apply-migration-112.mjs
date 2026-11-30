import { execSync } from 'child_process';
import { createClient } from '@supabase/supabase-js';
import * as dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

dotenv.config();

// Usage:
//   node scripts/apply-migration-112.mjs --dry-run
//   node scripts/apply-migration-112.mjs --yes

const args = new Set(process.argv.slice(2));
const isDryRun = args.has('--dry-run');
const isConfirmed = args.has('--yes');

const projectRef = process.env.VITE_SUPABASE_URL
  ? new URL(process.env.VITE_SUPABASE_URL).hostname.split('.')[0]
  : 'vrnutseacyejnzwcfamv';

const migrationFile = path.resolve(
  'supabase/migrations/112_stock_in_workflow_attachments_and_approval.sql'
);
const dryRunFile = path.resolve('supabase/.temp/112_dry_run.sql');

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

async function verifyLiveMigration112Probe() {
  const supabaseUrl = process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    return false;
  }

  try {
    const adminSb = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const [{ error: colErr }, { error: approveErr }] = await Promise.all([
      adminSb
        .from('stock_in_orders')
        .select('id, status, attachment_urls, approved_by, approved_at, rejection_reason')
        .limit(1),
      adminSb.rpc('approve_stock_in_order', {
        p_order_id: '00000000-0000-0000-0000-000000000000',
      }),
    ]);

    const rpcMsg = approveErr?.message || '';
    const rpcProbeOk =
      Boolean(approveErr) &&
      rpcMsg.includes('Unauthorized: User is not authenticated.') &&
      !approveErr?.code?.startsWith('PGRST');

    return !colErr && rpcProbeOk;
  } catch {
    return false;
  }
}

async function main() {
  const fileToRun = isDryRun ? buildDryRunScript() : migrationFile;
  console.log('Migration 112 (Stock-In Workflow, Attachments & Approval) — project ' + projectRef);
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
        : 'Migration 112 applied successfully:'
    );
    console.log(result);

    if (!isDryRun) {
      const verified = await verifyLiveMigration112Probe();
      if (verified) {
        console.log(
          `Verified on live database (${projectRef}): Migration 112 columns and approval RPCs are active.`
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
