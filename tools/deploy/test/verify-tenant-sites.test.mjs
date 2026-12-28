import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyTenantSites } from '../verify-tenant-sites.mjs';

const domains = [
  'basenative.com', 'boxsized.com', 'duganlabs.com', 'greenput.com', 'hipowerinc.com',
  'pendingbusiness.com', 't4bs.com', 'theduganhouse.com', 'visitnorthwood.com',
  'warrendugan.com', 'warrenmd.com',
];
const html = `<style>
@font-face{src:url("/_bn/fonts/alata-latin.woff2")}
@font-face{src:url("/_bn/fonts/instrument-sans-latin-variable.woff2")}
@font-face{src:url("/_bn/fonts/red-hat-mono-latin-variable.woff2")}
</style><footer class="foot" data-bn="site-footer">
<fieldset data-bn="appearance" data-scope="page">
<input type="radio" name="bn-appearance" value="system" checked>
<input type="radio" name="bn-appearance" value="light">
<input type="radio" name="bn-appearance" value="dark">
</fieldset></footer>`;

function home(tenant, body = html) {
  return new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', 'x-greenput-tenant': tenant } });
}

function ok(host) {
  const [prefix, tenant] = host.split('.');
  if (prefix === 'private') return new Response(null, { status: 302, headers: { location: '/login' } });
  if (prefix === 'www') return new Response(null, {
    status: 301, headers: { location: 'https://' + tenant + '.com/', 'x-greenput-tenant': tenant },
  });
  return home(prefix);
}

test('verifies the eleven apexes and four exact redirects with anonymous GETs only', async () => {
  const calls = [];
  const result = await verifyTenantSites({ fetchImpl: async (url, options) => {
    calls.push({ url, options });
    return ok(new URL(url).hostname);
  } });
  assert.deepEqual(result, { checks: 15, attempts: 1 });
  const hosts = domains.concat('www.basenative.com', 'www.greenput.com', 'private.basenative.com', 'private.greenput.com');
  assert.deepEqual(calls.map(c => c.url).sort(), hosts.map(h => 'https://' + h + '/').sort());
  for (const { options } of calls) {
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'manual');
    assert.equal(options.method, 'GET');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.body, undefined);
    for (const field of ['cookie', 'authorization']) assert.equal(new Headers(options.headers).has(field), false);
  }
});

test('only the stale edge is checked again after an interrupted or partial rollout', async () => {
  let hits = 0, calls = 0;
  const result = await verifyTenantSites({ retryMs: 0, fetchImpl: async url => {
    calls++;
    const host = new URL(url).hostname;
    if (host === 'warrenmd.com') {
      if (++hits === 1) return new Response(null, { status: 503 });
      if (hits === 2) return home('warrenmd', html.replace('alata-latin', 'old'));
    }
    return ok(host);
  } });
  assert.equal(calls, 17);
  assert.deepEqual(result, { checks: 15, attempts: 3 });
});

test('rejects wrong tenants, missing controls, stale fonts, and unexpected redirects without logging payloads', async () => {
  const failures = new Map([
    ['greenput.com', () => home('wrong-site')],
    ['basenative.com', () => home('basenative', '<script>' + html + '</script>')],
    ['boxsized.com', () => home('boxsized', html.replace('red-hat-mono-latin-variable', 'old'))],
    ['private.greenput.com', () => Response.redirect('https://private.basenative.com/login?private-marker', 302)],
    ['www.basenative.com', () => new Response(null, { status: 301, headers: {
      'x-greenput-tenant': 'basenative', location: 'https://basenative.com/private-marker',
    } })],
    ['t4bs.com', () => { throw new Error('private-marker'); }],
  ]);
  let hits = 0;
  await assert.rejects(verifyTenantSites({ retryMs: 0, fetchImpl: async url => {
    const host = new URL(url).hostname;
    hits++;
    return failures.has(host) ? failures.get(host)() : ok(host);
  } }), error => {
    for (const host of failures.keys()) assert.ok(error.message.includes(host + ' ('));
    assert.doesNotMatch(error.message, /wrong-site|private-marker|<script>/);
    return true;
  });
  assert.equal(hits, 15 + failures.size * 2);
});

test('aborts stalled fetches on every bounded attempt', { timeout: 2000 }, async () => {
  let stopped = 0;
  await assert.rejects(verifyTenantSites({ timeoutMs: 30, retryMs: 0, fetchImpl: async (url, { signal }) => {
    if (new URL(url).hostname !== 'theduganhouse.com') return ok(new URL(url).hostname);
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => {
      stopped++;
      reject(new Error('aborted'));
    }, { once: true }));
  } }), /theduganhouse\.com \(timeout\)/);
  assert.equal(stopped, 3);
});
