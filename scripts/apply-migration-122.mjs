import { execSync } from 'child_process';
import * as dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

dotenv.config();

// Usage:
//   node scripts/apply-migration-122.mjs --dry-run
//   node scripts/apply-migration-122.mjs --yes

const args = new Set(process.argv.slice(2));
const isDryRun = args.has('--dry-run');
const isConfirmed = args.has('--yes');

const projectRef = process.env.VITE_SUPABASE_URL
  ? new URL(process.env.VITE_SUPABASE_URL).hostname.split('.')[0]
  : 'vrnutseacyejnzwcfamv';

const migrationFile = path.resolve(
  'supabase/migrations/122_fix_process_stock_in_unassigned_record.sql'
);
const dryRunFile = path.resolve('supabase/.temp/122_dry_run.sql');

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

function main() {
  const fileToRun = isDryRun ? buildDryRunScript() : migrationFile;
  console.log('Migration 122 (Fix process_stock_in unassigned RECORD) - project ' + projectRef);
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
    execSync(queryCommand, { stdio: 'inherit' });
    console.log(isDryRun ? '\n[PASS] Dry run succeeded (rolled back cleanly).' : '\n[PASS] Migration 122 applied.');
  } catch (err) {
    console.error('\n[FAIL] Migration 122 execution failed:', err.message);
    process.exit(1);
  }
}

main();
