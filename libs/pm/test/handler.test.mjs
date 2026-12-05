import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSite, createPrivateGate } from '@duganlabs/coming-soon';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../coming-soon/src/webauthn.js';
import { pmUpstream } from '../src/handler.js';
import { loadPm } from '../src/model.js';

const content = { name: 'Demo', domain: 'demo.com', source: 'demo', status: 'coming-soon', headline: 'Hello', idea: 'An idea.', theme: { accent: '#2255aa' } };
const env = { OWNER_AUTH_SECRET: 'unit-test-secret-value-1234567890', OWNER_EMAILS: 'owner@example.org', LEADS: { fetch: async () => new Response('{}') } };
const pm = loadPm({
  app: 'demo',
  product: '# Demo — product\n\n## Vision\n\nShip <b>demos</b>.\n\n## Roadmap\n\n- [accepted] R1 — Roadmap one\n',
  project: '# Demo — project\n\n## Backlog\n\n- [accepted] T1 — Task <one>\n  - roadmap: R1\n- [done] T2 — Old task\n',
});

function gate(calls) {
  const next = async (request) => { calls.push(request.url); return new Response('DOCS'); };
  return createPrivateGate(createSite(content), { domain: 'demo.com', upstream: pmUpstream({ content, pm, next }) });
}
const cookie = async () => `${OWNER_SESSION_COOKIE}=${await signOwnerSession('owner@example.org', env.OWNER_AUTH_SECRET)}`;

test('/pm needs the owner passkey session (gate runs first, fail closed)', async () => {
  const calls = [];
  const g = gate(calls);
  for (const path of ['/pm', '/pm.json']) {
    const res = await g.fetch(new Request(`https://private.demo.com${path}`), env);
    assert.equal(res.status, 302, path);
    assert.equal(res.headers.get('location'), '/login');
  }
  const apex = await g.fetch(new Request('https://demo.com/pm'), env);
  assert.notEqual(apex.status, 200, 'the PM board is never served on the apex');
  assert.equal(calls.length, 0);
});

test('owner sees the board: escaped content, nonce CSP, no-store, filter component', async () => {
  const res = await gate([]).fetch(new Request('https://private.demo.com/pm', { headers: { cookie: await cookie() } }), env);
  assert.equal(res.status, 200);
  const csp = res.headers.get('content-security-policy');
  const nonce = /script-src 'nonce-([^']+)'/.exec(csp)[1];
  assert.match(csp, /default-src 'none'/);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  const body = await res.text();
  assert.match(body, /<h1>Product &amp; project<\/h1>/);
  assert.match(body, /Ship &lt;b&gt;demos&lt;\/b&gt;\./);
  assert.match(body, /Task &lt;one&gt;/);
  assert.ok(body.includes(`<script nonce="${nonce}">`));
  assert.match(body, /customElements\.define\('pm-filter'/);
  assert.match(body, /data-status="accepted" data-open="true"/);
  assert.match(body, /data-status="done" data-open="false"/);
  assert.match(body, /noindex/);
});

test('/pm.json returns the model; other paths fall through to the next upstream', async () => {
  const calls = [];
  const g = gate(calls);
  const c = await cookie();
  const j = await g.fetch(new Request('https://private.demo.com/pm.json', { headers: { cookie: c } }), env);
  assert.equal(j.status, 200);
  assert.equal((await j.json()).project.backlog[0].id, 'T1');
  const d = await g.fetch(new Request('https://private.demo.com/docs/x', { headers: { cookie: c } }), env);
  assert.equal(await d.text(), 'DOCS');
  const post = await g.fetch(new Request('https://private.demo.com/pm', { method: 'POST', headers: { cookie: c }, body: 'x' }), env);
  assert.equal(post.status, 405);
  assert.equal(calls.length, 1);
});
