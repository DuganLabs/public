// duganlabs T21 / brief F19: tests for the GTM container-as-code generator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  CONSENT_TYPES, ENVIRONMENTS, GtmError, LIB_ROOT, canonicalJson, findLeaks, generateAll, generateContainer, loadSources, validateContainerVersion,
} from '../src/generate.js';
import { CONSENT_MODE_SIGNALS } from '../../greenput/src/consent-mode.js';
import { GTM_ENVS } from '../../greenput/src/loader.js';
import { scanText } from '../../../tools/ci/gtm-snippet-guard.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, 'fixtures');
const CLI = join(LIB_ROOT, 'src', 'cli.js');
const NL = String.fromCharCode(10);

function tmpRoot(apps = ['example', 'sample-b', 'opted-out']) {
  const root = mkdtempSync(join(tmpdir(), 'gtm-t21-'));
  cpSync(join(LIB_ROOT, 'base'), join(root, 'base'), { recursive: true });
  mkdirSync(join(root, 'apps'));
  for (const a of apps) cpSync(join(FIXTURES, 'apps', a + '.json'), join(root, 'apps', a + '.json'));
  return root;
}
function withRoot(apps, fn) {
  const root = tmpRoot(apps);
  try { return fn(root); } finally { rmSync(root, { recursive: true, force: true }); }
}
function readApp(root, app) { return JSON.parse(readFileSync(join(root, 'apps', app + '.json'), 'utf8')); }
function writeApp(root, app, o) { writeFileSync(join(root, 'apps', app + '.json'), JSON.stringify(o, null, 2)); }
function editApp(root, app, fn) { const o = readApp(root, app); fn(o); writeApp(root, app, o); }
function resetExample(root) { cpSync(join(FIXTURES, 'apps', 'example.json'), join(root, 'apps', 'example.json')); }
function fails(fn, re) {
  assert.throws(fn, (e) => {
    assert.ok(e instanceof GtmError, 'expected GtmError, got ' + e);
    assert.match(e.message, re);
    return true;
  });
}
const cli = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8' });

test('consent types and environments match F18 consent-mode.js and F21 loader.js', () => {
  for (const s of CONSENT_MODE_SIGNALS) assert.ok(CONSENT_TYPES.includes(s), s);
  assert.equal(CONSENT_TYPES.length, 7);
  assert.deepEqual([...ENVIRONMENTS], [...GTM_ENVS]);
});

test('repo default: no live app is opted in, so nothing is generated and GTM stays off', () => {
  const sources = loadSources(LIB_ROOT);
  assert.equal([...sources.overrides.values()].filter((o) => o.optIn === true).length, 0);
  assert.deepEqual(generateAll(sources), []);
  const r = cli('validate');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /0 opted-in app/);
});

test('generation is deterministic: repeated runs and reordered keys give byte-identical output', () => {
  withRoot(undefined, (root) => {
    const a = generateAll(loadSources(root)).map(canonicalJson);
    const b = generateAll(loadSources(root)).map(canonicalJson);
    assert.deepEqual(a, b);
    assert.equal(a.length, 4); // example dev/stg/prd + sample-b prd
    const o = readApp(root, 'example');
    const reordered = {
      tags: [...o.tags].reverse().map((t) => Object.fromEntries(Object.entries(t).reverse())),
      optIn: true, variables: o.variables, config: o.config, environments: o.environments, app: o.app,
    };
    writeApp(root, 'example', reordered);
    assert.deepEqual(generateAll(loadSources(root)).map(canonicalJson), a);
    for (const s of a) {
      assert.doesNotMatch(s, /[0-9]{4}-[0-9]{2}-[0-9]{2}T/);
      assert.ok(!s.includes(String.fromCharCode(13)));
      assert.ok(s.endsWith(NL));
    }
  });
});

