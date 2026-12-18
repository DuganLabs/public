// T22: the gated one-off test send is inert by default, authenticated, allowlisted, rate limited and never logs secrets or addresses.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mailTestRoute, TEST_TEMPLATES, _resetMailTestLimits } from '../src/mailtest.js';
import { bindingMailer } from '../src/mailer.js';

const TOKEN = 't'.repeat(40);
const ENV = { MAIL_TEST_TOKEN: TOKEN, MAIL_TEST_ALLOW: 'Test+synthetic@example.com, other+synthetic@example.com' };
const memory = () => ({ sent: [], async send(m) { this.sent.push(m); return { success: true, messageId: 'm-1' }; } });
const req = (body, { method = 'POST', auth = 'Bearer ' + TOKEN, path = '/_mail/test' } = {}) => new Request('https://greenput.com' + path, { method, headers: { ...(auth ? { authorization: auth } : {}), 'content-type': 'application/json' }, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });
const good = { to: 'test+synthetic@example.com', template: 'selftest' };
beforeEach(() => _resetMailTestLimits());

test('other paths pass through; without a token and an allowlist the route is a plain 404', async () => {
  const m = memory();
  assert.equal(await mailTestRoute(req(good, { path: '/' }), ENV, { mailer: m }), null);
  for (const env of [{}, { MAIL_TEST_TOKEN: TOKEN }, { MAIL_TEST_ALLOW: 'a@example.com' }, { MAIL_TEST_TOKEN: 'short', MAIL_TEST_ALLOW: 'a@example.com' }, { MAIL_TEST_TOKEN: TOKEN, MAIL_TEST_ALLOW: 'not-an-address' }]) {
    const r = await mailTestRoute(req(good), env, { mailer: m });
    assert.equal(r.status, 404);
    assert.equal(await r.text(), 'not found');
  }
  assert.equal(m.sent.length, 0);
});

test('only POST with the exact bearer token; a failed auth sends nothing and does not use the rate limit', async () => {
  const m = memory();
  assert.equal((await mailTestRoute(req(null, { method: 'GET' }), ENV, { mailer: m })).status, 405);
  for (const auth of [null, 'Bearer nope', 'Bearer ' + TOKEN + 'x', 'Basic ' + TOKEN]) assert.equal((await mailTestRoute(req(good, { auth }), ENV, { mailer: m })).status, 401);
  assert.equal(m.sent.length, 0);
  assert.equal((await mailTestRoute(req(good), ENV, { mailer: m })).status, 200);
});

test('recipient must be on the allowlist, template known, body valid', async () => {
  const m = memory();
  assert.equal((await mailTestRoute(req({ ...good, to: 'someone@example.com' }), ENV, { mailer: m })).status, 403);
  assert.equal((await mailTestRoute(req({ ...good, template: 'nope' }), ENV, { mailer: m })).status, 400);
  assert.equal((await mailTestRoute(req({ ...good, template: '__proto__' }), ENV, { mailer: m })).status, 400);
  assert.equal((await mailTestRoute(req('{bad'), ENV, { mailer: m })).status, 400);
  assert.equal((await mailTestRoute(req('x'.repeat(2500)), ENV, { mailer: m })).status, 400);
  assert.equal((await mailTestRoute(req(good), ENV, { mailer: null })).status, 503);
  assert.equal(m.sent.length, 0);
});

test('sends exactly one transactional message with both parts, logs one PII-free line, no secrets or recipient', async () => {
  const m = memory(); const lines = [];
  const r = await mailTestRoute(req({ ...good, to: 'TEST+synthetic@example.com' }), ENV, { mailer: m, log: (l) => lines.push(l), now: () => Date.UTC(2026, 11, 15) });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { ok: true, messageId: 'm-1' });
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(m.sent.length, 1);
  const s = m.sent[0];
  assert.equal(s.to, 'test+synthetic@example.com');
  assert.equal(s.kind, 'transactional');
  assert.ok(s.subject && s.text && s.html);
  assert.equal(lines.length, 1);
  const line = lines[0];
  assert.deepEqual(JSON.parse(line), { event: 'mail-test', status: 'sent', count: 1, template: 'selftest' });
  assert.ok(!line.includes('example.com'), 'no recipient domain in the log');
  for (const secret of [TOKEN, 'test+synthetic', s.subject, s.text]) assert.ok(!line.includes(secret));
});

test('rate limit: one per minute, five per hour', async () => {
  const m = memory(); let t = Date.UTC(2026, 11, 15);
  const go = () => mailTestRoute(req(good), ENV, { mailer: m, now: () => t });
  assert.equal((await go()).status, 200);
  t += 30_000;
  const r = await go();
  assert.equal(r.status, 429);
  assert.equal(r.headers.get('retry-after'), '30');
  for (let i = 0; i < 4; i++) { t += 61_000; assert.equal((await go()).status, 200); }
  t += 61_000;
  assert.equal((await go()).status, 429);
  t += 3_600_000;
  assert.equal((await go()).status, 200);
  assert.equal(m.sent.length, 6);
});

test('a failing mailer is a 502 with a short error and still no secrets in the log', async () => {
  const failing = { async send() { return { success: false, error: 'mailer: ' + 'x'.repeat(200) }; } };
  const lines = [];
  const r = await mailTestRoute(req(good), ENV, { mailer: failing, log: (l) => lines.push(l) });
  assert.equal(r.status, 502);
  const j = await r.json();
  assert.equal(j.ok, false);
  assert.ok(j.error.length <= 80);
  assert.equal(JSON.parse(lines[0]).status, 'failed');
  assert.ok(!lines[0].includes('example.com'));
});

test('a commercial template is refused by the production mailer while the postal address is empty', async () => {
  const binding = { calls: [], async send(m) { this.calls.push(m); return { messageId: 'x' }; } };
  const mailer = bindingMailer(binding, { from: 'hello@notify.greenput.com', fromName: 'GreenPut', postalAddress: '' });
  const templates = { promo: { kind: 'commercial', render: () => ({ subject: 'News', text: 'Big sale', html: '<p>Big sale</p>' }) }, ...TEST_TEMPLATES };
  const r = await mailTestRoute(req({ ...good, template: 'promo' }), ENV, { mailer, templates });
  assert.equal(r.status, 502);
  assert.equal((await r.json()).error, 'mailer: postal-address-missing');
  assert.equal(binding.calls.length, 0);
  _resetMailTestLimits();
  assert.equal((await mailTestRoute(req(good), ENV, { mailer, templates })).status, 200);
  assert.equal(binding.calls.length, 1);
});

test('built-in templates are all transactional', () => {
  for (const [name, t] of Object.entries(TEST_TEMPLATES)) { assert.equal(t.kind, 'transactional', name); const m = t.render({ siteName: 'GreenPut', domain: 'greenput.com' }); assert.ok(m.subject && m.text && m.html, name); }
});
