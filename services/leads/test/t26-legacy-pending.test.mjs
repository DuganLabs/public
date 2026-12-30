// duganlabs T26 (F24): existing dl-leads email signups are migrated as pending/unconfirmed, the migration is idempotent
// and never marks a row confirmed, a plain signup without double opt-in is stored pending, no ad-hoc per-site lead
// endpoint remains, and the PendingBusiness waitlist has a single write path (the GreenPut signup into dl-leads).
import './_ts.mjs';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { d1 } from './_d1.mjs';
import worker from '../src/index.js';
import { dryRun, legacyWhere } from '../scripts/t26-legacy-pending.mjs';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const MIG_DIR = new URL('../migrations/', import.meta.url);
const MIGRATION = readFileSync(new URL('0014_t26_legacy_pending.sql', MIG_DIR), 'utf8');

const realFetch = globalThis.fetch;
before(() => { globalThis.fetch = async () => new Response(JSON.stringify({ success: true })); });
after(() => { globalThis.fetch = realFetch; });

const DOI = { ttlDays: 7, resendMinSeconds: 60, maxSendsPerAddress: 3 };
const setup = () => {
  const x = d1();
  x.env = { DB: x.DB, BOOKING_LINK_SECRET: 't26-secret-for-tests', TURNSTILE_SECRET_KEY: 's', IP_SALT: 'salt' };
  x.post = (path, body) => worker.fetch(new Request('https://leads.internal' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), x.env, { waitUntil() {} });
  x.signup = (o = {}) => x.post('/lead', { email: 'a@example.com', source: 'demo', host: 'demo.com', consentVersion: 'v2', consentChecked: true, consentText: 'Yes, email me news.', token: 'tok', siteKey: 'k', ip: '1.2.3.4', ua: 'UA', page: 'https://demo.com/', doi: DOI, ...o });
  x.list = async () => (await worker.fetch(new Request('https://leads.internal/leads?format=json'), x.env, { waitUntil() {} })).json();
  x.row = (email) => x.db.prepare('SELECT * FROM leads WHERE email = ?').get(email);
  x.status = (email) => x.row(email)?.status;
  x.apply = () => x.db.exec(MIGRATION);
  x.states = () => Object.fromEntries(x.db.prepare('SELECT status, COUNT(*) AS n FROM leads GROUP BY status').all().map((r) => [r.status, r.n]));
  return x;
};

// Legacy rows as they exist before 0014: inserted without a status, so the 0006 default made them 'confirmed'.
const legacy = (x, email, source = 'demo', extra = '') =>
  x.db.prepare(`INSERT INTO leads (email, source, consent_version${extra ? ', ' + extra.split('=')[0].trim() : ''}) VALUES (?, ?, 'v1'${extra ? ', ' + extra.split('=')[1].trim() : ''})`).run(email, source);

async function seedMix(x) {
  legacy(x, 'legacy1@example.com', 'demo');
  legacy(x, 'legacy2@example.com', 'other');
  legacy(x, 'pilot@example.com', 'hipowerinc', "phone = '+12025550143'");
  // A real double opt-in confirmation.
  await x.signup({ email: 'doi@example.com', ip: '2.2.2.2' });
  x.db.prepare("UPDATE leads SET status = 'confirmed', confirmed_at = '2026-12-17T00:00:00.000Z', doi_nonce = NULL WHERE email = 'doi@example.com'").run();
  // Confirmed through double opt-in but confirmed_at lost: the ledger 'confirm' row still protects it.
  legacy(x, 'ledger@example.com', 'demo');
  const lid = x.row('ledger@example.com').id;
  x.db.prepare("INSERT INTO consent_events (lead_id, event, source, created_at) VALUES (?, 'confirm', 'demo', '2026-12-17T00:00:00.000Z')").run(lid);
  legacy(x, 'gone@example.com', 'demo');
  x.db.prepare("UPDATE leads SET status = 'unsubscribed' WHERE email = 'gone@example.com'").run();
  legacy(x, 'bounced@example.com', 'demo');
  x.db.prepare("UPDATE leads SET status = 'suppressed' WHERE email = 'bounced@example.com'").run();
  await x.signup({ email: 'pending@example.com', ip: '3.3.3.3' });
}

