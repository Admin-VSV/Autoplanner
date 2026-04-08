import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const cwd = process.cwd();
const envFromFiles = loadEnvFiles([
  join(cwd, '.env'),
  join(cwd, '.env.local'),
]);

const mergedEnv = {
  ...process.env,
  ...envFromFiles,
};

const publicUrl = (
  mergedEnv.EXPO_PUBLIC_SUPABASE_URL ||
  mergedEnv.SUPABASE_URL ||
  ''
).trim();
const publicAnonKey = (
  mergedEnv.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  ''
).trim();
const projectRef = (
  mergedEnv.SUPABASE_PROJECT_REF ||
  deriveProjectRef(publicUrl) ||
  ''
).trim();
const accessToken = (mergedEnv.SUPABASE_ACCESS_TOKEN || '').trim();
const functionSecrets = buildFunctionSecrets(mergedEnv);
const validationErrors = [];

if (!projectRef) {
  validationErrors.push(
    'Missing SUPABASE_PROJECT_REF.\n' +
      'Add SUPABASE_PROJECT_REF to .env, or set EXPO_PUBLIC_SUPABASE_URL so the script can derive it automatically.\n' +
      'Example:\n' +
      'SUPABASE_PROJECT_REF=ywnnxsfztmjmpyauzlry',
  );
}

if (!publicUrl) {
  validationErrors.push(
    'Missing EXPO_PUBLIC_SUPABASE_URL.\n' +
      'Add it to your .env like:\n' +
      'EXPO_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co',
  );
}

if (!publicAnonKey) {
  validationErrors.push(
    'Missing EXPO_PUBLIC_SUPABASE_ANON_KEY.\n' +
      'Paste your public anon key into .env so the app can talk to Supabase.\n' +
      'If you already pasted it into SUPABASE_ANON_KEY, copy the same value into EXPO_PUBLIC_SUPABASE_ANON_KEY too.',
  );
}

if (!accessToken) {
  validationErrors.push(
    'Missing SUPABASE_ACCESS_TOKEN.\n' +
      'Get a personal access token from Supabase Dashboard -> Account -> Access Tokens,\n' +
      'then add it to your .env like:\n' +
      'SUPABASE_ACCESS_TOKEN=your_personal_access_token',
  );
}

if (validationErrors.length > 0) {
  fail(validationErrors.join('\n\n'));
}

const cliEnv = {
  ...process.env,
  SUPABASE_PROJECT_REF: projectRef,
  SUPABASE_ACCESS_TOKEN: accessToken,
};

await main();

async function main() {
  run('Linking Supabase project...', ['link', '--project-ref', projectRef], cliEnv);
  if (functionSecrets.length > 0) {
    run('Syncing Supabase function secrets...', ['secrets', 'set', ...functionSecrets], cliEnv);
  } else {
    console.log('\nSkipping function secret sync because no non-empty secrets were found in .env.');
  }

  await applyMissingMigrations();
  await verifyCalendarSchema();

  run('Deploying edge function: canvas-oauth-start', ['functions', 'deploy', 'canvas-oauth-start'], cliEnv);
  run('Deploying edge function: canvas-oauth-callback', ['functions', 'deploy', 'canvas-oauth-callback'], cliEnv);
  run('Deploying edge function: canvas-token-connect', ['functions', 'deploy', 'canvas-token-connect'], cliEnv);
  run('Deploying edge function: canvas-sync', ['functions', 'deploy', 'canvas-sync'], cliEnv);
  run('Deploying edge function: studyplanner-snapshot', ['functions', 'deploy', 'studyplanner-snapshot'], cliEnv);
  run('Deploying edge function: calendar-feed-sync', ['functions', 'deploy', 'calendar-feed-sync'], cliEnv);
  run('Deploying edge function: scheduled-sync', ['functions', 'deploy', 'scheduled-sync'], cliEnv);
  run('Deploying edge function: reminder-dispatch', ['functions', 'deploy', 'reminder-dispatch'], cliEnv);

  console.log('\nSupabase deploy complete.');
}

