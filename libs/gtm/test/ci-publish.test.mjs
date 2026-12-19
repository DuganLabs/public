// duganlabs T22 / brief F20: tests for validate + deterministic structural diff, gated dev/stg/prd
// publish and rollback (dry-run plans, mocked transport), fail-closed credentials, zero secret leakage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { GtmError, LIB_ROOT, canonicalJson, generateContainer, loadSources } from '../src/generate.js';
import { diffContainers, formatDiff } from '../src/diff.js';
import { executePlan, missingCredentials, planPublish, planRollback, redact, versionNotes } from '../src/publish.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');
const CLI = join(LIB_ROOT, 'src', 'cli.js');
const NL = String.fromCharCode(10);
const SECRET = 'FAKE-SERVICE-ACCOUNT-VALUE-do-not-print';
const roots = [];

function tmpRoot(apps = ['example', 'sample-b', 'opted-out']) {
  const root = mkdtempSync(join(tmpdir(), 'gtm-t22-'));
  roots.push(root);
  cpSync(join(LIB_ROOT, 'base'), join(root, 'base'), { recursive: true });
  mkdirSync(join(root, 'apps'));
  for (const a of apps) cpSync(join(FIXTURES, 'apps', a + '.json'), join(root, 'apps', a + '.json'));
  return root;
}
function cli(args, env = {}) {
  const r = spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', env: { ...process.env, GTM_SERVICE_ACCOUNT_JSON: '', ...env } });
  return { code: r.status, out: r.stdout, err: r.stderr };
}
const clone = (v) => JSON.parse(JSON.stringify(v));
test.after(() => { for (const r of roots) rmSync(r, { recursive: true, force: true }); });

test('repo: zero opted-in apps, so diff/publish/rollback are clean no-ops (exit 0)', () => {
  for (const cmd of ['diff', 'publish', 'rollback']) {
    const r = cli([cmd]);
    assert.equal(r.code, 0, cmd + ': ' + r.err);
    assert.match(r.out, new RegExp(cmd + ' skipped \\(no apps opted in'));
  }
  assert.equal(cli(['validate']).code, 0);
});

test('validate passes for opted-in fixtures in dev, stg and prd', () => {
  const root = tmpRoot();
  assert.equal(cli(['validate', '--root', root]).code, 0);
  const s = loadSources(root);
  for (const env of ['dev', 'stg', 'prd']) assert.ok(generateContainer(s, 'example', env));
});

test('diff: identical payloads report no changes; deterministic output', () => {
  const s = loadSources(tmpRoot());
  const a = generateContainer(s, 'example', 'prd');
  const d = diffContainers(a, clone(a));
  assert.equal(d.identical, true);
  assert.match(formatDiff(d), /no changes/);
  assert.equal(formatDiff(d), formatDiff(diffContainers(clone(a), a)));
});

