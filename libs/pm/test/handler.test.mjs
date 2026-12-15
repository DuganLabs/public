import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPrivateGate } from '@duganlabs/basenative';
import { createTenant as createSite } from '@duganlabs/greenput';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../basenative/src/auth/webauthn.js';
import { pmUpstream } from '../src/handler.js';
import { loadPm } from '../src/model.js';

const content = { name: 'Demo', domain: 'demo.com', source: 'demo', status: 'coming-soon', headline: 'Hello', idea: 'An idea.', theme: { accent: '#2255aa' } };
const env = { OWNER_AUTH_SECRET: 'unit-test-secret-value-1234567890', OWNER_EMAILS: 'owner@example.org', LEADS: { fetch: async () => new Response('{}') } };
import { product, board, brief } from './fixtures.mjs';

const pm = loadPm({
  app: 'demo',
  product: product.replace('Make demos easy.', 'Ship <b>demos</b>.'),
  board: board.replace('- T1 — Build it', '- T1 — Task <one>'),
  briefs: { 'F1-thing.md': brief.replace('No thing.', 'No <script>thing</script>. See [PR](https://github.com/DuganLabs/public/pull/1) and [bad](javascript:alert(1)).') },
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
  assert.match(body, /<h1>Product board<\/h1>/);
  for (const col of ['Backlog', 'Ready', 'In Progress', 'Review', 'Done']) assert.match(body, new RegExp(`<span>${col}</span><span>1</span>`));
  assert.match(body, /href="\/pm\/briefs\/F1">Thing<\/a>/);
  assert.match(body, /acceptance: 1\/2/);
  assert.match(body, /<span>Ready<\/span><span>1<\/span><\/h3><p class="lane">TPM<\/p>/);
  assert.match(body, /<span>Review<\/span><span>1<\/span><\/h3><p class="lane">SEM<\/p>/);
  assert.match(body, /The TPM plans Backlog and Ready/);
  assert.match(body, /Ship &lt;b&gt;demos&lt;\/b&gt;\./);
  assert.match(body, /Task &lt;one&gt;/);
  assert.ok(body.includes(`<script nonce="${nonce}">`));
  assert.match(body, /customElements\.define\('pm-filter'/);
  assert.match(body, /data-status="accepted" data-open="true"/);
  assert.match(body, /data-status="done" data-open="false"/);
  assert.doesNotMatch(body, / style="/, 'no inline style attributes (CSP)');
  assert.match(body, /noindex/);
});

test('/pm.json returns the model; other paths fall through to the next upstream', async () => {
  const calls = [];
  const g = gate(calls);
  const c = await cookie();
  const j = await g.fetch(new Request('https://private.demo.com/pm.json', { headers: { cookie: c } }), env);
  assert.equal(j.status, 200);
  assert.equal((await j.json()).briefs[0].id, 'F1');
  const b = await g.fetch(new Request('https://private.demo.com/pm/briefs/F1', { headers: { cookie: c } }), env);
  assert.equal(b.status, 200);
  const html = await b.text();
  assert.match(html, /<h1>F1 · Thing<\/h1>/);
  assert.match(html, /No &lt;script&gt;thing&lt;\/script&gt;\./);
  assert.match(html, /<a href="https:\/\/github.com\/DuganLabs\/public\/pull\/1" rel="noopener">PR<\/a>/);
  assert.doesNotMatch(html, /href="javascript:/);
  assert.match(html, /☑<\/span><span class="sr-only">Done: <\/span>Half done/);
  const missing = await g.fetch(new Request('https://private.demo.com/pm/briefs/F9', { headers: { cookie: c } }), env);
  assert.equal(missing.status, 404);
  const noAuth = await g.fetch(new Request('https://private.demo.com/pm/briefs/F1'), env);
  assert.equal(noAuth.status, 302);
  const d = await g.fetch(new Request('https://private.demo.com/docs/x', { headers: { cookie: c } }), env);
  assert.equal(await d.text(), 'DOCS');
  const post = await g.fetch(new Request('https://private.demo.com/pm', { method: 'POST', headers: { cookie: c }, body: 'x' }), env);
  assert.equal(post.status, 405);
  assert.equal(calls.length, 1);
});