function run(label, args, env) {
  console.log(`\n${label}`);
  const result = process.platform === 'win32'
    ? spawnSync(
        'cmd.exe',
        ['/d', '/s', '/c', buildWindowsCommand(args)],
        {
          cwd,
          env,
          stdio: 'inherit',
          windowsHide: false,
        },
      )
    : spawnSync('npx', ['--yes', 'supabase@2.85.0', ...args], {
        cwd,
        env,
        stdio: 'inherit',
      });

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function buildWindowsCommand(args) {
  const pieces = ['npx', '--yes', 'supabase@2.85.0', ...args];
  return pieces.map(quoteForWindowsCmd).join(' ');
}

function quoteForWindowsCmd(value) {
  if (!value) {
    return '""';
  }

  return /[\s"&^|<>]/.test(value)
    ? `"${value.replace(/"/g, '""')}"`
    : value;
}

function loadEnvFiles(paths) {
  const values = {};

  for (const path of paths) {
    if (!existsSync(path)) {
      continue;
    }

    const raw = readFileSync(path, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) {
        continue;
      }

      const separator = trimmed.indexOf('=');
      if (separator === -1) {
        continue;
      }

      const key = trimmed.slice(0, separator).trim();
      const value = trimmed.slice(separator + 1).trim();
      values[key] = stripWrappingQuotes(value);
    }
  }

  return values;
}

function deriveProjectRef(url) {
  const match = url.match(/^https?:\/\/([a-z0-9-]+)\.supabase\.co/i);
  return match ? match[1] : '';
}

function buildFunctionSecrets(env) {
  const secretKeys = [
    'SUPABASE_URL',
    'SUPABASE_ANON_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'SYNC_CRON_SECRET',
    'REMINDER_CRON_SECRET',
    'CANVAS_CLIENT_ID',
    'CANVAS_CLIENT_SECRET',
    'CANVAS_REDIRECT_URI',
  ];

  return secretKeys
    .map((key) => [key, String(env[key] ?? '').trim()])
    .filter(([, value]) => value.length > 0)
    .map(([key, value]) => `${key}=${value}`);
}

function stripWrappingQuotes(value) {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }

  return value;
}

function fail(message) {
  console.error(`\n${message}\n`);
  process.exit(1);
}

async function applyMissingMigrations() {
  console.log('\nChecking remote migration history...');

  const remoteVersions = new Set(await fetchRemoteMigrationVersions());
  const localMigrations = loadLocalMigrations();
  const missingMigrations = localMigrations.filter((migration) => !remoteVersions.has(migration.version));

  if (missingMigrations.length === 0) {
    console.log('Remote database already has every local migration.');
    return;
  }

  console.log(
    `Applying ${missingMigrations.length} missing migration${missingMigrations.length === 1 ? '' : 's'} via Supabase Management API...`,
  );

  for (const migration of missingMigrations) {
    console.log(`- ${migration.version}_${migration.name}`);
    await executeSql(buildMigrationQuery(migration), `apply migration ${migration.version}`);
  }
}

async function verifyCalendarSchema() {
  console.log('\nVerifying hosted calendar schema...');

  const rows = await executeSql(
    [
      "select table_name from information_schema.tables",
      "where table_schema = 'public'",
      "and table_name in ('calendar_feed_connections', 'calendar_assignments')",
      'order by table_name;',
    ].join(' '),
    'verify calendar tables',
  );

  const tableNames = new Set(rows.map((row) => row.table_name));
  const missingTables = ['calendar_feed_connections', 'calendar_assignments'].filter(
    (tableName) => !tableNames.has(tableName),
  );

  if (missingTables.length > 0) {
    fail(`Hosted calendar sync is still missing required tables: ${missingTables.join(', ')}`);
  }
}

function loadLocalMigrations() {
  const migrationsDir = join(cwd, 'supabase', 'migrations');

  if (!existsSync(migrationsDir)) {
    fail(`Could not find Supabase migrations directory at ${migrationsDir}`);
  }

  return readdirSync(migrationsDir)
    .map((fileName) => {
      const match = fileName.match(/^(\d+)_(.+)\.sql$/);
      if (!match) {
        return null;
      }

      return {
        fileName,
        version: match[1],
        name: match[2],
        sql: readFileSync(join(migrationsDir, fileName), 'utf8').trim(),
      };
    })
    .filter(Boolean)
    .sort((left, right) => left.version.localeCompare(right.version));
}

async function fetchRemoteMigrationVersions() {
  const rows = await executeSql(
    'select version from supabase_migrations.schema_migrations order by version;',
    'fetch remote migration history',
  );

  return rows.map((row) => String(row.version));
}

function buildMigrationQuery(migration) {
  return [
    'begin;',
    migration.sql,
    `insert into supabase_migrations.schema_migrations(version, name) values (${sqlString(
      migration.version,
    )}, ${sqlString(migration.name)});`,
    'commit;',
  ].join('\n');
}

async function executeSql(query, label) {
  const response = await fetch(
    `https://api.supabase.com/v1/projects/${projectRef}/database/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query }),
    },
  );

  const rawBody = await response.text();

  if (!response.ok) {
    fail(`Supabase Management API failed to ${label}.\nHTTP ${response.status}\n${rawBody}`);
  }

  try {
    return JSON.parse(rawBody);
  } catch {
    fail(`Supabase Management API returned invalid JSON while trying to ${label}.\n${rawBody}`);
  }
}

function sqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}
