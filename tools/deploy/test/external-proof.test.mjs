import test from 'node:test';
import assert from 'node:assert/strict';
import { receipt, verifyExternal } from '../external-proof.mjs';

const pins = { project: 'gp-tenant-site', run: '123456', phase: 'pre',
  version: '11111111-1111-4111-8111-111111111111', source: 'a'.repeat(40) };

test('receipt is stable and binds every promotion coordinate', () => {
  const digest = receipt(pins);
  assert.equal(digest, '0c320e8f9fad7ee522fae7b18efd589f79b68cf70a456642037ea694cbf20d05');
  for (const change of [{ project: 't4bs' }, { run: '123457' }, { phase: 'post' },
    { version: pins.version.replace('1', '2') }, { source: 'b'.repeat(40) }]) {
    assert.notEqual(receipt({ ...pins, ...change }), digest);
  }
});

test('malformed coordinates fail before any request or output', async t => {
  const network = t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected request'));
  const output = t.mock.method(console, 'log', () => {});
  for (const change of [{ project: 'greenput-api' }, { run: '0' }, { run: '01' }, { run: 123 },
    { run: '123\n' }, { phase: 'skip' }, { version: 'main' }, { version: [pins.version] },
    { source: 'A'.repeat(40) }, { source: pins.source + '0' }]) {
    await assert.rejects(verifyExternal({ ...pins, ...change }), /Invalid public proof/);
  }
  assert.equal(network.mock.callCount(), 0);
  assert.equal(output.mock.callCount(), 0);
});

function reply(url, options) {
  assert.equal(options.method, 'GET');
  assert.equal(options.redirect, 'manual');
  assert.equal(options.credentials, 'omit');
  const headers = new Headers(options.headers);
  assert.ok(!headers.has('cookie') && !headers.has('authorization'));
  const { hostname, pathname, protocol } = new URL(url);
  assert.equal(protocol, 'https:');
  if (hostname === 'private.t4bs.com') {
    if (pathname === '/login') return new Response(null, { status: 301, headers: { location: '/owner/login?next=%2F' } });
    if (pathname.startsWith('/api/')) return Response.json({ error: 'auth-required' },
      { status: 401, headers: { 'cache-control': 'no-store' } });
    const role = pathname === '/moderate' ? 'moderator' : 'admin';
    return new Response('You need ' + role + ' access', { headers: { 'content-type': 'text/html', 'x-t4bs-ssr': 'bn' } });
  }
  const [tenant, apex] = hostname.split('.');
  if (tenant === 'private') return Response.redirect(url + 'login', 302);
  if (tenant === 'www') return new Response(null, { status: 301,
    headers: { location: 'https://' + apex + '.com/', 'x-greenput-tenant': apex } });
  const fonts = ['alata-latin', 'instrument-sans-latin-variable', 'red-hat-mono-latin-variable']
    .map(font => 'url("/_bn/fonts/' + font + '.woff2")').join(' ');
  const radios = ['system', 'light', 'dark'].map(mode => '<input type="radio" name="bn-appearance" value="' + mode + '">');
  return new Response('<style>' + fonts + '</style><footer data-bn="site-footer">' +
    '<fieldset data-bn="appearance" data-scope="page">' + radios.join('') + '</fieldset></footer>',
  { headers: { 'content-type': 'text/html', 'x-greenput-tenant': tenant } });
}

for (const project of ['gp-tenant-site', 't4bs']) {
  test(project + ' prints exactly one receipt after all public checks', async t => {
    const network = t.mock.method(globalThis, 'fetch', reply);
    const output = t.mock.method(console, 'log', () => {});
    const input = { ...pins, project };
    assert.equal(await verifyExternal(input), receipt(input));
    assert.equal(new Set(network.mock.calls.map(call => call.arguments[0])).size, project === 't4bs' ? 5 : 15);
    assert.deepEqual(output.mock.calls.map(call => call.arguments), [[receipt(input)]]);
  });
}

test('a failed public check emits neither a digest nor transport details', async t => {
  t.mock.method(globalThis, 'fetch', () => { throw Error('never-echo'); });
  const output = t.mock.method(console, 'log', () => {});
  await assert.rejects(verifyExternal({ ...pins, project: 't4bs' }),
    { message: 'Pages public check failed for private.t4bs.com/login (request failed)' });
  assert.equal(output.mock.callCount(), 0);
});
