// duganlabs T20 / brief F18: headless Consent Mode v2 signals and region-aware defaults.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CATEGORY_LEDGER_PURPOSE,
  CATEGORY_SIGNALS,
  CONSENT_MODE_SIGNALS,
  EEA_REGIONS,
  EEA_UK_CH_REGIONS,
  REGION_DEFAULTS_TABLE,
  buildDefaultCommands,
  categoriesFromLedgerPayloads,
  categoriesToSignals,
  createConsentMode,
  defaultsScript,
  detectGpc,
  effectiveCategories,
  ledgerPayloadsForChoice,
  regionDefaults,
  resolveRegion,
  signalsMatchLedger,
} from '../src/consent-mode.js';

const DENIED4 = { ad_storage: 'denied', analytics_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' };
const cmds = (dl) => dl.map((e) => Array.from(e));
const isCmd = (e, a, b) => e[0] === a && (b === undefined || e[1] === b);

// ---- category-to-signal mapping ----

test('category-to-signal mapping: analytics, advertising, personalization, necessary', () => {
  assert.deepEqual([...CATEGORY_SIGNALS.analytics], ['analytics_storage']);
  assert.deepEqual([...CATEGORY_SIGNALS.advertising], ['ad_storage', 'ad_user_data']);
  assert.deepEqual([...CATEGORY_SIGNALS.personalization], ['ad_personalization']);
  assert.deepEqual([...CATEGORY_SIGNALS.necessary], []);
  assert.deepEqual([...CONSENT_MODE_SIGNALS].sort(), ['ad_personalization', 'ad_storage', 'ad_user_data', 'analytics_storage']);

  assert.deepEqual(categoriesToSignals({}), DENIED4);
  assert.deepEqual(categoriesToSignals({ necessary: true }), DENIED4);
  assert.deepEqual(categoriesToSignals({ essential: true }), DENIED4);
  assert.deepEqual(categoriesToSignals({ analytics: true }), { ...DENIED4, analytics_storage: 'granted' });
  assert.deepEqual(categoriesToSignals({ advertising: true }), { ...DENIED4, ad_storage: 'granted', ad_user_data: 'granted' });
  assert.deepEqual(categoriesToSignals({ personalization: true }), { ...DENIED4, ad_personalization: 'granted' });
  assert.deepEqual(categoriesToSignals({ analytics: true, advertising: true, personalization: true }), {
    ad_storage: 'granted', analytics_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted',
  });
});

test('only explicit true grants a category (no truthy strings, no pre-ticked defaults)', () => {
  assert.deepEqual(categoriesToSignals({ analytics: 'true', advertising: 1, personalization: 'yes' }), DENIED4);
  assert.deepEqual(categoriesToSignals(null), DENIED4);
  assert.deepEqual(categoriesToSignals({ unknown: true }), DENIED4);
});

// ---- region defaults ----

test('EEA/UK/CH defaults deny all four signals', () => {
  for (const c of ['AT', 'DE', 'FR', 'IE', 'SE', 'IS', 'LI', 'NO', 'GB', 'UK', 'CH', 'de', ' ch ']) {
    const d = regionDefaults(c);
    assert.equal(d.rowId, 'eea-uk-ch', c);
    assert.deepEqual({ ...d.signals }, DENIED4, c);
  }
  for (const c of ['IS', 'LI', 'NO']) assert.ok(EEA_REGIONS.includes(c));
  for (const c of ['GB', 'UK', 'CH']) assert.ok(EEA_UK_CH_REGIONS.includes(c));
  assert.equal(EEA_REGIONS.length, 30);
});

test('explicit region resolution and other regions follow the table (fail closed while review pending)', () => {
  assert.equal(resolveRegion('de'), 'DE');
  assert.equal(resolveRegion('UK'), 'GB');
  assert.equal(resolveRegion('us-ca'), 'US-CA');
  assert.equal(resolveRegion({ country: 'US', regionCode: 'CA' }), 'US-CA');
  assert.equal(resolveRegion({ country: 'FR' }), 'FR');
  for (const bad of [null, undefined, '', 'XX', 'T1', 'Germany', 'D', 42, {}, { country: '' }]) assert.equal(resolveRegion(bad), null);

  for (const c of ['US', 'US-CA', 'CA', 'AU', 'JP', 'BR']) {
    const d = regionDefaults(c);
    assert.equal(d.rowId, 'rest-of-world', c);
    assert.deepEqual({ ...d.signals }, DENIED4, c);
  }
  const unknown = regionDefaults(undefined);
  assert.equal(unknown.region, null);
  assert.equal(unknown.rowId, 'unknown');
  assert.deepEqual({ ...unknown.signals }, DENIED4);
});

test('region table carries lawyer_review_pending metadata and is frozen', () => {
  assert.equal(REGION_DEFAULTS_TABLE.review, 'lawyer_review_pending');
  assert.equal(regionDefaults('US').review, 'lawyer_review_pending');
  assert.ok(Object.isFrozen(REGION_DEFAULTS_TABLE) && Object.isFrozen(REGION_DEFAULTS_TABLE.rows));
  for (const row of REGION_DEFAULTS_TABLE.rows) {
    assert.deepEqual({ ...row.categories }, { necessary: true, analytics: false, advertising: false, personalization: false });
  }
});

test('a reviewed table row is honored for its regions (table-driven resolution)', () => {
  const reviewed = {
    version: 'test',
    review: 'reviewed',
    rows: [
      { id: 'eea-uk-ch', regions: EEA_UK_CH_REGIONS, categories: { analytics: false } },
      { id: 'us-ca', regions: ['US-CA'], categories: { analytics: true, advertising: true, personalization: true } },
      { id: 'rest-of-world', regions: '*', categories: { analytics: true } },
      { id: 'unknown', regions: '?', categories: {} },
    ],
  };
  assert.equal(regionDefaults('US-CA', { table: reviewed }).rowId, 'us-ca');
  assert.deepEqual({ ...regionDefaults('US-CA', { table: reviewed }).signals }, {
    ad_storage: 'granted', analytics_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted',
  });
  assert.deepEqual({ ...regionDefaults({ country: 'US', regionCode: 'CA' }, { table: reviewed }).signals }, {
    ad_storage: 'granted', analytics_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'granted',
  });
  assert.equal(regionDefaults('US-NY', { table: reviewed }).rowId, 'rest-of-world');
  assert.deepEqual({ ...regionDefaults('DE', { table: reviewed }).signals }, DENIED4);
  assert.deepEqual({ ...regionDefaults(null, { table: reviewed }).signals }, DENIED4);
  // GPC still overrides a granted opt-out default.
  assert.deepEqual({ ...regionDefaults('US-CA', { table: reviewed, gpc: true }).signals }, { ...DENIED4, analytics_storage: 'granted' });
});

// ---- GPC ----

test('GPC detection from Sec-GPC header or navigator.globalPrivacyControl', () => {
  assert.equal(detectGpc({ headers: new Headers({ 'Sec-GPC': '1' }) }), true);
  assert.equal(detectGpc({ headers: { 'sec-gpc': '1' } }), true);
  assert.equal(detectGpc({ headers: { 'Sec-GPC': '1' } }), true);
  assert.equal(detectGpc({ navigator: { globalPrivacyControl: true } }), true);
  assert.equal(detectGpc({ headers: new Headers({ 'Sec-GPC': '0' }) }), false);
  assert.equal(detectGpc({ navigator: { globalPrivacyControl: false } }), false);
  assert.equal(detectGpc({}), false);
  assert.equal(detectGpc(), false);
});

test('GPC denies ad_storage, ad_user_data and ad_personalization whatever the region default', () => {
  for (const c of ['DE', 'GB', 'CH', 'US', 'US-CA', null]) {
    const d = regionDefaults(c, { gpc: true });
    assert.equal(d.signals.ad_storage, 'denied', String(c));
    assert.equal(d.signals.ad_user_data, 'denied', String(c));
    assert.equal(d.signals.ad_personalization, 'denied', String(c));
    assert.equal(d.gpcHonored, true);
  }
  // On a choice, GPC overrides granted advertising and personalization but leaves analytics alone.
  assert.deepEqual(categoriesToSignals({ analytics: true, advertising: true, personalization: true }, { gpc: true }), {
    ...DENIED4, analytics_storage: 'granted',
  });
  assert.deepEqual(effectiveCategories({ analytics: true, advertising: true, personalization: true }, { gpc: true }), {
    necessary: true, analytics: true, advertising: false, personalization: false,
  });
});

// ---- dataLayer defaults, ordering, no-GTM ----

test('defaults are pushed to the dataLayer as gtag Arguments, before any optional Google/GTM tag', () => {
  const target = {};
  const order = [];
  const cm = createConsentMode({ target, region: 'DE' });
  const origPush = null;
  cm.applyDefaults();
  order.push('defaults-applied');
  const loaded = cm.loadTag(() => order.push('gtm'));
  assert.equal(loaded, true);
  assert.deepEqual(order, ['defaults-applied', 'gtm']);
  for (const e of target.dataLayer) assert.equal(Object.prototype.toString.call(e), '[object Arguments]');
  const list = cmds(target.dataLayer);
  const firstDefault = list.findIndex((e) => isCmd(e, 'consent', 'default'));
  assert.ok(firstDefault >= 0);
  assert.equal(list.filter((e) => isCmd(e, 'consent', 'update')).length, 0);
  for (const e of list.filter((x) => isCmd(x, 'consent', 'default'))) {
    for (const s of CONSENT_MODE_SIGNALS) assert.equal(e[2][s], 'denied');
  }
  void origPush;
});

test('loadTag applies defaults first even if the caller never called applyDefaults', () => {
  const target = {};
  const cm = createConsentMode({ target, region: 'US' });
  let seenAtLoad = -1;
  cm.loadTag(() => { seenAtLoad = target.dataLayer.filter((e) => e[0] === 'consent' && e[1] === 'default').length; });
  assert.ok(seenAtLoad >= 1);
});

test('no-GTM case: defaults still run and nothing loads a GTM script', () => {
  const target = {};
  const cm = createConsentMode({ target, region: 'FR' });
  cm.applyDefaults();
  assert.equal(cm.loadTag(), false);
  assert.equal(cm.loadTag(undefined), false);
  const list = cmds(target.dataLayer);
  assert.ok(list.some((e) => isCmd(e, 'consent', 'default')));
  assert.equal(cm.defaultsApplied, true);
  assert.equal(target.dataLayer.some((e) => typeof e === 'string' && e.includes('googletagmanager')), false);
});

test('applyDefaults is idempotent (defaults pushed once)', () => {
  const target = {};
  const cm = createConsentMode({ target, region: 'DE' });
  cm.applyDefaults();
  const n = target.dataLayer.length;
  cm.applyDefaults();
  cm.loadTag();
  assert.equal(target.dataLayer.length, n);
});

test('region-specific default carries the EEA/UK/CH region list; resolved region is applied last', () => {
  const { commands } = buildDefaultCommands({ region: 'US' });
  const defaults = commands.filter((c) => isCmd(c, 'consent', 'default'));
  assert.ok(defaults.some((c) => Array.isArray(c[2].region) && c[2].region.includes('DE') && c[2].region.includes('GB') && c[2].region.includes('CH')));
  assert.equal(defaults[0][2].region, undefined);
  assert.equal(defaults.at(-1)[2].region, undefined);
  const unknown = buildDefaultCommands({}).commands.filter((c) => isCmd(c, 'consent', 'default'));
  assert.equal(unknown.length, 2);
});

test('wait_for_update, ads_data_redaction and url_passthrough settings', () => {
  const a = buildDefaultCommands({ region: 'DE' }).commands;
  assert.deepEqual(a[0], ['set', 'ads_data_redaction', true]);
  assert.deepEqual(a[1], ['set', 'url_passthrough', false]);
  for (const c of a.filter((x) => isCmd(x, 'consent', 'default'))) assert.equal(c[2].wait_for_update, 500);

  const b = buildDefaultCommands({ region: 'DE', waitForUpdate: 1500, adsDataRedaction: false, urlPassthrough: true }).commands;
  assert.equal(b.some((c) => isCmd(c, 'set', 'ads_data_redaction')), false);
  assert.deepEqual(b[0], ['set', 'url_passthrough', true]);
  for (const c of b.filter((x) => isCmd(x, 'consent', 'default'))) assert.equal(c[2].wait_for_update, 1500);

  const c = buildDefaultCommands({ region: 'DE', waitForUpdate: null }).commands;
  for (const x of c.filter((y) => isCmd(y, 'consent', 'default'))) assert.equal('wait_for_update' in x[2], false);

  for (const bad of [-1, 1.5, '500', 10001]) assert.throws(() => buildDefaultCommands({ waitForUpdate: bad }), RangeError);

  const s = defaultsScript({ region: 'DE', urlPassthrough: true });
  assert.ok(s.startsWith('window.dataLayer=window.dataLayer||[];function gtag(){window.dataLayer.push(arguments);}'));
  assert.ok(s.indexOf('"consent","default"') > s.indexOf('"ads_data_redaction"'));
  assert.ok(s.includes('gtag("set","url_passthrough",true);'));
  assert.equal(s.includes('googletagmanager'), false);
});

test('defaultsScript executes and produces the same dataLayer commands as createConsentMode', () => {
  const win = {};
  new Function('window', defaultsScript({ region: 'DE' }))(win);
  const target = {};
  createConsentMode({ target, region: 'DE' }).applyDefaults();
  assert.deepEqual(cmds(win.dataLayer), cmds(target.dataLayer));
});

// ---- consent update ----

test('a choice sends exactly one consent update with all four signals', () => {
  const target = {};
  const cm = createConsentMode({ target, region: 'DE' });
  cm.applyDefaults();
  const before = target.dataLayer.length;
  const state = cm.update({ analytics: true, advertising: true, personalization: false });
  const added = cmds(target.dataLayer.slice(before));
  assert.equal(added.length, 1);
  assert.deepEqual(added[0], ['consent', 'update', { ad_storage: 'granted', analytics_storage: 'granted', ad_user_data: 'granted', ad_personalization: 'denied' }]);
  assert.deepEqual({ ...state.signals }, added[0][2]);
  assert.equal(cm.updateCount, 1);

  cm.update({ analytics: false });
  const updates = cmds(target.dataLayer).filter((e) => isCmd(e, 'consent', 'update'));
  assert.equal(updates.length, 2);
  assert.deepEqual(updates[1][2], DENIED4);
});

test('update before applyDefaults pushes defaults first, then one update', () => {
  const target = {};
  const cm = createConsentMode({ target, region: 'DE' });
  cm.update({ analytics: true });
  const list = cmds(target.dataLayer);
  const d = list.findIndex((e) => isCmd(e, 'consent', 'default'));
  const u = list.findIndex((e) => isCmd(e, 'consent', 'update'));
  assert.ok(d >= 0 && u > d);
  assert.equal(list.filter((e) => isCmd(e, 'consent', 'update')).length, 1);
});

test('GPC on a choice keeps ad signals denied in the single update', () => {
  const target = {};
  const cm = createConsentMode({ target, region: 'US', gpc: true });
  cm.applyDefaults();
  cm.update({ analytics: true, advertising: true, personalization: true });
  const updates = cmds(target.dataLayer).filter((e) => isCmd(e, 'consent', 'update'));
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0][2], { ...DENIED4, analytics_storage: 'granted' });
});