test('base and opted-in override merge into a full container per app and environment', () => {
  withRoot(undefined, (root) => {
    const sources = loadSources(root);
    const cv = generateContainer(sources, 'example', 'prd').containerVersion;
    assert.deepEqual(cv.variable.map((v) => v.name), ['dl - app', 'dl - environment', 'dl - measurement id']);
    assert.equal(cv.variable.find((v) => v.name === 'dl - measurement id').parameter[0].value, 'G-EXAMPLEPRD');
    assert.equal(cv.variable.find((v) => v.name === 'dl - environment').parameter[0].value, 'prd');
    assert.deepEqual(cv.trigger.map((t) => t.type), ['consentInit', 'customEvent']);
    assert.deepEqual(cv.tag.map((t) => t.name), ['dl - google tag']); // staging-only tag dropped in prd
    const stg = generateContainer(sources, 'example', 'stg').containerVersion;
    assert.deepEqual(stg.tag.map((t) => t.name), ['dl - google tag', 'dl - staging debug event']);
    assert.equal(generateContainer(sources, 'sample-b', 'dev'), null); // opted in for prd only
    const b = generateContainer(sources, 'sample-b', 'prd').containerVersion;
    assert.deepEqual(b.variable.map((v) => v.name), ['dl - app', 'dl - environment']);
    assert.deepEqual(b.tag[0].consentSettings.consentType.list.map((x) => x.value), ['ad_storage', 'ad_user_data']);
  });
});

test('apps that have not opted in are not generated', () => {
  withRoot(undefined, (root) => {
    const sources = loadSources(root);
    fails(() => generateContainer(sources, 'opted-out', 'prd'), /has not opted in/);
    fails(() => generateContainer(sources, 'greenput', 'prd'), /has not opted in/);
    assert.ok(!generateAll(sources).some((p) => p.app === 'opted-out'));
    const r = cli('generate', '--app', 'opted-out', '--root', root);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /has not opted in/);
  });
});
test('fails closed when a non-essential tag lacks consent settings', () => {
  withRoot(['example'], (root) => {
    editApp(root, 'example', (o) => { delete o.tags[0].consent; });
    fails(() => generateAll(loadSources(root)), /missing consent settings/);
    resetExample(root);
    editApp(root, 'example', (o) => { o.tags[0].consent = []; });
    fails(() => generateAll(loadSources(root)), /missing consent settings/);
  });
});

test('fails closed on an unknown consent type', () => {
  withRoot(['example'], (root) => {
    editApp(root, 'example', (o) => { o.tags[0].consent = ['analytics_storage', 'marketing_storage']; });
    fails(() => generateAll(loadSources(root)), /unknown consent type "marketing_storage"/);
  });
});

test('fails closed on pre-consent triggers (All Pages, gtm.js, init) and unknown triggers', () => {
  withRoot(['example'], (root) => {
    const p = join(root, 'base', 'container.json');
    const base = JSON.parse(readFileSync(p, 'utf8'));
    for (const type of ['pageview', 'init', 'domReady', 'windowLoaded', 'always']) {
      writeFileSync(p, JSON.stringify({ ...base, triggers: [...base.triggers, { name: 'dl - all pages', type }] }));
      editApp(root, 'example', (o) => { o.tags[0].triggers = ['dl - all pages']; });
      fails(() => generateAll(loadSources(root)), /not a consent trigger/);
      resetExample(root);
    }
    writeFileSync(p, JSON.stringify({ ...base, triggers: [...base.triggers, { name: 'dl - gtm js', type: 'customEvent', event: 'gtm.js' }] }));
    fails(() => generateAll(loadSources(root)), /must listen for "consent_update"/);
    writeFileSync(p, JSON.stringify(base));
    editApp(root, 'example', (o) => { o.tags[0].triggers = ['dl - missing']; });
    fails(() => generateAll(loadSources(root)), /unknown trigger "dl - missing"/);
    resetExample(root);
    editApp(root, 'example', (o) => { o.tags[0].triggers = []; });
    fails(() => generateAll(loadSources(root)), /triggers must be a non-empty array/);
  });
});

