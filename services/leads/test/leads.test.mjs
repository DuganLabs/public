import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyTurnstile } from '../src/index.js';

test('turnstile fails closed without a secret or token', async () => {
  assert.equal(await verifyTurnstile({}, 'tok', '1.1.1.1', async () => { throw new Error('no call'); }), false);
  assert.equal(await verifyTurnstile({ TURNSTILE_SECRET_KEY: 's' }, '', '1.1.1.1', async () => { throw new Error('no call'); }), false);
});

test('turnstile passes only on success:true', async () => {
  const ok = async () => new Response(JSON.stringify({ success: true }));
  const no = async () => new Response(JSON.stringify({ success: false }));
  assert.equal(await verifyTurnstile({ TURNSTILE_SECRET_KEY: 's' }, 't', '', ok), true);
  assert.equal(await verifyTurnstile({ TURNSTILE_SECRET_KEY: 's' }, 't', '', no), false);
});

test('per-widget secret is chosen by the server-forwarded sitekey; unknown sitekey fails closed', async () => {
  const { secretFor } = await import('../src/index.js');
  const env = { TURNSTILE_SECRETS: JSON.stringify({ 'key-a': 'sec-a', 'key-b': 'sec-b' }) };
  assert.equal(secretFor(env, 'key-b'), 'sec-b');
  assert.equal(secretFor(env, 'nope'), '');
  assert.equal(secretFor({ ...env, TURNSTILE_SECRETS: '{bad' }, 'key-a'), '');
  let sent;
  const ok = async (_u, init) => { sent = init.body.get('secret'); return new Response(JSON.stringify({ success: true })); };
  assert.equal(await verifyTurnstile(env, 't', '', ok, 'key-a'), true);
  assert.equal(sent, 'sec-a');
  assert.equal(await verifyTurnstile(env, 't', '', ok, 'unknown'), false);
});

test('notifyNewLead posts a bearer-authenticated lead.created event and never throws', async () => {
  const { notifyNewLead } = await import('../src/index.js');
  let seen;
  const ok = async (url, init) => { seen = { url, init }; return new Response('{}', { status: 200 }); };
  const env = { LEAD_WEBHOOK_URL: 'https://hook.example/x', LEAD_WEBHOOK_SECRET: 'shh' };
  assert.equal(await notifyNewLead(env, { source: 'a', email: 'e@x.io' }, ok), true);
  assert.equal(seen.url, 'https://hook.example/x');
  assert.equal(seen.init.headers.authorization, 'Bearer shh');
  const body = JSON.parse(seen.init.body);
  assert.equal(body.event, 'lead.created');
  assert.equal(body.source, 'a');
  assert.equal(await notifyNewLead({}, {}, async () => { throw new Error('no call'); }), false);
  assert.equal(await notifyNewLead({ LEAD_WEBHOOK_URL: 'u' }, {}, async () => { throw new Error('no call'); }), false);
  assert.equal(await notifyNewLead(env, {}, async () => { throw new Error('boom'); }), false);
  assert.equal(await notifyNewLead(env, {}, async () => new Response('', { status: 500 })), false);
});

function leadEnv(changes, extra = {}) {
  return {
    TURNSTILE_SECRET_KEY: 's',
    DB: { prepare: () => ({ bind: () => ({ run: async () => ({ meta: { changes } }), first: async () => ({ n: 0 }) }) }) },
    ...extra,
  };
}

async function postLead(env, ctx, extra = {}) {
  const worker = (await import('../src/index.js')).default;
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (u, init) => {
    calls.push({ u: String(u), init });
    if (String(u).includes('siteverify')) return new Response(JSON.stringify({ success: true }));
    return new Response('{}', { status: 200 });
  };
  try {
    const req = new Request('https://leads.internal/lead', {
      method: 'POST',
      body: JSON.stringify({ email: 'a@b.co', source: 'demo', token: 't', consentVersion: 'v1', consentChecked: true, consentText: 'Yes, email me news.', ...extra }),
    });
    const res = await worker.fetch(req, env, ctx);
    return { res, calls };
  } finally {
    globalThis.fetch = realFetch;
  }
}

test('addLead pings the webhook via waitUntil only for a new row', async () => {
  const hook = { LEAD_WEBHOOK_URL: 'https://hook.example/x', LEAD_WEBHOOK_SECRET: 'shh' };
  let pending = [];
  const ctx = { waitUntil: (p) => pending.push(p) };
  const fresh = await postLead(leadEnv(1, hook), ctx);
  assert.equal(fresh.res.status, 200);
  assert.equal(pending.length, 1, 'webhook ping only: an email-only signup is never routed to a contractor');
  await Promise.all(pending);
  assert.equal(fresh.calls.filter((c) => c.u === 'https://hook.example/x').length, 1);

  pending = [];
  const pilot = await postLead(leadEnv(1, hook), ctx, { phone: '+12025550143', service: 'Other', zip: '90210' });
  assert.equal(pilot.res.status, 200);
  assert.equal(pending.length, 2, 'webhook ping + routing for a pilot request');
  await Promise.all(pending);

  pending = [];
  const dupe = await postLead(leadEnv(0, hook), ctx);
  assert.equal(dupe.res.status, 200);
  assert.equal(pending.length, 0);
  assert.equal(dupe.calls.filter((c) => c.u === 'https://hook.example/x').length, 0);

  pending = [];
  const unset = await postLead(leadEnv(1), ctx);
  assert.equal(unset.res.status, 200);
  await Promise.all(pending);
  assert.equal(unset.calls.filter((c) => c.u.includes('hook.example')).length, 0);
});