// ---- F7 ledger payload parity ----

test('ledger payloads use the F7 recordConsent shape and purposes per category', () => {
  const recs = ledgerPayloadsForChoice({
    subjectId: 'sub_fixture', channel: 'email', categories: { analytics: true, advertising: false, personalization: true },
    disclosureVersionId: 'banner-v1', source: 'demo',
  });
  assert.equal(recs.length, 3);
  assert.deepEqual(recs.map((r) => r.purpose), [CATEGORY_LEDGER_PURPOSE.analytics, CATEGORY_LEDGER_PURPOSE.advertising, CATEGORY_LEDGER_PURPOSE.personalization]);
  assert.deepEqual(recs.map((r) => r.eventType), ['grant', 'revoke', 'grant']);
  for (const r of recs) {
    assert.equal(r.subjectId, 'sub_fixture');
    assert.equal(r.channel, 'email');
    assert.equal(r.captureMethod, 'web_form');
    assert.equal(r.disclosureVersionId, 'banner-v1');
    assert.match(r.purpose, /^[a-z0-9][a-z0-9_-]{0,63}$/);
    assert.ok(['grant', 'revoke'].includes(r.eventType));
  }
  assert.throws(() => ledgerPayloadsForChoice({ subjectId: '', channel: 'email' }), TypeError);
  assert.throws(() => ledgerPayloadsForChoice({ subjectId: 'sub_fixture', channel: 'cookie' }), TypeError);
  assert.throws(() => ledgerPayloadsForChoice({ subjectId: 'sub_fixture' }), TypeError);
});