test('0014 moves legacy confirmed email signups to pending and leaves DOI-confirmed, pilot, unsubscribed, suppressed and pending rows alone', async () => {
  const x = setup();
  await seedMix(x);
  assert.equal(x.status('legacy1@example.com'), 'confirmed', 'precondition: the 0006 default');
  const before = x.states();
  x.apply();
  assert.equal(x.status('legacy1@example.com'), 'pending');
  assert.equal(x.status('legacy2@example.com'), 'pending');
  assert.equal(x.status('doi@example.com'), 'confirmed');
  assert.equal(x.status('ledger@example.com'), 'confirmed');
  assert.equal(x.status('pilot@example.com'), 'confirmed');
  assert.equal(x.status('gone@example.com'), 'unsubscribed');
  assert.equal(x.status('bounced@example.com'), 'suppressed');
  assert.equal(x.status('pending@example.com'), 'pending');
  assert.equal(x.row('legacy1@example.com').confirmed_at, null);
  assert.equal(x.row('legacy1@example.com').doi_nonce, null, 'no live token: an old link cannot confirm it');
  const after = x.states();
  assert.equal(after.confirmed, before.confirmed - 2);
  assert.equal(after.pending, before.pending + 2);
  // Migrated rows are not leads: the owner list and stats skip them.
  const list = await x.list();
  const emails = list.leads.map((l) => l.email);
  assert.ok(!emails.includes('legacy1@example.com') && !emails.includes('legacy2@example.com'));
  assert.equal(list.stats.total, after.confirmed);
});

test('0014 never marks any row confirmed (zero unconfirmed rows become confirmed)', async () => {
  const x = setup();
  await seedMix(x);
  const confirmedBefore = new Set(x.db.prepare("SELECT id FROM leads WHERE status = 'confirmed'").all().map((r) => r.id));
  x.apply();
  for (const r of x.db.prepare("SELECT id FROM leads WHERE status = 'confirmed'").all()) assert.ok(confirmedBefore.has(r.id), 'row ' + r.id + ' became confirmed');
  const sql = MIGRATION.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  assert.doesNotMatch(sql, /\bSET\b(?:(?!\bWHERE\b)[\s\S])*'confirmed'/i, 'the migration never assigns confirmed');
  assert.doesNotMatch(sql, /\b(DELETE|DROP|INSERT)\b/i);
});

test('0014 is idempotent: a second and third run change nothing', async () => {
  const x = setup();
  await seedMix(x);
  x.apply();
  const snap = () => JSON.stringify(x.db.prepare('SELECT * FROM leads ORDER BY id').all());
  const once = snap();
  x.apply();
  x.apply();
  assert.equal(snap(), once);
  assert.equal(x.db.prepare(`SELECT COUNT(*) AS n FROM leads WHERE ${legacyWhere()}`).get().n, 0, 'nothing left to migrate');
});

test('dry run reports counts only, matches what 0014 changes, and writes nothing', async () => {
  const x = setup();
  await seedMix(x);
  const snap = JSON.stringify(x.db.prepare('SELECT * FROM leads ORDER BY id').all());
  const dry = dryRun(x.db);
  assert.equal(JSON.stringify(x.db.prepare('SELECT * FROM leads ORDER BY id').all()), snap, 'dry run is read-only');
  assert.equal(dry.wouldMoveToPending, 2);
  assert.deepEqual(dry.bySource, { demo: 1, other: 1 });
  assert.equal(dry.keptPilot, 1);
  assert.equal(dry.unsubscribedOrSuppressed, 2);
  assert.doesNotMatch(JSON.stringify(dry), /@/, 'no addresses in the dry-run report');
  const confirmedBefore = x.states().confirmed;
  x.apply();
  assert.equal(confirmedBefore - x.states().confirmed, dry.wouldMoveToPending);
  assert.equal(dryRun(x.db).wouldMoveToPending, 0);
});

