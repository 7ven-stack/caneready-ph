#!/usr/bin/env node
/**
 * CaneReadyPH – Supabase save diagnostic
 *
 * Run from the project root (the folder that has package.json and .env):
 *
 *   node diagnose-supabase.mjs
 *   node diagnose-supabase.mjs --id LOT-AD101
 *   node diagnose-supabase.mjs --email you@example.com --password "yourpass"
 *   node diagnose-supabase.mjs --roundtrip      (also writes + reads back a test cut, then restores it)
 *
 * Options
 *   --id         lot id to test against            (default: LOT-AD101)
 *   --email      sign in like the app does          (or env CANEREADY_EMAIL)
 *   --password   password for --email               (or env CANEREADY_PASSWORD)
 *   --token      an existing access token instead   (or env SUPABASE_ACCESS_TOKEN)
 *   --table      table name                         (default: farm_lots)
 *   --roundtrip  add a temporary harvest cut, read it back, then restore the original
 *
 * By default the only write is a NO-OP: it writes the lot's existing `dispatch`
 * value back unchanged. Nothing is modified unless you pass --roundtrip, and
 * --roundtrip always restores the original value.
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { createClient } from '@supabase/supabase-js';

// ───────────────────────── tiny output helpers ─────────────────────────
const useColor = process.stdout.isTTY;
const c = (code, s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const green = (s) => c('32', s);
const red = (s) => c('31', s);
const yellow = (s) => c('33', s);
const cyan = (s) => c('36', s);
const bold = (s) => c('1', s);
const dim = (s) => c('2', s);

const PASS = green('✔ PASS');
const FAIL = red('✘ FAIL');
const WARN = yellow('! WARN');
const INFO = cyan('· info');

const section = (title) => console.log(`\n${bold(cyan(`── ${title} ──`))}`);
const line = (tag, msg) => console.log(`${tag}  ${msg}`);

// ───────────────────────── args + env ─────────────────────────
function parseArgs(argv) {
  const out = { roundtrip: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--roundtrip') out.roundtrip = true;
    else if (a.startsWith('--')) out[a.slice(2)] = argv[++i];
  }
  return out;
}

function parseDotEnv(file) {
  const vars = {};
  if (!fs.existsSync(file)) return vars;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = raw.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    let val = m[2];
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    } else {
      val = val.replace(/\s+#.*$/, '');
    }
    vars[m[1]] = val;
  }
  return vars;
}

function loadEnv() {
  const cwd = process.cwd();
  const files = ['.env', '.env.local', '.env.development', '.env.development.local'];
  const merged = {};
  const used = [];
  for (const f of files) {
    const p = path.join(cwd, f);
    if (fs.existsSync(p)) {
      Object.assign(merged, parseDotEnv(p));
      used.push(f);
    }
  }
  return { env: { ...merged, ...process.env }, used };
}

function pickSupabaseConfig(env) {
  const urlKeys = ['VITE_SUPABASE_URL', 'SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'];
  const keyKeys = [
    'VITE_SUPABASE_ANON_KEY',
    'VITE_SUPABASE_PUBLISHABLE_KEY',
    'VITE_SUPABASE_KEY',
    'SUPABASE_ANON_KEY',
    'SUPABASE_PUBLISHABLE_KEY',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  ];
  let urlName = urlKeys.find((k) => env[k]);
  let keyName = keyKeys.find((k) => env[k]);

  // Fallback: any variable that looks right
  if (!urlName) urlName = Object.keys(env).find((k) => /SUPABASE.*URL/i.test(k) && env[k]);
  if (!keyName) {
    keyName = Object.keys(env).find(
      (k) => /SUPABASE.*(ANON|PUBLISHABLE|KEY)/i.test(k) && !/SERVICE|SECRET/i.test(k) && env[k]
    );
  }
  return {
    urlName,
    keyName,
    url: urlName ? env[urlName].trim().replace(/\/+$/, '') : null,
    key: keyName ? env[keyName].trim() : null,
  };
}

// ───────────────────────── misc utils ─────────────────────────
const mask = (s) => (s && s.length > 20 ? `${s.slice(0, 12)}…${s.slice(-4)}` : s || '(none)');

function decodeJwt(token) {
  try {
    const payload = token.split('.')[1];
    const json = Buffer.from(payload.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function describeKey(key) {
  if (!key) return { role: 'unknown', note: 'no key' };
  if (key.startsWith('sb_publishable_')) return { role: 'anon', note: 'publishable key (anon role)' };
  if (key.startsWith('sb_secret_')) return { role: 'service_role', note: 'SECRET key – bypasses RLS' };
  const p = decodeJwt(key);
  if (p?.role) return { role: p.role, note: `JWT role "${p.role}"`, payload: p };
  return { role: 'unknown', note: 'could not read key type' };
}

const withTimeout = (promise, ms, label) =>
  Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`${label} timed out after ${ms} ms`)), ms)
    ),
  ]);

function printError(error, indent = '       ') {
  if (!error) return;
  const rows = [
    ['code', error.code],
    ['message', error.message],
    ['details', error.details],
    ['hint', error.hint],
  ].filter(([, v]) => v);
  for (const [k, v] of rows) console.log(`${indent}${dim(k.padEnd(8))} ${v}`);
}

const parseMaybeJson = (v) => {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
};

const entriesIn = (obj) => {
  const parsed = parseMaybeJson(obj);
  return Array.isArray(parsed?.harvestEntries) ? parsed.harvestEntries : [];
};

// ───────────────────────── main ─────────────────────────
const findings = []; // { level: 'fail'|'warn'|'ok', text }
const add = (level, text) => findings.push({ level, text });

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const lotId = args.id || 'LOT-AD101';
  const table = args.table || 'farm_lots';
  const email = args.email || process.env.CANEREADY_EMAIL;
  const password = args.password || process.env.CANEREADY_PASSWORD;
  const accessToken = args.token || process.env.SUPABASE_ACCESS_TOKEN;

  console.log(bold('\nCaneReadyPH · Supabase save diagnostic'));
  console.log(dim(`Node ${process.version} · ${new Date().toLocaleString()}`));

  // 1 ── config ────────────────────────────────────────────────
  section('1. Configuration');
  const { env, used } = loadEnv();
  line(INFO, used.length ? `Read: ${used.join(', ')}` : 'No .env file found in this folder');
  const cfg = pickSupabaseConfig(env);

  if (!cfg.url || !cfg.key) {
    line(FAIL, 'Supabase URL and/or anon key not found.');
    console.log(`       URL variable: ${cfg.urlName || red('missing')}`);
    console.log(`       Key variable: ${cfg.keyName || red('missing')}`);
    console.log(dim('       Run this from the project root and check .env has VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.'));
    console.log(yellow('\nIf the keys are really missing, the app has NO Supabase client and silently uses the Express server / offline copy.'));
    add('fail', 'Supabase is not configured in .env, so the app is not talking to Supabase at all.');
    return finish();
  }

  const keyInfo = describeKey(cfg.key);
  line(PASS, `URL  (${cfg.urlName}): ${cfg.url}`);
  line(PASS, `Key  (${cfg.keyName}): ${mask(cfg.key)}  ${dim(`[${keyInfo.note}]`)}`);
  if (keyInfo.role === 'service_role') {
    line(WARN, 'This is a service-role/secret key. It bypasses RLS, so this test would be misleading,');
    console.log('       and it must NEVER be shipped in a VITE_ variable (it ends up in the browser bundle).');
    add('warn', 'A service-role/secret key is in your env. Replace it with the anon/publishable key.');
  }
  if (keyInfo.payload?.exp && keyInfo.payload.exp * 1000 < Date.now()) {
    line(FAIL, 'The anon key is expired.');
    add('fail', 'The anon key in .env is expired.');
  }
  try {
    const hostRef = new URL(cfg.url).hostname.split('.')[0];
    if (keyInfo.payload?.ref && keyInfo.payload.ref !== hostRef) {
      line(FAIL, `Key belongs to project "${keyInfo.payload.ref}" but URL is project "${hostRef}".`);
      add('fail', 'The anon key and the URL are from DIFFERENT Supabase projects.');
    }
  } catch {
    line(FAIL, 'The Supabase URL is not a valid URL.');
    add('fail', 'The Supabase URL in .env is not valid.');
  }

  // 2 ── connectivity ──────────────────────────────────────────
  section('2. Reach Supabase');
  try {
    const res = await withTimeout(
      fetch(`${cfg.url}/rest/v1/`, { headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}` } }),
      8000,
      'Connection'
    );
    if (res.ok) line(PASS, `REST API reachable (HTTP ${res.status})`);
    else if (res.status === 401 || res.status === 403) {
      line(FAIL, `HTTP ${res.status} – Supabase rejected the API key.`);
      add('fail', 'Supabase rejected the API key (wrong or revoked key).');
    } else line(WARN, `Unexpected HTTP ${res.status} from the REST root.`);
  } catch (e) {
    line(FAIL, `Cannot reach ${cfg.url}  →  ${e.cause?.code || e.message}`);
    console.log(dim('       Check internet/VPN, and that the project is not paused (free projects pause after inactivity).'));
    add('fail', 'Cannot connect to Supabase (offline, wrong URL, or project paused).');
    return finish();
  }

  // 3 ── auth ──────────────────────────────────────────────────
  section('3. Who is making the request');
  const clientOpts = {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  };
  let supabase;
  let usedRole = 'anon';
  let signedIn = false;

  if (accessToken) {
    supabase = createClient(cfg.url, cfg.key, {
      ...clientOpts,
      global: { headers: { Authorization: `Bearer ${accessToken}` } },
    });
    const p = decodeJwt(accessToken);
    usedRole = p?.role || 'authenticated';
    signedIn = true;
    if (p?.exp && p.exp * 1000 < Date.now()) {
      line(FAIL, 'The access token you passed is expired.');
      add('fail', 'The access token is expired – sign in again to get a fresh one.');
    } else {
      line(PASS, `Using supplied access token (role: ${usedRole}${p?.email ? `, ${p.email}` : ''})`);
    }
  } else {
    supabase = createClient(cfg.url, cfg.key, clientOpts);
    if (email && password) {
      try {
        const { data, error } = await withTimeout(
          supabase.auth.signInWithPassword({ email, password }),
          10000,
          'Sign-in'
        );
        if (error) {
          line(FAIL, `Sign-in failed: ${error.message}`);
          add('fail', `Login failed for ${email}: ${error.message}`);
        } else {
          signedIn = true;
          const p = decodeJwt(data.session.access_token);
          usedRole = p?.role || 'authenticated';
          line(PASS, `Signed in as ${data.user.email}  (role: ${usedRole})`);
          const meta = data.user.app_metadata?.role || data.user.user_metadata?.role;
          if (meta) line(INFO, `Profile role in metadata: ${meta}`);
        }
      } catch (e) {
        line(FAIL, `Sign-in error: ${e.message}`);
      }
    }
    if (!signedIn) {
      line(WARN, 'Not signed in – testing as the anonymous (anon) role.');
      console.log(dim('       The app signs users in, so RLS may treat you differently there. For a true test, re-run with:'));
      console.log(dim('       --email you@example.com --password "…"   (or --token <access token>)'));
    }
  }

  // 4 ── read ──────────────────────────────────────────────────
  section(`4. Read ${table}`);
  let row = null;
  try {
    const { count, error: cErr } = await withTimeout(
      supabase.from(table).select('id', { count: 'exact', head: true }),
      10000,
      'Count'
    );
    if (cErr) {
      line(FAIL, `Cannot read ${table}.`);
      printError(cErr);
      add('fail', `Reading ${table} fails: ${cErr.message}`);
      return finish();
    }
    line(PASS, `Readable rows: ${count}`);
    if (count === 0) {
      line(WARN, 'Zero rows visible. Either the table is empty or a SELECT policy hides everything from this role.');
      add('warn', `No rows visible to role "${usedRole}" – SELECT policy may hide data.`);
    }

    const { data, error } = await withTimeout(
      supabase.from(table).select('*').eq('id', lotId).limit(1),
      10000,
      'Row read'
    );
    if (error) {
      line(FAIL, `Reading ${lotId} failed.`);
      printError(error);
      add('fail', `Reading ${lotId} fails: ${error.message}`);
      return finish();
    }
    row = data?.[0] || null;
    if (!row) {
      line(FAIL, `Lot "${lotId}" not found in ${table}.`);
      const { data: sample } = await supabase.from(table).select('id').limit(8);
      if (sample?.length) console.log(dim(`       Some ids that do exist: ${sample.map((r) => r.id).join(', ')}`));
      add(
        'fail',
        `${lotId} is not in the database (or is hidden by RLS). If the lot is visible in the app, it only exists in your browser cache/pending queue and was never saved.`
      );
      return finish();
    }
    line(PASS, `Found ${lotId} (${row.planter || 'no planter'} · ${row.hacienda || 'no hacienda'})`);
    console.log(dim(`       Columns: ${Object.keys(row).join(', ')}`));

    const dEntries = entriesIn(row.dispatch).length;
    const lEntries = entriesIn(row.label_pos).length;
    line(INFO, `harvestEntries stored in  dispatch: ${dEntries}   label_pos: ${lEntries}`);

    if ('harvest_entries' in row) {
      const he = parseMaybeJson(row.harvest_entries);
      const heLen = Array.isArray(he) ? he.length : null;
      line(WARN, `The table has a separate "harvest_entries" column (value: ${heLen === null ? String(row.harvest_entries) : `${heLen} entries`}).`);
      console.log(dim('       The app reads this column BEFORE dispatch.harvestEntries, but only ever writes to dispatch.'));
      if (heLen !== null && heLen >= 0 && dEntries > heLen) {
        add('fail', 'Cuts are saved in dispatch but the app reads the empty "harvest_entries" column first, so they look lost. Drop that column or tell me and I will change the read order.');
      } else {
        add('warn', 'A "harvest_entries" column exists and takes priority when the app loads – this can hide saved cuts.');
      }
    }
  } catch (e) {
    line(FAIL, `Read error: ${e.message}`);
    add('fail', `Read error: ${e.message}`);
    return finish();
  }

  // 5 ── no-op write ───────────────────────────────────────────
  section('5. Write test (no-op: writes the same value back)');
  let writeBlocked = false;
  let writeOk = false;
  try {
    const original = row.dispatch ?? null;
    const { data, error, status } = await withTimeout(
      supabase.from(table).update({ dispatch: original }).eq('id', lotId).select('id'),
      10000,
      'Write'
    );
    if (error) {
      line(FAIL, `UPDATE rejected (HTTP ${status}).`);
      printError(error);
      writeBlocked = true;
      if (error.code === '42501') add('fail', `RLS blocked the UPDATE for role "${usedRole}" (42501 insufficient privilege).`);
      else if (/jwt/i.test(error.message || '')) add('fail', `Auth problem on write: ${error.message}. Sign in again.`);
      else if (error.code === '42703') add('fail', `A column the app writes does not exist: ${error.message}`);
      else add('fail', `UPDATE failed: ${error.message}${error.code ? ` (${error.code})` : ''}`);
    } else if (!data || data.length === 0) {
      line(FAIL, `UPDATE returned 0 rows (HTTP ${status}) although ${lotId} is readable.`);
      console.log(dim('       This is how Supabase reports "blocked by RLS": no error, but nothing changes.'));
      writeBlocked = true;
      add('fail', `There is NO working UPDATE policy on ${table} for role "${usedRole}". Reads and inserts can work while every edit is silently dropped.`);
    } else {
      line(PASS, `UPDATE accepted (${data.length} row, HTTP ${status}).`);
      writeOk = true;
      add('ok', `UPDATE is allowed for role "${usedRole}".`);
    }
  } catch (e) {
    line(FAIL, `Write error: ${e.message}`);
    add('fail', `Write error: ${e.message}`);
  }

  if (writeBlocked && !signedIn) {
    add(
      'warn',
      'That write was tested as "anon", not as a logged-in user. Re-run with --email/--password (or --token) to see what your signed-in app actually gets.'
    );
  }

  // 6 ── optional round trip ───────────────────────────────────
  if (args.roundtrip) {
    section('6. Round trip (temporary cut → read back → restore)');
    if (!writeOk) {
      line(WARN, 'Skipped: the plain UPDATE test did not pass, so a round trip cannot work either.');
    } else {
      const original = row.dispatch ?? null;
      const base = (typeof parseMaybeJson(original) === 'object' && parseMaybeJson(original)) || {};
      const testId = `diag-${Date.now()}`;
      const testEntry = {
        id: testId,
        date: new Date().toISOString().slice(0, 10),
        areaHa: 0.01,
        notes: 'diagnostic test – auto removed',
        coordinates: null,
      };
      let restored = false;
      try {
        const next = { ...base, harvestEntries: [...entriesIn(base), testEntry] };
        const { error: wErr } = await supabase.from(table).update({ dispatch: next }).eq('id', lotId);
        if (wErr) {
          line(FAIL, 'Writing the test cut failed.');
          printError(wErr);
          add('fail', `Writing harvestEntries failed: ${wErr.message}`);
        } else {
          const { data: back, error: rErr } = await supabase.from(table).select('*').eq('id', lotId).limit(1);
          if (rErr) {
            line(FAIL, 'Reading the test cut back failed.');
            printError(rErr);
          } else {
            const got = entriesIn(back?.[0]?.dispatch).some((e) => e.id === testId);
            if (got) {
              line(PASS, 'Test cut was saved and read back from dispatch.harvestEntries.');
              add('ok', 'Harvest cuts round-trip correctly through the database.');
            } else {
              line(FAIL, 'Write returned no error, but the test cut is NOT in the row afterwards.');
              add('fail', 'The database accepted the write but did not keep harvestEntries (a trigger or column rule may be stripping it).');
            }
          }
        }
      } finally {
        const { error: restoreErr } = await supabase.from(table).update({ dispatch: original }).eq('id', lotId);
        restored = !restoreErr;
        if (restored) line(PASS, 'Original dispatch value restored.');
        else {
          line(FAIL, 'COULD NOT restore the original value. Original dispatch was:');
          console.log(JSON.stringify(original));
        }
      }
    }
  }

  // 7 ── express fallback ──────────────────────────────────────
  section('7. Express fallback server');
  const apiUrl = (env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/+$/, '');
  let expressUp = false;
  try {
    const res = await fetch(`${apiUrl}/lots`, { signal: AbortSignal.timeout(2500) });
    expressUp = res.ok;
    if (res.ok) {
      const body = await res.json().catch(() => null);
      line(WARN, `Express server IS running at ${apiUrl} (${Array.isArray(body) ? body.length + ' lots' : 'HTTP ' + res.status}).`);
    } else {
      line(INFO, `Express server answered HTTP ${res.status} at ${apiUrl}.`);
    }
  } catch {
    line(INFO, `Nothing is listening at ${apiUrl} (that is fine).`);
  }
  if (writeBlocked && expressUp) {
    add(
      'fail',
      'Supabase refused the write AND the Express server accepted it. The old app code treated that as "saved", then reloaded from Supabase, so your edit vanished. (The patched lotService.js no longer does this.)'
    );
  }

  return finish();
}

// ───────────────────────── verdict ─────────────────────────
function finish() {
  section('Verdict');
  if (findings.length === 0) {
    console.log(yellow('No problem found on the Supabase side. If saves still vanish, the cause is in the browser'));
    console.log(yellow('(cleared localStorage, "Dismiss Pending", a different origin). Tell me and we will look there.'));
    return;
  }
  for (const f of findings) {
    const tag = f.level === 'fail' ? FAIL : f.level === 'warn' ? WARN : PASS;
    console.log(`${tag}  ${f.text}`);
  }

  const hasPolicyProblem = findings.some((f) => /UPDATE policy|RLS blocked/.test(f.text));
  if (hasPolicyProblem) {
    console.log(`\n${bold('To see what policies exist, run this in the Supabase SQL Editor:')}`);
    console.log(dim(`  select policyname, cmd, roles, qual, with_check\n  from pg_policies where tablename = 'farm_lots';`));
    console.log(`\n${bold('If there is no UPDATE (or ALL) policy, this adds one for signed-in users:')}`);
    console.log(
      dim(
        `  create policy "signed-in users can update lots"\n  on public.farm_lots for update to authenticated\n  using (true) with check (true);`
      )
    );
    console.log(yellow('  Note: that lets EVERY signed-in account edit lots, including your read-only ones.'));
    console.log(yellow('  If you need the database to enforce read-only, send me this output and how AuthGate decides roles.'));
  }
  console.log('');
}

main()
  .catch((e) => {
    console.error(red(`\nUnexpected error: ${e?.stack || e}`));
    process.exitCode = 1;
  })
  .finally(() => {
    // supabase-js can keep sockets open; exit explicitly
    setTimeout(() => process.exit(process.exitCode || 0), 50);
  });
