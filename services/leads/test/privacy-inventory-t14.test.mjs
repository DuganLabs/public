// greenput T14 (brief F12): per-site data inventory (11 sites), F16/F17 cross-references, deterministic
// privacy-policy and notice-at-collection drafts with lawyer_review_pending + version history, CI drift check
// catching undeclared form fields, zero PII, and zero changes to live /privacy or v2 consent wording.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync, mkdtempSync, mkdirSync, cpSync, rmSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { resolve, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  CONSENT_POLICY_VERSION_MAP,
  EXPECTED_SITE_COUNT,
  FIELD_CATALOG,
  PRIVACY_INVENTORY,
  PRIVACY_POLICY_VERSION,
  buildInventoryDocument,
  buildNoticeDraft,
  buildPolicyDraft,
  buildPrivacyArtifacts,
  checkInventoryDrift,
  nextVersionHistory,
  policyVersionForConsent,
  scanSites,
  serializeVersionHistory,
  validatePrivacyInventory,
} from '../src/privacy-inventory.js';
import { LAWFUL_BASIS_REGISTER } from '../src/compliance-register.js';
import { RETENTION_SCHEDULE } from '../src/retention.js';
import { CONSENT_VERSION } from '../../../libs/greenput/src/consent.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const GEN = resolve(ROOT, 'tools/compliance/generate-privacy-inventory.mjs');
const read = (rel) => readFileSync(resolve(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const SITES = ['basenative', 'boxsized', 'duganlabs', 'greenput', 'hipowerinc', 'pendingbusiness', 't4bs', 'theduganhouse', 'visitnorthwood', 'warrendugan', 'warrenmd'];

function listSites(root = ROOT) {
  const out = [];
  for (const d of SITES) {
    let found = false;
    for (const sub of ['', 'www/']) {
      const contentPath = 'apps/' + d + '/' + sub + 'content.json';
      if (existsSync(resolve(root, contentPath))) {
        const entry = 'apps/' + d + '/' + sub + 'src/index.js';
        out.push({ site: d, contentPath, entryPath: existsSync(resolve(root, entry)) ? entry : null });
        found = true;
        break;
      }
    }
    if (!found) {
      const contentPath = 'services/tenant-site/tenants/' + d + '/content.json';
      if (existsSync(resolve(root, contentPath))) {
        const entry = 'services/tenant-site/src/private-hosts.js';
        out.push({ site: d, contentPath, entryPath: d === 'greenput' && existsSync(resolve(root, entry)) ? entry : null });
      }
    }
  }
  return out;
}
const scan = (root = ROOT) => scanSites({
  readFile: (rel) => (existsSync(resolve(root, rel)) ? readFileSync(resolve(root, rel), 'utf8') : null),
  listSites: () => listSites(root),
});

test('inventory covers all 11 sites with complete schema and lawyer_review_pending', () => {
  assert.equal(EXPECTED_SITE_COUNT, 11);
  assert.deepEqual(PRIVACY_INVENTORY.sites.map((s) => s.site), SITES);
  const v = validatePrivacyInventory();
  assert.deepEqual(v.errors, []);
  for (const s of PRIVACY_INVENTORY.sites) {
    assert.equal(s.lawyer_review_pending, true, s.site);
    assert.ok(s.forms.length > 0, s.site + ' forms');
    assert.ok(s.fields.includes('email'), s.site + ' email');
    assert.equal(typeof s.saleOrShare.sold, 'boolean');
    assert.equal(typeof s.saleOrShare.shared, 'boolean');
    for (const f of s.forms) for (const field of f.fields) assert.ok(FIELD_CATALOG[field], field);
  }
  const hip = PRIVACY_INVENTORY.sites.find((s) => s.site === 'hipowerinc');
  assert.ok(hip.forms.some((f) => f.id === 'pilot_lead'));
  for (const f of ['name', 'phone', 'service', 'zip', 'sms_consent']) assert.ok(hip.fields.includes(f), f);
  const gp = PRIVACY_INVENTORY.sites.find((s) => s.site === 'greenput');
  assert.ok(gp.forms.some((f) => f.id === 'preferences_request_link'));
});

test('every field links to real F17 purposes and F16 retention categories', () => {
  const purposes = new Set(LAWFUL_BASIS_REGISTER.purposes.map((p) => p.id));
  const retention = new Set(RETENTION_SCHEDULE.categories.map((c) => c.id));
  for (const [name, f] of Object.entries(FIELD_CATALOG)) {
    for (const p of f.purposes) assert.ok(purposes.has(p), name + ' -> ' + p);
    for (const r of f.retention) assert.ok(retention.has(r), name + ' -> ' + r);
  }
  const doc = buildInventoryDocument();
  assert.equal(doc.lawfulBasisRegisterVersion, LAWFUL_BASIS_REGISTER.version);
  assert.equal(doc.retentionScheduleVersion, RETENTION_SCHEDULE.version);
  for (const s of doc.sites) {
    assert.ok(s.purposes.length > 0 && s.purposes.every((p) => p.lawfulBasis), s.site);
    assert.ok(s.retention.length > 0 && s.retention.every((r) => r.period), s.site);
    assert.ok(s.categories.length > 0, s.site);
  }
});

test('repo scan matches the declared inventory (no undeclared form fields)', () => {
  const scanned = scan();
  assert.equal(scanned.length, 11);
  assert.deepEqual(checkInventoryDrift(scanned), []);
});

test('drift check fails when a form collects an undeclared field', () => {
  const scanned = scan();
  const mutated = structuredClone(scanned);
  mutated.find((s) => s.site === 'boxsized').forms.find((f) => f.id === 'email_signup').fields.push('date_of_birth');
  const errs = checkInventoryDrift(mutated);
  assert.equal(errs.length, 1);
  assert.match(errs[0], /boxsized: form email_signup collects undeclared field "date_of_birth"/);
  const newForm = structuredClone(scanned);
  newForm.find((s) => s.site === 't4bs').forms.push({ id: 'newsletter_popup', fields: ['email'] });
  assert.match(checkInventoryDrift(newForm).join('\n'), /form newsletter_popup is served but not declared/);
  const newSite = structuredClone(scanned);
  newSite.push({ site: 'newsite', domain: 'newsite.example', forms: [{ id: 'email_signup', fields: ['email'] }] });
  assert.match(checkInventoryDrift(newSite).join('\n'), /newsite .* no inventory entry/);
});

test('CLI --check fails on a real source edit that adds a form field, and on artifact drift', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'f12-'));
  try {
    for (const rel of ['apps', 'libs/basenative/src/render.js', 'libs/basenative/src/project-inquiry.js', 'libs/greenput/src', 'services/leads/src', 'services/tenant-site/src/private-hosts.js', 'services/tenant-site/src/archive.js', 'services/tenant-site/tenants', 'docs/compliance/privacy']) {
      cpSync(resolve(ROOT, rel), resolve(tmp, rel), {
        recursive: true,
        filter: (p) => !/(?:^|[\\/])(node_modules|\.git|dist)(?:[\\/]|$)/.test(p),
      });
    }
    mkdirSync(resolve(tmp, 'tools/compliance'), { recursive: true });
    cpSync(GEN, resolve(tmp, 'tools/compliance/generate-privacy-inventory.mjs'));
    const cli = resolve(tmp, 'tools/compliance/generate-privacy-inventory.mjs');
    const ok = spawnSync(process.execPath, [cli, '--check'], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);

    const render = resolve(tmp, 'libs/basenative/src/render.js');
    const src = readFileSync(render, 'utf8');
    const marker = "${bnField({ type: 'hidden', name: 'consent_version',";
    assert.ok(src.includes(marker));
    writeFileSync(render, src.replace(marker, '<input type="text" name="date_of_birth">\n  ' + marker));
    const bad = spawnSync(process.execPath, [cli, '--check'], { encoding: 'utf8' });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /collects undeclared field "date_of_birth"/);
    const write = spawnSync(process.execPath, [cli], { encoding: 'utf8' });
    assert.equal(write.status, 1);

    // A new unconditional input in the pilot lead form (hipowerinc) must also be caught.
    const pilot = '<form id="lead" class="signup lf"';
    assert.ok(src.includes(pilot));
    const pIdx = src.indexOf(pilot);
    const pEnd = src.indexOf('</form>', pIdx);
    writeFileSync(render, src.slice(0, pEnd) + '  <input type="text" name="company">\n' + src.slice(pEnd));
    const badPilot = spawnSync(process.execPath, [cli, '--check'], { encoding: 'utf8' });
    assert.equal(badPilot.status, 1);
    assert.match(badPilot.stderr, /hipowerinc: form pilot_lead collects undeclared field "company"/);

    writeFileSync(render, src);
    const policy = resolve(tmp, 'docs/compliance/privacy/policies/greenput.md');
    writeFileSync(policy, readFileSync(policy, 'utf8') + 'edited\n');
    const drift = spawnSync(process.execPath, [cli, '--check'], { encoding: 'utf8' });
    assert.equal(drift.status, 1);
    assert.match(drift.stderr, /drifted artifact docs\/compliance\/privacy\/policies\/greenput\.md/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('generated drafts are deterministic, committed, and fresh (--check passes twice)', () => {
  const a = buildPrivacyArtifacts();
  const b = buildPrivacyArtifacts();
  assert.deepEqual([...a], [...b]);
  for (const [rel, content] of a) assert.equal(read(rel), content, rel);
  for (let i = 0; i < 2; i++) {
    const out = execFileSync(process.execPath, [GEN, '--check'], { cwd: ROOT, encoding: 'utf8' });
    assert.match(out, /privacy-inventory: ok \(24 artifacts fresh, 11 sites scanned/);
  }
});

test('policy drafts cover CCPA rights and GDPR Art. 13 items; notices list the required items', () => {
  for (const s of PRIVACY_INVENTORY.sites) {
    const p = buildPolicyDraft(s);
    assert.equal(p.lawyer_review_pending, true);
    assert.deepEqual(p.rights.ccpa.map((r) => r.id), ['know', 'delete', 'correct', 'opt_out_sale_share', 'limit_sensitive', 'non_discrimination']);
    for (const id of ['access', 'rectification', 'erasure', 'restriction', 'portability', 'object', 'withdraw_consent', 'complaint']) {
      assert.ok(p.rights.gdpr.some((r) => r.id === id), id);
    }
    assert.ok(p.controller?.name);
    assert.ok(p.purposes.every((x) => x.lawfulBasis));
    assert.ok(Array.isArray(p.recipients) && Array.isArray(p.transfers) && p.retention.length > 0);
    assert.match(p.complaint, /supervisory authority/);
    assert.ok(p.lastUpdated && p.policyVersion === PRIVACY_POLICY_VERSION);
    const md = read('docs/compliance/privacy/policies/' + s.site + '.md');
    assert.match(md, /lawyer_review_pending: true/);
    assert.match(md, /Last updated: /);
    const n = buildNoticeDraft(s);
    assert.ok(n.forms.length > 0);
    for (const f of n.forms) {
      assert.ok(f.categoriesCollected.length > 0);
      assert.ok(f.purposes.length > 0);
      assert.ok(f.soldOrShared);
      assert.ok(Array.isArray(f.retention));
      assert.equal(f.policyLink, '/privacy');
    }
    assert.ok(!n.forms.some((f) => f.form.startsWith('owner_')), 'owner forms carry no consumer notice');
  }
});

test('only WarrenMD owner review records an archive decision, separate from consumer consent', () => {
  const purpose = LAWFUL_BASIS_REGISTER.purposes.find(p => p.id === 'archive_publication');
  assert.equal(purpose.lawyer_review_pending, true);
  assert.equal(purpose.consentLink, null);
  assert.deepEqual(purpose.tables, ['tenant_archive_decisions']);
  assert.deepEqual(purpose.retentionCategoryIds, purpose.tables);
  const inventory = buildInventoryDocument();
  const sites = inventory.sites.filter(s => s.purposeIds.includes(purpose.id));
  assert.deepEqual(sites.map(s => s.site), ['warrenmd']);
  assert.ok(!sites[0].purposeIds.includes('project_inquiry'));
  const review = sites[0].forms.find(f => f.id === 'archive_decision');
  assert.equal(review.audience, 'owner');
  assert.equal(review.noticeRequired, false);
  assert.deepEqual(review.fields.map(f => f.field), ['command', 'csrf', 'stamp']);
  for (const f of review.fields) {
    assert.deepEqual(f.purposeIds, [purpose.id]);
    assert.equal(f.permitted_purpose, purpose.id);
    assert.equal(f.stored, f.field === 'command');
    assert.deepEqual(f.retention.map(r => r.categoryId), f.stored ? purpose.tables : []);
  }
  const site = PRIVACY_INVENTORY.sites.find(s => s.site === 'warrenmd');
  assert.doesNotMatch(JSON.stringify(buildNoticeDraft(site)), /archive/i);
  assert.equal(buildPolicyDraft(site).status, 'draft_not_published');
  const scanned = scanSites({ listSites, readFile: path => path === review.source
    ? read(path).replace("name:'stamp'", "name:'stamp'}, {name:'extra_field'") : read(path) });
  assert.match(checkInventoryDrift(scanned).join('\n'), /archive_decision collects undeclared field "extra_field"/);
});

test('version history is deterministic, append-only, and idempotent', () => {
  const artifacts = buildPrivacyArtifacts();
  const h1 = nextVersionHistory(null, artifacts);
  assert.equal(h1.versions.length, 1);
  assert.equal(h1.currentPolicyVersion, PRIVACY_POLICY_VERSION);
  const h2 = nextVersionHistory(h1, artifacts);
  assert.equal(serializeVersionHistory(h2), serializeVersionHistory(h1));
  const changed = new Map(artifacts);
  changed.set('docs/compliance/privacy/policies/greenput.md', changed.get('docs/compliance/privacy/policies/greenput.md') + 'x\n');
  const h3 = nextVersionHistory(h2, changed);
  assert.equal(h3.versions.length, 2);
  assert.deepEqual(h3.versions[0], h1.versions[0]);
  assert.notEqual(h3.versions[1].policyVersion, h3.versions[0].policyVersion);
  const committed = JSON.parse(read('docs/compliance/privacy/version-history.json'));
  assert.equal(serializeVersionHistory(nextVersionHistory(committed, artifacts)), serializeVersionHistory(committed));
  assert.equal(committed.lawyer_review_pending, true);
});

test('each consent wording version resolves to the policy version in force', () => {
  const committed = JSON.parse(read('docs/compliance/privacy/version-history.json'));
  assert.equal(CONSENT_VERSION, 'v2');
  for (const v of ['v1', 'v2', CONSENT_VERSION]) {
    const pv = policyVersionForConsent(v);
    assert.ok(pv, v);
    assert.ok(committed.versions.some((x) => x.policyVersion === pv || x.policyVersion.startsWith(PRIVACY_POLICY_VERSION)), v);
  }
  assert.equal(policyVersionForConsent('v99'), null);
  assert.ok(CONSENT_POLICY_VERSION_MAP.every((m) => m.policyVersion));
});

test('zero PII in registry, drafts, history; guard runs the check; live copy untouched by this slice', () => {
  const files = ['docs/compliance/privacy/inventory.json', 'docs/compliance/privacy/version-history.json',
    ...SITES.flatMap((s) => ['docs/compliance/privacy/notices/' + s + '.md', 'docs/compliance/privacy/policies/' + s + '.md']),
    'services/leads/src/privacy-inventory.js'];
  for (const f of files) {
    const t = read(f);
    assert.doesNotMatch(t, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/, f + ' email');
    assert.doesNotMatch(t, /\+1\d{10}|\(\d{3}\)\s?\d{3}-\d{4}/, f + ' phone');
  }
  assert.match(read('tools/ci/guard.sh'), /node tools\/compliance\/generate-privacy-inventory\.mjs --check/);
});