test('dry-run CLI opens the database read-only and refuses --apply', async () => {
  const dir = mkdtempSync(join(tmpdir(), 't26-'));
  try {
    const file = join(dir, 'leads.sqlite');
    const db = new DatabaseSync(file);
    for (const f of readdirSync(MIG_DIR).filter((f) => f.endsWith('.sql') && !f.startsWith('0014')).sort()) db.exec(readFileSync(new URL(f, MIG_DIR), 'utf8'));
    db.exec("INSERT INTO leads (email, source, consent_version) VALUES ('legacy@example.com', 'demo', 'v1')");
    db.close();
    const { execFileSync } = await import('node:child_process');
    const script = fileURLToPath(new URL('../scripts/t26-legacy-pending.mjs', import.meta.url));
    const out = JSON.parse(execFileSync(process.execPath, [script, '--db', file], { encoding: 'utf8' }));
    assert.equal(out.wouldMoveToPending, 1);
    assert.throws(() => execFileSync(process.execPath, [script, '--db', file, '--apply'], { stdio: 'pipe' }));
    const check = new DatabaseSync(file, { readOnly: true });
    assert.equal(check.prepare("SELECT status FROM leads").get().status, 'confirmed', 'CLI did not write');
    check.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a migrated address confirms only through double opt-in: signing up again mails a fresh code, and the code confirms it', async () => {
  const x = setup();
  legacy(x, 'legacy1@example.com', 'demo');
  x.apply();
  const r = await (await x.signup({ email: 'legacy1@example.com' })).json();
  assert.equal(r.ok, true);
  assert.ok(r.doi?.code, 'a fresh verification code is issued for the pending row');
  assert.equal(x.status('legacy1@example.com'), 'pending', 'still not confirmed before the code is used');
  const c = await x.post('/doi/code', { email: 'legacy1@example.com', source: 'demo', code: r.doi.code });
  assert.equal((await c.json()).state, 'confirmed');
  assert.equal(x.status('legacy1@example.com'), 'confirmed');
  x.apply();
  assert.equal(x.status('legacy1@example.com'), 'confirmed', 'a later run leaves the confirmed row alone');
});

test('a plain email signup without double opt-in is stored pending, not confirmed, and is not listed as a lead', async () => {
  const x = setup();
  const r = await x.signup({ doi: undefined, email: 'plain@example.com' });
  assert.deepEqual(await r.json(), { ok: true });
  assert.equal(x.status('plain@example.com'), 'pending');
  assert.equal((await x.list()).stats.total, 0);
});

test('a pilot request (phone, service, ZIP) without double opt-in stays confirmed', async () => {
  const x = setup();
  await x.signup({ doi: undefined, email: 'pilot@example.com', phone: '+12025550143', service: 'Lighting', zip: '92101' });
  assert.equal(x.status('pilot@example.com'), 'confirmed');
});

// ---- repository checks: no ad-hoc per-site lead endpoints, one PendingBusiness waitlist write path ----
const SKIP = new Set(['node_modules', 'dist', '.nx', 'coverage', '.wrangler', '.git', '.tabnine']);
const TEXT = /\.(ts|tsx|js|mjs|cjs|html|svelte|astro|json|toml)$/;
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const full = join(dir, name);
    let st;
    try { st = statSync(full); } catch { continue; } // broken symlink (e.g. tool caches) is not source
    if (st.isDirectory()) walk(full, out);
    else if (TEXT.test(name)) out.push(full);
  }
  return out;
}
// The generated PM view quotes retired routes from briefs, e.g. the old
// waitlist endpoint. Keep scanning every application handler and configuration.
const appFiles = () => walk(join(ROOT, 'apps')).filter((f) =>
  !/[\\/](basenative-framework|greenput-platform)[\\/]/.test(f)
  && !/[\\/]pm[\\/]pm\.generated\.js$/.test(f));

