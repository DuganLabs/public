// Shared runner for the greenput T25-T29 verify scripts (tools/pm/verify-t2*.mjs).
// Fail closed: VERIFIED is printed only when every check ran and passed. A check that fails, throws,
// returns nothing, warns or is skipped makes the script print FAILED or INCOMPLETE, list what did not
// pass, and exit 1. Read-only: D1 access is SELECT only, through the Cloudflare query API.
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');
export const exists = (rel) => existsSync(path.join(ROOT, rel));

export const pass = (detail = '') => ({ status: 'PASS', detail });
export const fail = (detail = '') => ({ status: 'FAIL', detail });
export const warn = (detail = '') => ({ status: 'WARNING', detail });
export const skip = (detail = '') => ({ status: 'SKIPPED', detail });

const STATUSES = new Set(['PASS', 'FAIL', 'WARNING', 'SKIPPED']);

/** Normalise whatever a check returns. Anything blank or unknown counts as a blank check, which fails. */
export function normalise(r) {
  if (r == null || r === '' || typeof r !== 'object' || !STATUSES.has(r.status)) return { status: 'BLANK', detail: 'check returned no result' };
  return { status: r.status, detail: String(r.detail ?? '') };
}

export function createReport(title, log = console.log) {
  const results = [];
  return {
    results,
    async check(name, fn) {
      let r;
      try { r = normalise(await fn()); } catch (e) { r = { status: 'FAIL', detail: 'threw: ' + String(e?.message ?? e).slice(0, 200) }; }
      results.push({ name, ...r });
      log('  [' + r.status + '] ' + name + (r.detail ? ': ' + r.detail : ''));
      return r;
    },
    finish() {
      const bad = results.filter((r) => r.status !== 'PASS');
      log('');
      if (results.length === 0) {
        log(title + ': INCOMPLETE (no checks ran)');
        return 1;
      }
      if (bad.length === 0) {
        log(title + ': VERIFIED (' + results.length + '/' + results.length + ' checks passed)');
        return 0;
      }
      const onlySkipped = bad.every((r) => r.status === 'SKIPPED');
      log(title + ': ' + (onlySkipped ? 'INCOMPLETE' : 'FAILED') + ' (' + (results.length - bad.length) + '/' + results.length + ' checks passed)');
      for (const r of bad) log('  - ' + r.status + ': ' + r.name + (r.detail ? ': ' + r.detail : ''));
      return 1;
    },
  };
}

/** Run node --test on the given files; PASS only when every test passes and at least one ran. */
export function runTests(files, { skipPattern } = {}) {
  const missing = files.filter((f) => !exists(f));
  if (missing.length) return fail('missing test file: ' + missing.join(', '));
  const p = spawnSync(process.execPath, ['--test', ...(skipPattern ? ['--test-skip-pattern', skipPattern] : []), ...files], { cwd: ROOT, encoding: 'utf8', timeout: 180000 });
  const out = (p.stdout ?? '') + (p.stderr ?? '');
  const num = (k) => Number((out.match(new RegExp(k + ' (\\d+)')) ?? [])[1] ?? NaN);
  const tests = num('tests'), passed = num('pass'), failed = num('fail');
  if (p.status !== 0 || !(tests > 0) || failed > 0 || passed !== tests) return fail('tests ' + passed + '/' + tests + ' passed' + (p.status !== 0 ? ' (exit ' + p.status + ')' : ''));
  return pass(passed + '/' + tests + ' tests passed');
}

const PROD_DB = '18f13f55-ba7d-4323-ac39-0b67e5703d79';

/** Read-only D1 SELECT. Returns { rows } or { skipped } when no read credentials are in the environment. */
export async function d1(sql, params = [], db = process.env.VERIFY_D1_ID || PROD_DB) {
  if (!/^\s*(SELECT|PRAGMA|WITH)\b/i.test(sql)) throw new Error('read-only: only SELECT is allowed');
  const token = process.env.CLOUDFLARE_API_TOKEN_READONLY || process.env.CLOUDFLARE_API_TOKEN;
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !account) return { skipped: 'no Cloudflare read credentials in env (run under: doppler run -p duganlabs -c repository -- ...)' };
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(db)) return { error: 'invalid D1 selection' };
  const r = await fetch('https://api.cloudflare.com/client/v4/accounts/' + account + '/d1/database/' + db + '/query', {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' }, body: JSON.stringify({ sql, params }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.success) return { error: 'D1 query failed (HTTP ' + r.status + ')' };
  return { rows: j.result?.[0]?.results ?? [] };
}

/** Wrap a D1-backed check: skipped credentials or query errors never count as a pass. */
export async function d1check(sql, judge, params = [], db) {
  const r = await d1(sql, params, db);
  if (r.skipped) return skip(r.skipped);
  if (r.error) return fail(r.error);
  return judge(r.rows);
}

export async function get(url, init = {}) {
  try { return await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(15000), ...init }); } catch { return null; }
}
