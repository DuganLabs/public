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

function legal(path, content) {
  const title = path === '/privacy' ? 'Privacy Policy' : 'Terms of Service';
  return '<main id="main" data-template="LegalProsePage"><article data-variant="prose"><h1>' + title +
    '</h1>' + content + '</article></main><footer><p>Page navigation and cookie settings only.</p></footer>';
}

test('post-promotion checks both legal bodies on every apex, retrying only the stale URL', async () => {
  const visited = [];
  const stale = 'https://basenative.com/privacy';
  const result = await verifyTenantSites({ includeLegal: true, retryMs: 0, fetchImpl: async (url, options) => {
    const { hostname, pathname } = new URL(url);
    if (pathname === '/') return ok(hostname);
    assert.equal(options.method, 'GET');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'manual');
    const first = !visited.includes(url);
    visited.push(url);
    const text = pathname === '/privacy' ? '<p>About this <strong>example</strong> document.</p>' :
      '<ul><li>Example list item for testing.</li></ul>';
    return home(hostname.split('.')[0], legal(pathname, url === stale && first ? '' : text));
  } });
  assert.deepEqual(result, { checks: 37, attempts: 2 });
  const expected = domains.flatMap(host => ['https://' + host + '/privacy', 'https://' + host + '/terms']);
  assert.deepEqual(visited.sort(), [...expected, stale].sort());
});

test('title-only, hidden, chrome-only, swapped and wrong-tenant legal pages fail without echoing content', async () => {
  const bad = new Map([
    ['basenative.com/privacy', legal('/privacy', '')],
    ['greenput.com/terms', html + '<p>never-echo text outside the document</p>'],
    ['hipowerinc.com/privacy', legal('/privacy', '<p>Last updated: January 12, 2026</p><p>&nbsp;</p>')],
    ['t4bs.com/terms', legal('/terms', '<p hidden>never-echo hidden sample paragraph</p><li>...</li>')],
    ['duganlabs.com/terms', legal('/terms', '<script><p>never-echo text inside script</p></script>')],
    ['boxsized.com/privacy', legal('/terms', '<p>never-echo text from other document</p>')],
    ['warrenmd.com/terms', legal('/terms', '<p>never-echo text from other tenant</p>')],
  ]);
  await assert.rejects(verifyTenantSites({ includeLegal: true, retryMs: 0, fetchImpl: async url => {
    const { hostname, pathname } = new URL(url);
    if (pathname === '/') return ok(hostname);
    const key = hostname + pathname;
    return home(key === 'warrenmd.com/terms' ? 'other' : hostname.split('.')[0],
      bad.get(key) ?? legal(pathname, '<p>This is a sample document.</p>'));
  } }), error => {
    for (const key of bad.keys()) assert.ok(error.message.includes(key + ' ('), key);
    assert.doesNotMatch(error.message, /never-echo|<p>|example\.com/);
    return true;
  });
});
test('post-release checks require an invitation-only waitlist without a product link on each apex', async () => {
  const copy = '<main>Coming soon. Early access is by invitation only.<form action="/api/lead"><input type="email"><button>Join waitlist</button></form></main>';
  const verify = (alter) => verifyTenantSites({waitlist:true, retryMs:0, fetchImpl:async url=>{
    const host = new URL(url).host;
    if (!domains.includes(host)) return ok(host);
    return home(host.split('.')[0], html + (host === 'greenput.com' ? alter(copy) : copy));
  }});
  assert.equal((await verify(s=>s)).checks, 15);
  await assert.rejects(verify(()=>''), /waitlist copy/);
  await assert.rejects(verify(s=>s.replace('email','text')), /waitlist form/);
  await assert.rejects(verify(s=>s+'<a href="https://app.greenput.com/login">Sign in</a>'), /public product link/);
});
