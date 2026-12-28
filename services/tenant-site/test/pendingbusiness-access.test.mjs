import test from 'node:test';
import assert from 'node:assert/strict';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { b64urlEncode } from '@duganlabs/basenative/auth/webauthn';
import { createTenantSiteWorker } from '../src/index.js';

const host = 'app.pendingbusiness.com';
const origin = 'https://' + host;
async function fixture(t) {
  const { db, DB } = d1();
  db.exec(buildSeedSql());
  t.after(() => db.close());
  t.mock.method(globalThis, 'fetch', () => assert.fail('No external network or provider traffic'));
  const worker = createTenantSiteWorker();
  const calls = [];
  const probes = [];
  const env = {
    DB, GREENPUT_OWNER_ID: crypto.randomUUID(), OWNER_AUTH_SECRET: crypto.randomUUID(),
    OWNER_EMAILS: 'owner@example.com,other@example.com',
    TEST_OWNER_EMAILS: 'reader@example.com',
    LEADS: { async fetch() { return Response.json({ ok: false }, { status: 404 }); } },
  };
  env.APP_PENDINGBUSINESS = { async fetch(request) {
    calls.push(request);
    const probe = await worker.fetch(new Request('https://owner.internal/internal/owner-session', {
      headers: { cookie: request.headers.get('cookie'), 'x-owner-method': request.method },
    }), env);
    probes.push(await probe.json());
    return new Response('Synthetic protected treasury', { headers: {
      'content-type': 'text/plain', 'cache-control': 'public', 'set-cookie': 'unwanted=1',
      'access-control-allow-origin': '*', 'access-control-allow-credentials': 'true',
      'content-security-policy': "script-src 'self' https://static.cloudflareinsights.com",
      'link': '<https://example.invalid>; rel=preload', 'refresh': '0;url=https://example.invalid',
    } });
  } };
  const signed = async email => OWNER_SESSION_COOKIE + '=' + await signOwnerSession(email, env.OWNER_AUTH_SECRET);
  const owner = await signed('owner@example.com');
  const run = (path, init = {}, base = origin) => worker.fetch(new Request(base + path, init), env);
  const get = (path, cookie = owner, base = origin) => run(path, { headers: { cookie } }, base);
  return { worker, env, db, owner, signed, calls, probes, run, get };
}

test('exact compiled treasury host stays disabled, publishes no private data, and uses the existing owner service probe', async t => {
  const { env, owner, signed, calls, probes, run, get } = await fixture(t);
  assert.equal((await get('/')).status, 503);
  env.PENDINGBUSINESS_APP_ENABLED = 'true';
  const binding = env.APP_PENDINGBUSINESS;
  delete env.APP_PENDINGBUSINESS;
  assert.equal((await get('/app')).status, 503);
  env.APP_PENDINGBUSINESS = binding;
  assert.equal((await run('/')).headers.get('location'), '/owner/login');
  const login = await run('/owner/login');
  assert.equal(login.status, 200);
  assert.match(await login.text(), /\/owner\/api\/auth\/login\/verify/);
  assert.match(login.headers.get('cache-control'), /no-store/);
  assert.equal((await get('/app', await signed('other@example.com'))).status, 403);
  assert.equal((await get('/app', await signed('reader@example.com'))).status, 403);
  assert.equal((await get('/api/situation', await signed('member@example.com'))).status, 401);
  assert.equal((await get('/api/situation', 'dl_owner_session=invalid')).status, 401);
  assert.equal((await get('/internal/owner-passkeys')).status, 404);
  assert.equal((await get('/owner/publish')).status, 404);
  assert.equal((await get('/api/plaid/accounts')).status, 403);
  assert.equal((await run('/api/scenario', { method: 'POST', headers: { cookie: owner, origin: 'https://greenput.com' } })).status, 403);
  assert.equal((await get('/app', owner + '; ' + owner)).status, 403);
  assert.equal((await get('/app', owner, 'https://pendingbusiness.com')).status, 301);
  assert.equal((await get('/app', owner, 'https://app.pendingbusiness.com:444')).status, 403);
  assert.equal(calls.length, 0);
  const page = await run('/app', { headers: { cookie: owner + '; unrelated=other', authorization: 'Bearer synthetic', 'x-owner-method': 'DELETE' } });
  assert.equal(page.status, 200);
  assert.equal(await page.text(), 'Synthetic protected treasury');
  assert.equal(calls[0].headers.get('cookie'), owner);
  assert.equal(calls[0].headers.get('authorization'), null);
  assert.equal(calls[0].headers.get('x-owner-method'), null);
  assert.equal(calls[0].url, origin + '/app');
  assert.equal(probes[0].role, 'owner');
  assert.equal(probes[0].primary, true);
  assert.match(page.headers.get('cache-control'), /no-store/);
  assert.match(page.headers.get('x-robots-tag'), /noindex/);
  assert.match(page.headers.get('content-security-policy'), /connect-src 'self'; script-src 'self'; frame-src 'none'/);
  for (const header of ['set-cookie','access-control-allow-origin','access-control-allow-credentials','link','refresh']) {
    assert.equal(page.headers.get(header), null, header);
  }
  const write = await run('/api/scenario', { method: 'POST', headers: { cookie: owner, origin, 'content-type': 'application/json' },
    body: JSON.stringify({ syntheticAmount: 12 }) });
  assert.equal(write.status, 200);
  assert.equal(probes[1].primary, true);
  assert.deepEqual(await calls[1].json(), { syntheticAmount: 12 });
  env.APP_PENDINGBUSINESS.fetch = () => Response.redirect('https://example.invalid/');
  assert.equal((await get('/app')).status, 502);
  env.APP_PENDINGBUSINESS.fetch = () => { throw new Error('unavailable'); };
  assert.equal((await get('/app')).status, 503);
  env.ALLOW_PREVIEW_HOST = 'true';
  assert.notEqual((await get('/app')).status, 200);
  assert.equal(calls.length, 2);
});

