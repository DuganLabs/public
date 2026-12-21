// 11-site HTML parity (ADR 0008, P2-P6). Every DuganLabs site is loaded from its
// real Worker entry (apps/<site>/src/index.js) and a fixed set of public and
// signed-out private requests is rendered. The status, headers and body of each
// response must hash to the committed snapshot, so moving code out of this kit
// (into libs/basenative, later libs/greenput) cannot change a single byte.
// A deliberate page change (content.json, copy, styles) needs a refreshed snapshot:
//   UPDATE_SNAPSHOTS=1 node --test libs/greenput/test/parity.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createPrivateGate, PRIVATE_FORM_SITE_PATHS } from '@duganlabs/basenative';
import { createTenant } from '../src/tenant.js';
import { appDir } from '../../../tools/deploy/app-dir.mjs';

// Workers import content.json without an attribute (the bundler handles it); give Node the same.
registerHooks({
  resolve(specifier, context, next) {
    const r = next(specifier, context);
    return r.url.endsWith('.json') ? { ...r, importAttributes: { type: 'json' } } : r;
  },
});

export const SITES = ['basenative', 'boxsized', 'duganlabs', 'greenput', 'hipowerinc', 'pendingbusiness', 't4bs', 'theduganhouse', 'visitnorthwood', 'warrendugan', 'warrenmd'];
const APEX = ['/', '/privacy', '/terms', '/login', '/app', '/missing-page', '/favicon.svg', '/robots.txt', '/api/lead'];
const PRIVATE = ['/', '/login', '/lead-form', '/owner-setup'];
const SNAP = new URL('./parity.snapshots.json', import.meta.url);
const SKIP_HEADERS = new Set(['date']);

const env = () => ({
  TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
  OWNER_EMAILS: 'owner@example.com',
  OWNER_AUTH_SECRET: 'parity-secret-not-real-0123456789',
  LEADS: { fetch: async () => new Response(JSON.stringify({ ok: false }), { status: 404, headers: { 'content-type': 'application/json' } }) },
});
const ctx = { waitUntil() {}, passThroughOnException() {} };
// CSP nonces are random per response; everything else must match exactly.
const normalize = (s) => s.replace(/nonce-[A-Za-z0-9+/=]+/g, 'nonce-N').replace(/nonce="[A-Za-z0-9+/=]+"/g, 'nonce="N"');

async function render(worker, url) {
  const res = await worker.fetch(new Request(url, { redirect: 'manual' }), env(), ctx);
  const headers = [...res.headers].filter(([k]) => !SKIP_HEADERS.has(k)).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => k + ': ' + v).join('\n');
  const body = Buffer.from(await res.arrayBuffer()).toString('latin1');
  return createHash('sha256').update(normalize(res.status + '\n' + headers + '\n\n' + body)).digest('hex');
}

export async function snapshotAll() {
  const out = {};
  for (const name of SITES) {
    const dir = appDir(name);
    const content = JSON.parse(readFileSync(new URL('../../../' + dir + '/content.json', import.meta.url), 'utf8'));
    const entryUrl = new URL('../../../' + dir + '/src/index.js', import.meta.url);
    let worker;
    if (existsSync(entryUrl)) {
      ({ default: worker } = await import(entryUrl));
    } else {
      const assets = (await import(new URL('../../../' + dir + '/brand/assets.generated.js', import.meta.url))).default;
      const ownerMount = name === 'pendingbusiness' || name === 't4bs' ? '/owner' : undefined;
      const site = createTenant(content, assets, ownerMount ? { ownerMount } : {});
      worker = ownerMount ? site : createPrivateGate(site, {
        domain: content.domain,
        upstream: () => new Response('Not found', { status: 404 }),
        sitePaths: content.privateForm ? PRIVATE_FORM_SITE_PATHS : [],
      });
    }
    const domain = content.domain;
    out[name] = {};
    for (const p of APEX) out[name]['https://' + domain + p] = await render(worker, 'https://' + domain + p);
    for (const p of PRIVATE) out[name]['https://private.' + domain + p] = await render(worker, 'https://private.' + domain + p);
  }
  return out;
}

test('all 11 sites render byte-identical responses to the committed snapshot', async () => {
  const got = await snapshotAll();
  if (process.env.UPDATE_SNAPSHOTS) writeFileSync(SNAP, JSON.stringify(got, null, 2) + '\n');
  const want = JSON.parse(readFileSync(SNAP, 'utf8'));
  assert.deepEqual(Object.keys(got).sort(), [...SITES].sort());
  assert.equal(Object.values(got).reduce((n, s) => n + Object.keys(s).length, 0), 11 * (APEX.length + PRIVATE.length));
  assert.deepEqual(got, want);
});