test('diff: added, removed and modified tags, triggers and variables, plus consent changes', () => {
  const s = loadSources(tmpRoot());
  const before = generateContainer(s, 'example', 'stg');
  const after = clone(before);
  const cv = after.containerVersion;
  // modified tag (parameter) and consent change
  cv.tag[0].parameter[0].value = 'G-CHANGED';
  cv.tag[0].consentSettings.consentType.list.push({ type: 'template', value: 'ad_storage' });
  // removed tag
  cv.tag.splice(1, 1);
  // added tag
  cv.tag.push({ ...clone(before.containerVersion.tag[0]), name: 'dl - new tag', tagId: '9', fingerprint: 'aaaaaaaaaaaaaaaa' });
  // modified trigger, removed variable, added variable
  cv.trigger[1].fingerprint = 'bbbbbbbbbbbbbbbb';
  cv.trigger[1].notes = 'changed';
  cv.variable.splice(0, 1);
  cv.variable.push({ name: 'dl - extra', type: 'c', variableId: '7', parameter: [], fingerprint: 'cccccccccccccccc' });
  cv.fingerprint = 'dddddddddddddddd';
  const d = diffContainers(before, after);
  assert.equal(d.identical, false);
  assert.deepEqual(d.kinds.tag.added.map((e) => e.name), ['dl - new tag']);
  assert.deepEqual(d.kinds.tag.removed.map((e) => e.name), ['dl - staging debug event']);
  assert.deepEqual(d.kinds.tag.changed.map((e) => e.name), ['dl - google tag']);
  assert.deepEqual(d.kinds.tag.changed[0].fields, ['consentSettings', 'parameter']);
  assert.deepEqual(d.kinds.trigger.changed.map((e) => e.name), ['dl - consent update']);
  assert.deepEqual(d.kinds.variable.removed.map((e) => e.name), ['dl - app']);
  assert.deepEqual(d.kinds.variable.added.map((e) => e.name), ['dl - extra']);
  assert.deepEqual(d.consent, [{ name: 'dl - google tag', before: 'needed:analytics_storage', after: 'needed:ad_storage,analytics_storage' }]);
  const text = formatDiff(d);
  assert.match(text, /\+ added tag "dl - new tag"/);
  assert.match(text, /- removed tag "dl - staging debug event"/);
  assert.match(text, /~ changed tag "dl - google tag": consentSettings, parameter/);
  assert.match(text, /#### consent settings/);
  // symmetric determinism: swapping sides swaps added/removed
  const r = diffContainers(after, before);
  assert.deepEqual(r.kinds.tag.removed.map((e) => e.name), ['dl - new tag']);
});

test('diff CLI: baseline dir comparison across dev/stg/prd fixtures, deterministic', () => {
  const root = tmpRoot();
  const base = mkdtempSync(join(tmpdir(), 'gtm-t22-base-'));
  roots.push(base);
  assert.equal(cli(['generate', '--root', root, '--out', base]).code, 0);
  const same = cli(['diff', '--root', root, '--baseline', base]);
  assert.equal(same.code, 0, same.err);
  assert.match(same.out, /0 container version\(s\) changed/);
  const f = join(base, 'example.prd.json');
  const p = JSON.parse(readFileSync(f, 'utf8'));
  p.containerVersion.tag[0].parameter[0].value = 'G-OLD';
  writeFileSync(f, canonicalJson(p));
  const a = cli(['diff', '--root', root, '--baseline', base]);
  const b = cli(['diff', '--root', root, '--baseline', base]);
  assert.equal(a.out, b.out);
  assert.match(a.out, /1 container version\(s\) changed/);
  assert.match(a.out, /### example \/ prd[\s\S]*~ changed tag "dl - google tag": parameter/);
  const bad = cli(['diff', '--root', root, '--app', 'opted-out']);
  assert.equal(bad.code, 1);
});

test('publish dry-run: dev on merge, stg/prd only by promotion, PR version notes', () => {
  const s = loadSources(tmpRoot());
  const dev = planPublish(s, { app: 'example', env: 'dev', pr: 42, commit: 'abc1234' });
  assert.equal(dev.mode, 'dry-run');
  assert.equal(dev.notes, 'libs/gtm publish example/dev | PR https://github.com/DuganLabs/public/pull/42 | commit abc1234');
  assert.equal(dev.steps.length, 4);
  assert.equal(dev.steps[2].body.notes, dev.notes);
  const stg = planPublish(s, { app: 'example', env: 'stg', pr: 42, promotedFrom: 'dev' });
  assert.equal(stg.promotedFrom, 'dev');
  const prd = planPublish(s, { app: 'example', env: 'prd', pr: 42, promotedFrom: 'stg' });
  assert.equal(prd.environment, 'prd');
  assert.throws(() => planPublish(s, { app: 'example', env: 'prd', pr: 42, promotedFrom: 'dev' }), /promotion from stg/);
  assert.throws(() => planPublish(s, { app: 'example', env: 'stg', pr: 42 }), /promotion from dev/);
  assert.throws(() => planPublish(s, { app: 'example', env: 'dev', pr: 42, promotedFrom: 'dev' }), /does not apply/);
  assert.throws(() => planPublish(s, { app: 'example', env: 'dev' }), /PR number is required/);
  assert.throws(() => planPublish(s, { app: 'example', env: 'qa', pr: 1 }), /unknown environment/);
  assert.throws(() => planPublish(s, { app: 'opted-out', env: 'dev', pr: 1 }), /has not opted in/);
  assert.equal(canonicalJson(dev), canonicalJson(planPublish(s, { app: 'example', env: 'dev', pr: 42, commit: 'abc1234' })));
});

test('publish fails closed when the generated container breaks consent rules', () => {
  const root = tmpRoot();
  const f = join(root, 'apps', 'example.json');
  const ov = JSON.parse(readFileSync(f, 'utf8'));
  delete ov.tags[0].consent;
  writeFileSync(f, JSON.stringify(ov));
  const r = cli(['publish', '--root', root, '--app', 'example', '--env', 'dev', '--pr', '1']);
  assert.equal(r.code, 1);
  assert.match(r.err, /consent/);
});

test('rollback dry-run: one-command plan with PR + reason notes; requires --to and --reason', () => {
  const s = loadSources(tmpRoot());
  const p = planRollback(s, { app: 'example', env: 'prd', to: '7', pr: 50, reason: 'bad tag' });
  assert.equal(p.mode, 'dry-run');
  assert.equal(p.steps[1].path.endsWith('/versions/7:publish'), true);
  assert.match(p.notes, /rollback to version 7 example\/prd \| PR https:\/\/github.com\/DuganLabs\/public\/pull\/50 \| reason: bad tag/);
  assert.throws(() => planRollback(s, { app: 'example', env: 'prd', pr: 50, reason: 'x' }), /--to/);
  assert.throws(() => planRollback(s, { app: 'example', env: 'prd', to: '7', pr: 50 }), /--reason/);
  const r = cli(['rollback', '--root', tmpRoot(), '--app', 'example', '--env', 'dev', '--to', '7', '--pr', '50', '--reason', 'bad tag']);
  assert.equal(r.code, 0, r.err);
  assert.equal(JSON.parse(r.out).action, 'rollback');
});

test('credentials: live plans fail closed when Doppler-provided env is missing; names only', () => {
  const s = loadSources(tmpRoot());
  assert.deepEqual(missingCredentials({}, 'example', 'dev'), ['GTM_SERVICE_ACCOUNT_JSON', 'GTM_ACCOUNT_ID_EXAMPLE', 'GTM_CONTAINER_ID_EXAMPLE_DEV']);
  assert.throws(() => planPublish(s, { app: 'example', env: 'dev', pr: 1, live: true, envVars: {} }), /fail closed\): missing GTM_SERVICE_ACCOUNT_JSON/);
  assert.throws(() => planRollback(s, { app: 'example', env: 'prd', to: 1, pr: 1, reason: 'r', live: true, envVars: { GTM_SERVICE_ACCOUNT_JSON: SECRET } }), /missing GTM_ACCOUNT_ID_EXAMPLE, GTM_CONTAINER_ID_EXAMPLE_PRD/);
  const envVars = { GTM_SERVICE_ACCOUNT_JSON: SECRET, GTM_ACCOUNT_ID_EXAMPLE: '111', GTM_CONTAINER_ID_EXAMPLE_DEV: '222' };
  const live = planPublish(s, { app: 'example', env: 'dev', pr: 1, live: true, envVars });
  assert.equal(live.credentials.present, true);
  assert.equal(canonicalJson(live).includes(SECRET), false);
  // the CLI never goes live, even with --live and credentials present
  const r = cli(['publish', '--root', tmpRoot(), '--app', 'example', '--env', 'dev', '--pr', '1', '--live'], envVars);
  assert.equal(r.code, 1);
  assert.match(r.err, /zero live GTM API calls/);
  assert.equal((r.out + r.err).includes(SECRET), false);
  const dry = cli(['publish', '--root', tmpRoot(), '--app', 'example', '--env', 'dev', '--pr', '1'], envVars);
  assert.equal(dry.code, 0, dry.err);
  assert.equal(dry.out.includes(SECRET), false);
});

function mockTransport(log, { failAt } = {}) {
  return async (req) => {
    log.push(req);
    if (failAt === log.length) return { status: 403, body: {} };
    if (req.url.endsWith('/workspaces')) return { status: 200, body: { workspaceId: '5' } };
    if (req.url.endsWith(':create_version')) return { status: 200, body: { containerVersion: { containerVersionId: '8' } } };
    return { status: 200, body: {} };
  };
}

test('mocked transport: live publish and rollback send auth header, resolve ids, keep notes', async () => {
  const s = loadSources(tmpRoot());
  const envVars = { GTM_SERVICE_ACCOUNT_JSON: SECRET, GTM_ACCOUNT_ID_EXAMPLE: '111', GTM_CONTAINER_ID_EXAMPLE_DEV: '222' };
  const log = [];
  const plan = planPublish(s, { app: 'example', env: 'dev', pr: 9, live: true, envVars });
  const res = await executePlan(plan, { transport: mockTransport(log), getAccessToken: async () => 'tok-123', envVars });
  assert.equal(res.length, 4);
  assert.equal(log[0].url, 'https://tagmanager.googleapis.com/tagmanager/v2/accounts/111/containers/222/workspaces');
  assert.ok(log[1].url.includes('/workspaces/5'));
  assert.ok(log[3].url.endsWith('/versions/8:publish'));
  for (const req of log) assert.equal(req.headers.authorization, 'Bearer tok-123');
  assert.match(log[2].body, /pull\/9/);
  const rlog = [];
  const rb = planRollback(s, { app: 'example', env: 'dev', to: 3, pr: 9, reason: 'revert', live: true, envVars });
  await executePlan(rb, { transport: mockTransport(rlog), getAccessToken: async () => 'tok-123', envVars });
  assert.deepEqual(rlog.map((r) => r.method), ['GET', 'POST', 'PUT']);
  assert.match(rlog[2].body, /reason: revert/);
});

test('mocked transport: errors are reported without leaking secrets; no transport means refused', async () => {
  const s = loadSources(tmpRoot());
  const envVars = { GTM_SERVICE_ACCOUNT_JSON: SECRET, GTM_ACCOUNT_ID_EXAMPLE: '111', GTM_CONTAINER_ID_EXAMPLE_DEV: '222' };
  const plan = planPublish(s, { app: 'example', env: 'dev', pr: 9, live: true, envVars });
  await assert.rejects(executePlan(plan, { envVars }), /no GTM API transport/);
  await assert.rejects(executePlan(plan, { transport: mockTransport([], { failAt: 2 }), getAccessToken: async () => 'tok', envVars }), /HTTP 403/);
  await assert.rejects(
    executePlan(plan, { transport: async () => { throw new Error('boom ' + SECRET + ' Bearer tok-xyz'); }, getAccessToken: async () => 'tok-xyz', envVars }),
    (e) => e instanceof GtmError && !e.message.includes(SECRET) && !e.message.includes('tok-xyz') && /\[redacted\]/.test(e.message),
  );
  await assert.rejects(
    executePlan(plan, { transport: mockTransport([]), getAccessToken: async () => { throw new Error('bad key ' + SECRET); }, envVars }),
    (e) => !e.message.includes(SECRET),
  );
  await assert.rejects(executePlan({ ...plan, mode: 'dry-run' }, { transport: mockTransport([]), getAccessToken: async () => 't', envVars }), /live plan/);
  assert.equal(redact('x ' + SECRET, envVars), 'x [redacted]');
  assert.throws(() => versionNotes({ pr: 'abc', action: 'publish', app: 'example', env: 'dev' }), /PR number/);
});