test('the consent update matches the ledger record for every choice, with and without GPC', () => {
  const bools = [false, true];
  for (const a of bools) for (const ad of bools) for (const p of bools) for (const gpc of bools) {
    const choice = { analytics: a, advertising: ad, personalization: p };
    const target = {};
    const cm = createConsentMode({ target, region: 'US', gpc });
    cm.applyDefaults();
    const state = cm.update(choice);
    const recs = ledgerPayloadsForChoice({ subjectId: 'sub_fixture', channel: 'email', categories: choice, gpc });
    assert.equal(signalsMatchLedger(state.signals, recs), true, JSON.stringify({ choice, gpc }));
    const update = cmds(target.dataLayer).find((e) => isCmd(e, 'consent', 'update'));
    assert.equal(signalsMatchLedger(update[2], recs), true);
    const cats = categoriesFromLedgerPayloads(recs);
    assert.equal(cats.advertising, ad && !gpc);
    assert.equal(cats.personalization, p && !gpc);
    if (gpc) {
      for (const r of recs.filter((x) => x.purpose !== CATEGORY_LEDGER_PURPOSE.analytics)) {
        assert.equal(r.eventType, 'revoke');
        assert.equal(r.reason, 'gpc');
      }
    }
  }
  // mismatch is detected
  const recs = ledgerPayloadsForChoice({ subjectId: 'sub_fixture', channel: 'email', categories: { analytics: true } });
  assert.equal(signalsMatchLedger({ ...DENIED4, analytics_storage: 'denied' }, recs), false);
});

// ---- guardrails ----

test('module is headless and does not touch consent.js wording', () => {
  const src = readFileSync(new URL('../src/consent-mode.js', import.meta.url), 'utf8');
  assert.equal(/\bfrom\s+['"]\.\/consent\.js/.test(src), false);
  assert.equal(/googletagmanager\.com/.test(src), false);
  assert.equal(/document\.createElement|innerHTML/.test(src), false);
  const consent = readFileSync(new URL('../src/consent.js', import.meta.url), 'utf8');
  assert.match(consent, /export const CONSENT_VERSION = 'v2';/);
});

test('package exports the headless module', async () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.exports['./consent-mode'], './src/consent-mode.js');
  const mod = await import('@duganlabs/greenput/consent-mode');
  assert.equal(typeof mod.createConsentMode, 'function');
});