test('no site writes leads itself: INSERT INTO leads / waitlist lives only in services/leads', () => {
  const hits = [];
  for (const f of [...appFiles(), ...walk(join(ROOT, 'libs'))]) {
    if (/[\\/]test[\\/]|\.test\./.test(f)) continue;
    if (/INSERT\s+(OR\s+\w+\s+)?INTO\s+(leads|waitlist|subscribers|signups)\b/i.test(readFileSync(f, 'utf8'))) hits.push(relative(ROOT, f));
  }
  assert.deepEqual(hits, []);
});

test('no ad-hoc per-site lead endpoint remains: sites route signups only through the shared GreenPut /api/lead', () => {
  const hits = [];
  for (const f of appFiles()) {
    const text = readFileSync(f, 'utf8');
    if (/['"`]\/api\/(leads|signup|subscribe|newsletter|join|waitlist)\b/.test(text)) hits.push(relative(ROOT, f));
  }
  assert.deepEqual(hits, []);
  // Every public apex is either a GreenPut tenant Worker (createTenant) or a retired tenant served by gp-tenant-site (submitLead).
  const entries = readdirSync(join(ROOT, 'apps')).flatMap((app) => ['www/src/index.js', 'src/index.js'].map((p) => join(ROOT, 'apps', app, p))).filter((p) => { try { return statSync(p).isFile(); } catch { return false; } });
  const tenantsDir = join(ROOT, 'services/tenant-site/tenants');
  const retiredTenants = readdirSync(tenantsDir).filter((d) => { try { return statSync(join(tenantsDir, d, 'content.json')).isFile(); } catch { return false; } });
  assert.ok(entries.length + retiredTenants.length >= 11, `found ${entries.length} site entries + ${retiredTenants.length} retired tenants`);
  for (const e of entries) assert.match(readFileSync(e, 'utf8'), /createTenant\b/, relative(ROOT, e) + ' uses createTenant');
  assert.match(readFileSync(join(ROOT, 'services/tenant-site/src/index.js'), 'utf8'), /submitLead\b/, 'tenant-site uses submitLead');
});

test('PendingBusiness waitlist: single write path through the GreenPut signup into dl-leads', () => {
  const pb = join(ROOT, 'apps/pendingbusiness');
  const routeDir = join(pb, 'private/workspace/worker/src/routes');
  assert.ok(!readdirSync(routeDir).includes('waitlist.ts'), 'the app waitlist route module is gone');
  const needle = 'api/' + 'waitlist';
  const callers = walk(pb).filter((f) => !/[\\/](test|pm)[\\/]|\.test\./.test(f) && readFileSync(f, 'utf8').includes(needle)).map((f) => relative(ROOT, f));
  assert.deepEqual(callers, []);
  const writers = walk(pb).filter((f) => /INSERT\s+INTO\s+waitlist/i.test(readFileSync(f, 'utf8'))).map((f) => relative(ROOT, f));
  assert.deepEqual(writers, [], 'nothing writes the app waitlist table');
  assert.match(readFileSync(join(ROOT, 'services/tenant-site/src/index.js'), 'utf8'), /submitLead\b/, 'the pendingbusiness.com apex uses the GreenPut signup');
  const pbContent = JSON.parse(readFileSync(join(ROOT, 'services/tenant-site/tenants/pendingbusiness/content.json'), 'utf8'));
  assert.equal(pbContent.signup?.enabled, true, 'pendingbusiness tenant config enables signup');
  const toml = readFileSync(join(ROOT, 'services/tenant-site/wrangler.toml'), 'utf8');
  assert.match(toml, /binding\s*=\s*"LEADS"/, 'the apex reaches dl-leads through the LEADS binding');
  assert.match(toml, /pendingbusiness\.com\/\*/, 'pendingbusiness.com routes to gp-tenant-site');
});
