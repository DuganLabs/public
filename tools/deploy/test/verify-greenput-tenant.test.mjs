import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertTenantSource, tenantIconChecks } from '../verify-greenput-tenant.mjs';

test('retained tenant builds must be on main with no intervening product or build changes', () => {
  const source = 'a'.repeat(40), head = 'b'.repeat(40);
  const history = (files, ancestor = true) => args => {
    if (args[0] === 'rev-parse') return head;
    if (args[0] === 'merge-base') {
      assert.deepEqual(args, ['merge-base', '--is-ancestor', source, head]);
      if (!ancestor) throw new Error('unrelated history');
      return '';
    }
    assert.deepEqual(args, ['diff', '--name-only', '--no-renames', '-z', source, head]);
    return files.join('\0');
  };
  const files = ['tools/deploy/promote.mjs', '.github/workflows/promote.yml', '.github/workflows/production-schema.yml'];
  assertTenantSource(source, head, history(files));
  assert.throws(() => assertTenantSource(source, head, history(files, false)), /unrelated history/);
  assert.throws(() => assertTenantSource(source, source, history(files)), /checkout/);
  for (const changed of ['apps/greenput-platform/workspace/apps/tenant-site/src/index.ts',
    '.github/workflows/greenput.yml', 'pnpm-lock.yaml', 'libs/basenative/src/logo.js']) {
    assert.throws(() => assertTenantSource(source, head, history([...files, changed])), /no longer current/);
  }
});

const root = new URL('../../../apps/greenput-platform/workspace/apps/', import.meta.url);
const leaf = readFileSync(new URL('tenant-site/src/index.ts', root), 'utf8').match(/const FAVICON_SVG = `([^`]+)`/)[1];
const demo = 'https://demo.greenput.com';
const app = 'https://app.greenput.com';
const current = '<link rel="icon" href="/favicon-gp-v1.ico" type="image/x-icon">\n' +
  '<link rel="icon" href="/favicon-gp-v1.svg" type="image/svg+xml" sizes="any">';
const old = '<link rel="icon" type="image/svg+xml" href="/favicon.svg">';
const reply = (body, type = 'text/html; charset=utf-8') => new Response(body, { headers: { 'content-type': type } });

function fixture({ legacy = false, override = new Map() } = {}) {
  const seen = [];
  const verify = tenantIconChecks({ fetcher: async (url, request) => {
    seen.push(url);
    assert.equal(request.method, 'GET');
    assert.equal(request.redirect, 'error');
    assert.equal(request.credentials, 'omit');
    assert.deepEqual(request.headers, { 'Cache-Control': 'no-cache' });
    if (override.has(url)) return override.get(url);
    if (url === demo + '/' || url === demo + '/quote')
      return reply('<head>' + (legacy ? old : current) + '</head><h1>Rivertown Electric</h1>');
    if (url === app + '/login') return reply('<head><title>GreenPut</title>' + current + '</head><div data-bn-app>');
    if (legacy && url === demo + '/favicon.svg') return reply(leaf, 'image/svg+xml');
    const { origin, pathname } = new URL(url);
    assert.ok([demo, app].includes(origin) && /^\/favicon(?:-gp-v1)?\.(?:svg|ico)$/.test(pathname));
    return reply(readFileSync(new URL('platform/public' + pathname, root)),
      pathname.endsWith('.svg') ? 'image/svg+xml; charset=utf-8' : origin === demo ? 'image/x-icon' : 'image/vnd.microsoft.icon');
  } });
  return { verify, seen };
}

test('anonymous checks allow the former demo only before release and after rollback', async () => {
  for (const phase of ['pre', 'rollback']) {
    const { verify, seen } = fixture({ legacy: true });
    assert.equal(await verify(phase), true);
    assert.deepEqual(seen.sort(), [demo + '/', demo + '/quote', demo + '/favicon.svg',
      app + '/login', app + '/favicon-gp-v1.ico', app + '/favicon-gp-v1.svg'].sort());
    assert.equal(await fixture().verify(phase), true);
  }
  await assert.rejects(fixture({ legacy: true }).verify('post'), /Stale/);
  await assert.rejects(fixture().verify('candidate'), /phase/);
});

test('post verifies both icon formats at the advertised and fallback URLs for both hosts', async () => {
  const { verify, seen } = fixture();
  assert.equal(await verify('post'), true);
  assert.equal(seen.length, 11);
  for (const host of [app, demo]) for (const ext of ['svg', 'ico']) for (const suffix of ['', '-gp-v1']) {
    const url = host + '/favicon' + suffix + '.' + ext;
    assert.ok(seen.includes(url));
    const override = new Map([[url, reply('different', ext === 'svg' ? 'image/svg+xml' : 'image/x-icon')]]);
    await assert.rejects(fixture({ override }).verify('post'), /icon mismatch/);
  }
});

test('rejects changed identity, legacy app links, redirects, HTML in place of icons and a substituted demo leaf', async () => {
  for (const [url, response] of [
    [demo + '/', reply('<head>' + current + '</head>')],
    [demo + '/quote', reply('<head>' + old + '</head>Rivertown Electric')],
    [app + '/login', reply('<head><title>GreenPut</title>' + old + '</head><div data-bn-app>')],
    [app + '/favicon-gp-v1.ico', Response.redirect('https://example.org')],
    [demo + '/favicon-gp-v1.svg', reply('fallback')],
  ]) await assert.rejects(fixture({ override: new Map([[url, response]]) }).verify('pre'), /mismatch|Stale/);
  const override = new Map([[demo + '/favicon.svg', reply('<svg/>', 'image/svg+xml')]]);
  await assert.rejects(fixture({ legacy: true, override }).verify('rollback'), /icon mismatch/);
});
