// node --test libs/plan-limits/test/*.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateRegistry, scanSensitive, isIsoDate } from '../src/validate.js';
import { renderMarkdown, counts } from '../src/render.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = resolve(HERE, '..');
const ROOT = resolve(PKG, '../..');
const DATA = join(PKG, 'data/plan-limits.json');
const OUT = join(ROOT, 'apps/duganlabs/pm/usage/plan-limits.md');
const CLI = join(PKG, 'src/cli.js');
const AS_OF = '2026-12-19';
const load = () => JSON.parse(readFileSync(DATA, 'utf8'));
const clone = (o) => JSON.parse(JSON.stringify(o));
const run = (...args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', cwd: ROOT });
const check = (reg, opts = {}) => validateRegistry(reg, { asOfDate: AS_OF, ...opts });

test('repo registry is valid as of a fixed date', () => {
  const r = check(load());
  assert.deepEqual(r.errors, []);
  assert.equal(r.ok, true);
});

test('repo registry covers all eight required services and keeps unverified cells unknown', () => {
  const reg = load();
  const names = reg.entries.map((e) => e.service).join('\n');
  for (const re of [/Grok Bot/, /Cursor \/ Grok Build/, /Claude Code/, /Nx Cloud/, /GitHub Actions/, /Cloudflare Workers/, /Cloudflare Email/, /Turnstile/]) assert.match(names, re);
  const claude = reg.entries.find((e) => e.id === 'claude-code');
  assert.deepEqual([claude.plan, claude.limit, claude.current_usage], ['unknown', 'unknown', 'unknown']);
  assert.equal(reg.entries.find((e) => e.id === 'cursor-grok-build').current_usage, 'unknown');
});

test('Grok Bot entry keeps the F12 snapshots, reset and stop rules', () => {
  const g = load().entries.find((e) => e.id === 'grok-bot-weekly-pool');
  for (const s of ['42.9%', '79.3%', 'Dec 9, 2026', '$0']) assert.ok(g.current_usage.includes(s), s);
  for (const s of ['70%', '80%', '100%', '15%']) assert.ok(g.stop_rule.includes(s), s);
});

test('render is deterministic and byte-identical across runs and entry order', () => {
  const reg = load();
  const a = renderMarkdown(reg);
  assert.equal(a, renderMarkdown(clone(reg)));
  const shuffled = clone(reg);
  shuffled.entries.reverse();
  assert.equal(a, renderMarkdown(shuffled));
  assert.ok(a.endsWith('\n'));
  assert.match(a, /Generated from `libs\/plan-limits\/data\/plan-limits\.json`/);
  const c = counts(reg);
  assert.match(a, new RegExp(`\\(${c.verified} verified, ${c.unknown} unknown\\)`));
  assert.match(a, /\| Service \| Plan \| Limit \| Current Usage \| Source \| Verified Date \| Notes \|/);
});

test('committed Markdown matches the deterministic render (zero drift)', () => {
  assert.equal(readFileSync(OUT, 'utf8'), renderMarkdown(load()));
  const r = run('check', '--as-of', AS_OF);
  assert.equal(r.status, 0, r.stderr);
});

test('check fails on drift in the committed Markdown', () => {
  const dir = mkdtempSync(join(tmpdir(), 'plan-limits-'));
  try {
    const drifted = join(dir, 'plan-limits.md');
    writeFileSync(drifted, renderMarkdown(load()) + 'edited\n');
    const r = run('check', '--as-of', AS_OF, '--out', drifted);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /drifted/);
    const missing = run('check', '--as-of', AS_OF, '--out', join(dir, 'nope.md'));
    assert.equal(missing.status, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects missing fields', () => {
  for (const f of ['id', 'service', 'plan', 'limit', 'current_usage', 'source', 'verified_date']) {
    const reg = clone(load());
    delete reg.entries[2][f];
    const r = check(reg);
    assert.equal(r.ok, false, f);
    assert.ok(r.errors.some((e) => e.includes(`missing required field "${f}"`)), f);
  }
});

test('rejects invalid verified_date values', () => {
  for (const d of ['2026-02-30', '12/05/2026', '2026-12-5', 'yesterday', '2026-13-01']) {
    const reg = clone(load());
    reg.entries[0].verified_date = d;
    assert.equal(check(reg).ok, false, d);
  }
  assert.equal(isIsoDate('2026-12-05'), true);
});

test('rejects duplicate ids', () => {
  const reg = clone(load());
  reg.entries[1].id = reg.entries[0].id;
  const r = check(reg);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('duplicate id')));
});

test('rejects a missing required service', () => {
  const reg = clone(load());
  reg.entries = reg.entries.filter((e) => e.id !== 'cloudflare-turnstile');
  const r = check(reg);
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes('missing required service: Cloudflare Turnstile')));
});

test('rejects empty or placeholder values but accepts explicit unknown', () => {
  for (const v of ['', ' ', 'TBD', 'n/a', '-', 'TODO']) {
    const reg = clone(load());
    reg.entries[3].limit = v;
    assert.equal(check(reg).ok, false, JSON.stringify(v));
  }
  const reg = clone(load());
  reg.entries[3].limit = 'unknown';
  assert.equal(check(reg).ok, true);
});

test('rejects PII, secrets and personal billing details', () => {
  const bad = [
    'owner' + '@' + 'example-mail.test',
    'card ' + '4111 1111 1111 1111',
    'Visa ending 4242',
    'ghp_' + 'a'.repeat(20),
    'token=' + 'abc123',
    'cus_' + 'ABC123XYZ9',
    'account id 12345',
  ];
  for (const v of bad) {
    assert.ok(scanSensitive(v).length > 0, v);
    const reg = clone(load());
    reg.entries[4].notes = v;
    assert.equal(check(reg).ok, false, v);
  }
  assert.deepEqual(scanSensitive('Team: $29/month; 2,485 minutes; Dec 5, 2026'), []);
});

test('freshness check uses a deterministic as-of date', () => {
  const reg = load();
  assert.equal(check(reg, { asOfDate: '2026-12-19' }).ok, true);
  const stale = check(reg, { asOfDate: '2027-06-01' });
  assert.equal(stale.ok, false);
  assert.equal(stale.stale.length, reg.entries.length);
  const warn = check(reg, { asOfDate: '2027-06-01', staleFails: false });
  assert.equal(warn.ok, true);
  assert.equal(warn.warnings.length, reg.entries.length);
  assert.equal(check(reg, { asOfDate: '2027-06-01', maxAgeDays: 400 }).ok, true);
  const perEntry = clone(reg);
  perEntry.entries.forEach((e) => (e.stale_after_days = 400));
  assert.equal(check(perEntry, { asOfDate: '2027-06-01' }).ok, true);
  assert.equal(check(reg, { asOfDate: '2026-12-01' }).ok, false, 'verified_date after as-of');
  assert.equal(run('validate', '--as-of', '2027-06-01').status, 1);
  assert.equal(run('validate', '--as-of', AS_OF).status, 0);
});
