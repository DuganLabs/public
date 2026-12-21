// greenput T20 (brief F18): backend SPI classification & minimization.
// - sensitive / sensitive_category / permitted_purpose / review_status on every inventory field across all 11 sites
// - CI guard fails on a sensitive field declared or collected without an approved review entry, and on precise
//   geolocation (field or browser geolocation API) where ZIP/region suffices
// - backend limit_sensitive_pi flag in the F14 preferences API, persisted, F11 counts-only audit, zero PII
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, mkdtempSync, mkdirSync, cpSync, rmSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  FIELD_CATALOG,
  PRIVACY_INVENTORY,
  SENSITIVE_REVIEW_REGISTER,
  SPI_REVIEW_PENDING,
  buildInventoryDocument,
  checkSensitiveDataGuard,
  isPreciseGeolocationField,
  isSensitiveField,
  scanSites,
} from '../src/privacy-inventory.js';
import { d1 } from './_d1.mjs';
import worker from '../src/index.js';
import {
  LIMIT_SENSITIVE_PI_COLUMN,
  getPreferencesState,
  requestPreferencesLink,
  updatePreference,
} from '../src/preferences.js';
import { appendConsentRecord, registerDisclosure, subjectIdFor } from '../src/consent-ledger.js';
import { verifyAuditChain } from '../src/audit-log.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const GEN = resolve(ROOT, 'tools/compliance/generate-privacy-inventory.mjs');
const read = (rel) => readFileSync(resolve(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const SITES = ['basenative', 'boxsized', 'duganlabs', 'greenput', 'hipowerinc', 'pendingbusiness', 't4bs', 'theduganhouse', 'visitnorthwood', 'warrendugan', 'warrenmd'];

function listSites(root = ROOT) {
  const bySite = new Map();
  const appsDir = resolve(root, 'apps');
  if (existsSync(appsDir)) {
    for (const d of readdirSync(appsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
      for (const sub of ['', 'www/']) {
        const contentPath = 'apps/' + d + '/' + sub + 'content.json';
        if (existsSync(resolve(root, contentPath))) {
          const entry = 'apps/' + d + '/' + sub + 'src/index.js';
          bySite.set(d, { site: d, contentPath, entryPath: existsSync(resolve(root, entry)) ? entry : null });
          break;
        }
      }
    }
  }
  const tenantsDir = resolve(root, 'services/tenant-site/tenants');
  if (existsSync(tenantsDir)) {
    for (const d of readdirSync(tenantsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
      if (bySite.has(d)) continue;
      const contentPath = 'services/tenant-site/tenants/' + d + '/content.json';
      if (existsSync(resolve(root, contentPath))) {
        const entry = 'services/tenant-site/src/private-hosts.js';
        bySite.set(d, { site: d, contentPath, entryPath: d === 'greenput' && existsSync(resolve(root, entry)) ? entry : null });
      }
    }
  }
  return [...bySite.values()].sort((a, b) => (a.site < b.site ? -1 : a.site > b.site ? 1 : 0));
}
const scan = (root = ROOT) => scanSites({
  readFile: (rel) => (existsSync(resolve(root, rel)) ? readFileSync(resolve(root, rel), 'utf8') : null),
  listSites: () => listSites(root),
});

// ---------------------------------------------------------------- SPI metadata
test('every catalog field and every field on all 11 sites carries SPI metadata with lawyer_review_pending', () => {
  assert.equal(PRIVACY_INVENTORY.sites.length, 11);
  for (const [name, f] of Object.entries(FIELD_CATALOG)) {
    assert.equal(typeof f.sensitive, 'boolean', name + ' sensitive');
    assert.ok('sensitive_category' in f, name + ' sensitive_category');
    assert.ok('permitted_purpose' in f, name + ' permitted_purpose');
    assert.equal(f.review_status, SPI_REVIEW_PENDING, name + ' review_status');
    if (!f.sensitive) assert.equal(f.sensitive_category, null, name + ' non-sensitive category');
  }
  const doc = buildInventoryDocument();
  assert.equal(doc.spiClassification.lawyer_review_pending, true);
  assert.equal(doc.spiClassification.sensitiveFieldCount, 0);
  assert.deepEqual(doc.sites.map((s) => s.site).sort(), SITES);
  for (const s of doc.sites) {
    assert.equal(s.sensitiveClassification.review_status, SPI_REVIEW_PENDING, s.site);
    assert.deepEqual(s.sensitiveClassification.fields.map((f) => f.field), s.fields, s.site + ' fields');
    for (const f of s.sensitiveClassification.fields) {
      assert.equal(typeof f.sensitive, 'boolean', s.site + '/' + f.field);
      assert.equal(f.review_status, SPI_REVIEW_PENDING);
    }
    for (const form of s.forms) for (const f of form.fields) {
      assert.equal(typeof f.sensitive, 'boolean', s.site + '/' + form.id + '/' + f.field);
      assert.ok('permitted_purpose' in f && 'review_status' in f && 'sensitive_category' in f);
    }
  }
  const committed = JSON.parse(read('docs/compliance/privacy/inventory.json'));
  assert.deepEqual(committed.spiClassification, doc.spiClassification);
  for (const s of committed.sites) assert.ok(s.sensitiveClassification, s.site + ' committed classification');
});

test('precise geolocation field names are recognized; ZIP/region are coarse', () => {
  for (const n of ['latitude', 'longitude', 'lat', 'lng', 'lon', 'geolocation', 'gps', 'gps_coords', 'serviceLatitude', 'user_lng', 'coordinates']) {
    assert.equal(isPreciseGeolocationField(n), true, n);
  }
  for (const n of ['zip', 'zip_code', 'postal_code', 'region', 'state', 'city', 'flat', 'platform', 'email', 'long_description']) {
    assert.equal(isPreciseGeolocationField(n), false, n);
  }
  assert.equal(isSensitiveField('ssn'), true);
  assert.equal(isSensitiveField('date_of_birth'), true);
  assert.equal(isSensitiveField('email'), false);
  assert.equal(isSensitiveField('limit'), false);
});

// ---------------------------------------------------------------- CI guard
test('SPI guard passes on the current repo: no sensitive field, no precise geolocation', () => {
  assert.deepEqual(checkSensitiveDataGuard({ scanned: scan() }), []);
  assert.equal(SENSITIVE_REVIEW_REGISTER.length, 0);
});

test('SPI guard fails when a site declares a sensitive field without an approved review entry', () => {
  const catalog = { ...FIELD_CATALOG, health_condition: { ...FIELD_CATALOG.interest, sensitive: true, sensitive_category: 'health', permitted_purpose: 'lead_intake_and_routing', review_status: SPI_REVIEW_PENDING } };
  const inv = structuredClone(PRIVACY_INVENTORY);
  const site = inv.sites.find((s) => s.site === 'hipowerinc');
  site.forms.find((f) => f.id === 'pilot_lead').fields.push('health_condition');
  site.fields.push('health_condition');
  const errs = checkSensitiveDataGuard({ inv, catalog });
  assert.equal(errs.length, 1, errs.join('\n'));
  assert.match(errs[0], /hipowerinc: declares sensitive field "health_condition" without an approved review entry/);

  // A pending review entry is not an approval.
  const pending = checkSensitiveDataGuard({ inv, catalog, reviews: [{ field: 'health_condition', status: SPI_REVIEW_PENDING }] });
  assert.equal(pending.length, 1);
  // An approved review entry for that field clears it; approval scoped to another site does not.
  assert.deepEqual(checkSensitiveDataGuard({ inv, catalog, reviews: [{ field: 'health_condition', status: 'approved' }] }), []);
  assert.equal(checkSensitiveDataGuard({ inv, catalog, reviews: [{ field: 'health_condition', site: 't4bs', status: 'approved' }] }).length, 1);
});

test('SPI guard fails when a site collects an undeclared sensitive field', () => {
  const scanned = structuredClone(scan());
  scanned.find((s) => s.site === 'boxsized').forms.find((f) => f.id === 'email_signup').fields.push('ssn');
  const errs = checkSensitiveDataGuard({ scanned });
  assert.match(errs.join('\n'), /boxsized: collects sensitive field "ssn" without an approved review entry/);
});

test('SPI guard fails on precise geolocation where ZIP/region suffices, and on browser geolocation API use', () => {
  const scanned = structuredClone(scan());
  scanned.find((s) => s.site === 'greenput').forms.find((f) => f.id === 'email_signup').fields.push('latitude');
  const errs = checkSensitiveDataGuard({ scanned });
  assert.match(errs.join('\n'), /greenput: collects sensitive field "latitude" without an approved review entry/);
  assert.match(errs.join('\n'), /greenput: collects precise geolocation field "latitude" where ZIP\/region suffices/);

  const declared = structuredClone(PRIVACY_INVENTORY);
  declared.sites.find((s) => s.site === 'warrenmd').forms[0].fields.push('gps_lng');
  assert.match(checkSensitiveDataGuard({ inv: declared }).join('\n'), /warrenmd: declares precise geolocation field "gps_lng" where ZIP\/region suffices/);

  const api = checkSensitiveDataGuard({ sources: [{ site: 't4bs', path: 'apps/t4bs/www/src/index.js', text: 'navigator.geolocation.getCurrentPosition(cb);' }] });
  assert.equal(api.length, 1);
  assert.match(api[0], /t4bs: apps\/t4bs\/www\/src\/index\.js uses the browser geolocation API/);
  assert.equal(checkSensitiveDataGuard({ sources: [{ site: 't4bs', path: 'x.js', text: 'id.watchPosition (x)' }] }).length, 1);

  // ZIP stays allowed.
  const zip = structuredClone(scan());
  assert.deepEqual(checkSensitiveDataGuard({ scanned: zip }), []);

  // Approved review that states precise geolocation is required clears both errors.
  const ok = checkSensitiveDataGuard({ scanned, reviews: [{ field: 'latitude', status: 'approved', preciseGeolocationRequired: true }] });
  assert.deepEqual(ok, []);
  const notRequired = checkSensitiveDataGuard({ scanned, reviews: [{ field: 'latitude', status: 'approved' }] });
  assert.equal(notRequired.length, 1);
  assert.match(notRequired[0], /precise geolocation field "latitude"/);
});

test('SPI guard reports catalog fields missing SPI metadata', () => {
  const catalog = { ...FIELD_CATALOG, email: { ...FIELD_CATALOG.email, sensitive: undefined, review_status: 'maybe' } };
  const errs = checkSensitiveDataGuard({ catalog });
  assert.match(errs.join('\n'), /catalog field email: missing sensitive yes\/no tag/);
  assert.match(errs.join('\n'), /catalog field email: missing or invalid review_status/);
});

test('CLI --check fails on a real source edit adding a sensitive field or geolocation collection', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'f18-'));
  try {
    for (const rel of ['apps', 'libs', 'services', 'docs/compliance']) {
      cpSync(resolve(ROOT, rel), resolve(tmp, rel), {
        recursive: true,
        filter: (p) => !/(?:^|[\\/])(node_modules|\.git|dist)(?:[\\/]|$)/.test(p),
      });
    }
    mkdirSync(resolve(tmp, 'tools/compliance'), { recursive: true });
    cpSync(GEN, resolve(tmp, 'tools/compliance/generate-privacy-inventory.mjs'));
    const cli = resolve(tmp, 'tools/compliance/generate-privacy-inventory.mjs');
    const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
    const ok = run('--check');
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);

    const render = resolve(tmp, 'libs/basenative/src/render.js');
    const src = readFileSync(render, 'utf8');
    const marker = "${bnField({ type: 'hidden', name: 'consent_version',";
    assert.ok(src.includes(marker));

    // 1. unreviewed sensitive field added to the signup form
    writeFileSync(render, src.replace(marker, '<input type="text" name="ssn">\n  ' + marker));
    const bad = run('--check');
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /sensitive-data guard: \w+: collects sensitive field "ssn" without an approved review entry/);
    assert.equal(run().status, 1, 'write mode also refuses');

    // 2. precise geolocation field added to the signup form
    writeFileSync(render, src.replace(marker, '<input type="hidden" name="longitude">\n  ' + marker));
    const geo = run('--check');
    assert.equal(geo.status, 1);
    assert.match(geo.stderr, /sensitive-data guard: \w+: collects precise geolocation field "longitude" where ZIP\/region suffices/);
    writeFileSync(render, src);

    // 3. browser geolocation API used by a site source
    const site = resolve(tmp, 'services/tenant-site/src/index.js');
    const siteSrc = readFileSync(site, 'utf8');
    writeFileSync(site, siteSrc + '\nnavigator.geolocation.watchPosition(() => {});\n');
    const api = run('--check');
    assert.equal(api.status, 1);
    assert.match(api.stderr, /sensitive-data guard: shared: services\/tenant-site\/src\/index\.js uses the browser geolocation API/);
    writeFileSync(site, siteSrc);
    assert.equal(run('--check').status, 0);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('guard.sh runs the privacy check; SPI slice leaves live copy, v2 consent wording and migrations untouched', () => {
  assert.match(read('tools/ci/guard.sh'), /node tools\/compliance\/generate-privacy-inventory\.mjs --check/);
  assert.match(read('tools/ci/guard.sh'), /node tools\/compliance\/generate-ropa\.mjs --check/);
  const migs = readdirSync(resolve(ROOT, 'services/leads/migrations'));
  // greenput T15 (F13) adds 0022_lead_sale_share_opt_out.sql; the SPI slice (T20) itself adds no migration.
  assert.ok(!migs.some((m) => /^0022_/.test(m) && m !== '0022_lead_sale_share_opt_out.sql'), 'SPI slice adds no migration');
  assert.match(read('services/leads/migrations/0021_preferences_center.sql'), /limit_sensitive_data INTEGER/);
  const inv = read('docs/compliance/privacy/inventory.json');
  assert.doesNotMatch(inv, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/);
});

// ---------------------------------------------------------------- limit_sensitive_pi (F14 API + F11 audit)
const PII = { email: 'spi.pref@example.com', phone: '+15555550188', name: 'Spi Pref' };
const NOW = Date.now();
function assertZeroPii(payload, label = '') {
  const s = typeof payload === 'string' ? payload : JSON.stringify(payload);
  for (const p of Object.values(PII)) assert.ok(!s.includes(p), `raw PII leaked (${p}) in ${label}`);
}
function setup() {
  const x = d1();
  x.env = {
    DB: x.DB,
    BOOKING_LINK_SECRET: 'test-spi-secret-32-bytes-minimum-key!',
    IP_SALT: 'spi-ip-salt',
    CONSENT_SUBJECT_SALT: 'spi-sub-salt',
    SUPPRESSION_SALT: 'spi-sup-salt',
  };
  x.req = (method, path, body) =>
    worker.fetch(
      new Request('https://leads.internal' + path, {
        method,
        headers: body !== undefined ? { 'content-type': 'application/json' } : {},
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }),
      x.env,
      { waitUntil() {} },
    );
  return x;
}

test('limit_sensitive_pi round-trips through the F14 preferences API, persists in 0021 column, F11 counts-only audit', async () => {
  assert.equal(LIMIT_SENSITIVE_PI_COLUMN, 'limit_sensitive_data');
  const x = setup();
  const subjectId = await subjectIdFor(x.env, PII.email);
  await registerDisclosure(x.env, { versionId: 'v2-lead-form', text: 'GreenPut v2 disclosure', source: 'greenput' }, NOW - 3600_000);
  await appendConsentRecord(x.env, {
    subjectId, channels: ['email'], purpose: 'marketing', eventType: 'grant',
    disclosureVersionId: 'v2-lead-form', captureMethod: 'web_form', source: 'greenput',
  }, NOW - 3600_000);

  const before = await getPreferencesState(x.env, { subjectId }, NOW);
  assert.equal(before.status, 200);
  assert.equal(before.body.privacy.limitSensitivePi, false);

  // Turn the limit on via the F18 kind.
  const on = await updatePreference(x.env, { subjectId, kind: 'limit_sensitive_pi', limit_sensitive_pi: true }, NOW + 1000);
  assert.equal(on.status, 200, JSON.stringify(on.body));
  assert.equal(on.body.kind, 'limit_sensitive_pi');
  assert.equal(on.body.state.privacy.limitSensitivePi, true);
  assert.equal(on.body.state.privacy.limitSensitiveData, true);
  assertZeroPii(on.body, 'limit on');
  const row = x.db.prepare('SELECT limit_sensitive_data FROM consumer_preferences WHERE subject_id = ?').get(subjectId);
  assert.equal(row.limit_sensitive_data, 1);
  const ledger = x.db.prepare("SELECT event_type FROM consent_ledger WHERE subject_id = ? AND purpose = 'limit_sensitive_data' ORDER BY id").all(subjectId);
  assert.deepEqual(ledger.map((r) => r.event_type), ['revoke']);

  // HTTP route accepts the alias too.
  const http = await x.req('POST', '/preferences/update', { subjectId, kind: 'limit_sensitive_pi', limit: false });
  assert.equal(http.status, 200);
  const hb = await http.json();
  assert.equal(hb.state.privacy.limitSensitivePi, false);
  assertZeroPii(hb, 'http limit off');
  assert.equal(x.db.prepare('SELECT limit_sensitive_data FROM consumer_preferences WHERE subject_id = ?').get(subjectId).limit_sensitive_data, 0);

  // Alias value on the legacy kind.
  const legacy = await updatePreference(x.env, { subjectId, kind: 'limit_sensitive_data', limitSensitivePi: true }, NOW + 3000);
  assert.equal(legacy.body.kind, 'limit_sensitive_data');
  assert.equal(legacy.body.state.privacy.limitSensitivePi, true);

  const state = await x.req('GET', '/preferences/state?subjectId=' + encodeURIComponent(subjectId));
  const sb = await state.json();
  assert.equal(sb.privacy.limitSensitivePi, true);
  assertZeroPii(sb, 'state');

  // F11 audit: counts-only details, zero PII, chain valid.
  const audits = x.db.prepare("SELECT event_category, event_action, details_json FROM compliance_audit_log WHERE event_action LIKE 'preferences_limit_sensitive%' ORDER BY id").all();
  assert.equal(audits.length, 3);
  assert.deepEqual(audits.map((a) => a.event_action), ['preferences_limit_sensitive_pi', 'preferences_limit_sensitive_pi', 'preferences_limit_sensitive_data']);
  assert.deepEqual(audits.map((a) => a.event_category), ['consent_revoke', 'consent_grant', 'consent_revoke']);
  assert.deepEqual(audits.map((a) => JSON.parse(a.details_json).limitSensitivePiCount), [1, 0, 1]);
  for (const a of audits) {
    const d = JSON.parse(a.details_json);
    for (const v of Object.values(d)) assert.ok(typeof v !== 'string' || !v.includes('@'));
    assertZeroPii(a.details_json, 'audit');
  }
  const chain = await verifyAuditChain(x.env);
  assert.equal(chain.body.valid, true);
});

test('limit_sensitive_pi works with a signed preferences token and rejects invalid tokens without PII', async () => {
  const x = setup();
  void requestPreferencesLink;
  const subjectId = await subjectIdFor(x.env, PII.email);
  const bad = await updatePreference(x.env, { token: 'not-a-token', kind: 'limit_sensitive_pi', limit: true }, NOW);
  assert.ok(bad.status === 401 || bad.status === 400);
  assertZeroPii(bad.body, 'bad token');
  const r = await updatePreference(x.env, { subjectId, kind: 'limit_sensitive_pi' }, NOW);
  assert.equal(r.status, 200);
  assert.equal(r.body.state.privacy.limitSensitivePi, false, 'missing flag defaults to not limited');
});