test('owner mapping and stored tenant anchor are mandatory before handoff', async t => {
  const { env, db, get, calls } = await fixture(t);
  env.PENDINGBUSINESS_APP_ENABLED = 'true';
  delete env.GREENPUT_OWNER_ID;
  assert.equal((await get('/app')).status, 503);
  env.GREENPUT_OWNER_ID = crypto.randomUUID();
  db.prepare("UPDATE tenant_hostnames SET ssl_status='pending' WHERE hostname='pendingbusiness.com'").run();
  assert.equal((await get('/app')).status, 404);
  assert.equal(calls.length, 0);
});

test('synthetic enrolled owner authenticates with the existing PendingBusiness RP and receives a working app session', async t => {
  const { env, run, get, probes } = await fixture(t);
  env.PENDINGBUSINESS_APP_ENABLED = 'true';
  const enc = new TextEncoder();
  const key = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign','verify']);
  const spki = b64urlEncode(new Uint8Array(await crypto.subtle.exportKey('spki', key.publicKey)));
  const passkey = { credential_id: 'synthetic-owner', email: 'owner@example.com', public_key_spki: spki,
    rp_id: 'pendingbusiness.com', counter: 0 };
  let challenge = null;
  env.LEADS = { async fetch(input, init) {
    const req = new Request(input, init);
    const path = new URL(req.url).pathname;
    if (path === '/auth/passkeys') return Response.json({ passkeys: [passkey] });
    if (path === '/auth/challenge') { challenge = await req.json(); return Response.json({ ok: true }); }
    if (path === '/auth/challenge/consume') {
      const body = await req.json();
      if (!challenge || challenge.challenge !== body.challenge || challenge.rpId !== body.rpId) return new Response(null, { status: 404 });
      challenge = null;
      return Response.json({ ok: true });
    }
    if (path === '/auth/passkeys/counter') {
      const body = await req.json();
      passkey.counter = body.counter;
      return Response.json({ ok: true });
    }
    return new Response(null, { status: 404 });
  } };
  const post = (path, body) => run(path, { method: 'POST', headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify(body) });
  const options = await post('/owner/api/auth/login/options', {});
  assert.equal(options.status, 200);
  const issued = await options.json();
  assert.equal(issued.rpId, 'pendingbusiness.com');
  assert.ok(issued.allowCredentials.some(item => item.id === passkey.credential_id));
  const client = enc.encode(JSON.stringify({ type: 'webauthn.get', challenge: issued.challenge, origin }));
  const auth = new Uint8Array(37);
  auth.set(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(issued.rpId))));
  auth[32] = 1;
  new DataView(auth.buffer).setUint32(33, 1, false);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', client));
  const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.privateKey, new Uint8Array([...auth, ...hash])));
  const integer = bytes => {
    let p = 0;
    while (p < bytes.length - 1 && bytes[p] === 0) p++;
    const value = bytes.slice(p);
    return value[0] & 0x80 ? Uint8Array.of(0, ...value) : value;
  };
  const r = integer(raw.slice(0, 32));
  const s = integer(raw.slice(32));
  const signature = Uint8Array.of(0x30, r.length + s.length + 4, 0x02, r.length, ...r, 0x02, s.length, ...s);
  const verify = await post('/owner/api/auth/login/verify', { credentialId: passkey.credential_id, challenge: issued.challenge,
    clientDataJSON: b64urlEncode(client), authenticatorData: b64urlEncode(auth), signature: b64urlEncode(signature) });
  assert.equal(verify.status, 200);
  const cookie = verify.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly; Path=\/; SameSite=Lax/);
  assert.match(cookie, /Secure/);
  assert.doesNotMatch(cookie, /Domain=/i);
  const response = await get('/app', cookie.split(';')[0]);
  assert.equal(response.status, 200);
  assert.equal(probes.at(-1).primary, true);
  assert.equal(passkey.counter, 1);
});