test('an override cannot redefine or remove a base consent trigger, and unknown keys are rejected', () => {
  withRoot(['example'], (root) => {
    editApp(root, 'example', (o) => { o.triggers = [{ name: 'dl - consent update', type: 'customEvent', event: 'consent_update' }]; });
    fails(() => generateAll(loadSources(root)), /may not redefine base trigger/);
    resetExample(root);
    editApp(root, 'example', (o) => { o.remove = ['dl - consent initialized']; });
    fails(() => generateAll(loadSources(root)), /may not remove base consent trigger/);
    resetExample(root);
    editApp(root, 'example', (o) => { o.surprise = 1; });
    fails(() => generateAll(loadSources(root)), /unknown key "surprise"/);
  });
});

test('fails closed on secrets and PII in sources, config, or output', () => {
  withRoot(['example'], (root) => {
    const cases = [
      [(o) => { o.config.measurement_id.prd = 'owner someone@example.com'; }, /email address/],
      [(o) => { o.config.measurement_id.prd = 'contact 415-555-0134'; }, /phone number/],
      [(o) => { o.config.measurement_id.prd = 'AIza' + 'b'.repeat(35); }, /Google API key/],
      [(o) => { o.tags[0].parameters.tagId = 'GTM-' + 'ABC1234'; }, /GTM container id literal/],
      [(o) => { o.config.api_key = 'x'; }, /credential field/],
      [(o) => { o.config.measurement_id.prd = 'ghp_' + 'a'.repeat(30); }, /access token/],
    ];
    for (const [fn, re] of cases) {
      resetExample(root);
      editApp(root, 'example', fn);
      fails(() => generateAll(loadSources(root)), re);
    }
  });
  assert.deepEqual(findLeaks('{"a": "clean {{measurement_id}}"}'), []);
  assert.deepEqual(findLeaks('dl - consent update G-EXAMPLEPRD 2026'), []);
});

test('generated payloads pass the GTM API v2 container version schema and carry consent checks', () => {
  withRoot(undefined, (root) => {
    for (const p of generateAll(loadSources(root))) {
      assert.deepEqual(validateContainerVersion(p), []);
      assert.equal(p.exportFormatVersion, 2);
      for (const tag of p.containerVersion.tag) {
        assert.equal(tag.consentSettings.consentStatus, 'needed');
        assert.ok(tag.consentSettings.consentType.list.length > 0);
        const ids = new Set(p.containerVersion.trigger.map((t) => t.triggerId));
        for (const id of tag.firingTriggerId) assert.ok(ids.has(id));
      }
      for (const t of p.containerVersion.trigger) {
        if (t.type === 'customEvent') assert.equal(t.customEventFilter[0].parameter[1].value, 'consent_update');
      }
    }
    const bad = generateContainer(loadSources(root), 'example', 'prd');
    bad.containerVersion.tag[0].consentSettings = { consentStatus: 'notNeeded' };
    bad.containerVersion.tag[0].firingTriggerId = ['999'];
    const errs = validateContainerVersion(bad);
    assert.ok(errs.some((e) => /unknown or pre-consent trigger/.test(e)));
  });
});

test('CLI writes canonical files per app and environment', () => {
  withRoot(undefined, (root) => {
    const out = join(root, 'out');
    const r = cli('generate', '--root', root, '--out', out);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(readdirSync(out).sort(), ['example.dev.json', 'example.prd.json', 'example.stg.json', 'sample-b.prd.json']);
    const expected = canonicalJson(generateContainer(loadSources(root), 'example', 'prd'));
    assert.equal(readFileSync(join(out, 'example.prd.json'), 'utf8'), expected);
    const printed = cli('generate', '--root', root, '--app', 'sample-b', '--env', 'prd');
    assert.equal(printed.stdout, canonicalJson(generateContainer(loadSources(root), 'sample-b', 'prd')));
  });
});

test('libs/gtm holds no raw GTM snippet or container id (tools/ci/gtm-snippet-guard.mjs)', () => {
  const files = [];
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else files.push(p); } };
  walk(LIB_ROOT);
  assert.ok(files.length >= 8);
  for (const p of files) assert.deepEqual(scanText(readFileSync(p, 'utf8')), [], p);
});