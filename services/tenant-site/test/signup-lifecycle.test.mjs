import '../../leads/test/_ts.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { suppress } from '../../leads/src/suppression.js';
import { addInternalDnc } from '../../leads/src/opt-out.js';
import { subjectIdFor } from '../../leads/src/consent-ledger.js';
import { invitationLeadSource } from '../../../libs/greenput/src/invitations.js';
import { fixture, email } from './_signup.mjs';

test('all eleven public forms display exactly the consent logged and reach code entry without exposing addresses', async (t) => {
  const x = fixture(t);
  assert.equal(x.entries.length, 11);
  for (const { slug, domain } of x.entries) {
    const page = await x.request(slug);
    const body = await page.text();
    const nonce = page.headers.get('content-security-policy').match(/script-src 'nonce-([^']+)'/)[1];
    assert.ok(body.includes('<script data-bn="signup" nonce="' + nonce + '">'));
    assert.match(body, /<label for="lead-default-consent">/);
    const visible = body.match(/<span class="consent-text">([^]*?)<\/span>/)[1]
      .replace(/<[^>]*>/g, '').replaceAll('&#39;', "'").replaceAll('&amp;', '&');
    const post = await x.signup(slug, { name: 'Extra field', phone: 'ignored', interest: 'ignored', service: 'ignored' });
    assert.equal(post.status, 303);
    assert.equal(post.headers.get('location'), 'https://' + domain + '/verify');
    const step = await x.request(slug, '/verify');
    assert.match(step.headers.get('cache-control'), /no-store/);
    const codeForm = await step.text();
    assert.match(codeForm, /<form id="verify"/);
    assert.match(codeForm, /autocomplete="one-time-code"/);
    assert.doesNotMatch(codeForm, /visitor@example|cloudflareinsights|googletagmanager/i);
    const evidence = x.db.prepare(`
      SELECT e.source, e.domain, e.checkbox, e.turnstile, e.consent_version, c.text FROM consent_events e
      JOIN consent_texts c ON c.text_hash = e.text_hash WHERE e.source = ? AND e.event = 'submit'
    `).get(slug);
    assert.deepEqual({ ...evidence }, {
      source: slug, domain, checkbox: 1, turnstile: 'pass', consent_version: 'v2', text: visible,
    });
    const lead = x.lookup(slug);
    assert.equal(lead.status, 'pending');
    assert.deepEqual([lead.name, lead.phone, lead.interest, lead.service], [null, null, null, null]);
    assert.match((await x.request(slug, '/?error=consent')).headers.get('content-type'), /html/);
    assert.match(await (await x.request(slug, '/?error=consent')).text(), /role="status"[^>]*>Please tick the box/);
  }
  assert.equal(x.mailer.sent.length, 11);
});

test('a configured enrollment destination is offered only after confirmation of an eligible tenant', async t => {
  const x = fixture(t);
  x.siteEnv.GREENPUT_ENROLLMENT = 'true';
  for (const site of ['basenative', 't4bs', 'hipowerinc']) {
    await x.signup(site);
    const mail = x.mailer.sent.at(-1);
    const code = mail.text.match(/\n(\d{6})\n/)[1];
    const link = mail.text.match(/\/confirm\/[\w.-]+/)[0];
    assert.doesNotMatch(await (await x.request(site, link)).text(), /account\.greenput\.com\/join/);
    const result = site === 'basenative'
      ? await x.request(site, link, {}) : await x.request(site, '/verify', { email, code });
    assert.equal(result.status, 200);
    const html = await result.text();
    assert.equal(html.includes('href="https://account.greenput.com/join/' + site + '"'), site !== 'hipowerinc');
    assert.doesNotMatch(html, /\/join\/[^"]*[?#]|visitor@example/);
  }
});

test('verified code and signed links use only their own tenant and current registration policy', async (t) => {
  const x = fixture(t);
  for (const [site, policy] of [
    ['t4bs', /accounts require an invitation/],
    ['basenative', /BaseNative accounts require an invitation/],
    ['hipowerinc', /is not yet available/],
  ]) {
    await x.signup(site);
    const mail = x.mailer.sent.at(-1);
    const code = mail.text.match(/\n(\d{6})\n/)[1];
    const link = mail.text.match(/\/confirm\/[\w.-]+/)[0];
    const unsubscribe = mail.headers['List-Unsubscribe'].match(/\/unsubscribe\/[\w.-]+/)[0];
    for (const path of [link, link + '/resend', unsubscribe, unsubscribe + '/resubscribe']) {
      assert.equal((await x.request('greenput', path, { source: site })).status, 404);
    }
    assert.equal((await x.request('greenput', '/verify', { email, code, source: site })).status, 400);
    assert.equal(x.lookup(site).status, 'pending');
    const view = await x.request(site, link);
    assert.doesNotMatch(await view.text(), /optional GreenPut account/);
    assert.equal(x.lookup(site).status, 'pending');
    const verified = site === 'basenative'
      ? await x.request(site, link, {})
      : await x.request(site, '/verify', { email, code });
    assert.equal(verified.status, 200);
    assert.match(verified.headers.get('cache-control'), /no-store/);
    const result = await verified.text();
    assert.match(result, /optional GreenPut account/);
    assert.match(result, policy);
    assert.doesNotMatch(result, /href="https:\/\/account\.|visitor@example/);
    assert.equal((await x.request(site, link, {})).status, 409);
    assert.equal(x.lookup(site).status, 'confirmed');
    assert.equal((await x.request(site, unsubscribe, { 'List-Unsubscribe': 'One-Click' })).status, 200);
    assert.equal(x.lookup(site).status, 'unsubscribed');
  }
  assert.equal(x.mailer.sent.length, 3);
});

function verificationActions(mail) {
  return {
    code: mail.text.match(/\n(\d{6})\n/)[1],
    link: mail.text.match(/\/confirm\/[\w.-]+/)[0],
    unsubscribe: mail.headers['List-Unsubscribe'].match(/\/unsubscribe\/[\w.-]+/)[0],
  };
}

test('only the first confirmed GreenPut signup produces a welcome, across link and code races', async t => {
  const x = fixture(t);
  x.siteEnv.GREENPUT_WELCOME_EMAIL = 'true';
  x.siteEnv.MAIL_POSTAL_ADDRESS = 'Synthetic postal fixture';
  assert.equal((await x.signup('greenput')).status, 303);
  const { code, link, unsubscribe } = verificationActions(x.mailer.sent[0]);
  assert.equal((await x.request('greenput', link)).status, 200);
  assert.equal(x.mailer.sent.length, 1, 'GET must only describe the confirmation');

  const responses = await Promise.all([
    x.request('greenput', '/verify', { email, code }),
    x.request('greenput', link, {}),
  ]);
  assert.equal(responses.filter(res => res.status === 200).length, 1);
  assert.equal(x.lookup('greenput').status, 'confirmed');
  assert.equal(x.mailer.sent.length, 2);
  const welcome = x.mailer.sent[1];
  assert.equal(welcome.to, email);
  assert.equal(welcome.subject, 'Welcome to the GreenPut waitlist');
  assert.match(welcome.text, /invitation.*does not create an account/s);
  assert.match(welcome.html, /Synthetic postal fixture/);
  assert.match(welcome.headers['List-Unsubscribe'], /https:\/\/greenput\.com\/unsubscribe\//);
  assert.equal(welcome.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  const confirmed = responses.find(res => res.status === 200);
  const content = await confirmed.text();
  assert.equal(/visitor@example|Synthetic postal fixture/.test(content), false);
  await x.request('greenput', link, {});
  await x.request('greenput', '/verify', { email, code });
  assert.equal(x.mailer.sent.length, 2);

  await x.request('greenput', unsubscribe, { 'List-Unsubscribe': 'One-Click' });
  assert.equal(x.lookup('greenput').status, 'unsubscribed');
  x.db.prepare("UPDATE leads SET doi_last_sent_at = ? WHERE source = 'greenput'").run('2020-01-01T00:00:00Z');
  assert.equal((await x.signup('greenput')).status, 303);
  const renewed = verificationActions(x.mailer.sent.at(-1));
  assert.equal((await x.request('greenput', renewed.link, {})).status, 200);
  assert.equal(x.mailer.sent.filter(mail => mail.subject === welcome.subject).length, 1);
});

test('GreenPut welcome skips missing consent, missing activation or postal data, and withdrawn subscriptions', async t => {
  for (const scenario of ['no consent', 'default off', 'no postal address', 'withdrawn', 'suppressed', 'other site', 'send fails']) {
    await t.test(scenario, async t => {
      const x = fixture(t);
      const site = scenario === 'other site' ? 'basenative' : 'greenput';
      if (scenario !== 'default off') x.siteEnv.GREENPUT_WELCOME_EMAIL = 'true';
      if (scenario !== 'no postal address') x.siteEnv.MAIL_POSTAL_ADDRESS = 'Synthetic postal fixture';
      assert.equal((await x.signup(site)).status, 303);
      const { code, link, unsubscribe } = verificationActions(x.mailer.sent[0]);
      if (scenario === 'no consent') {
        x.db.prepare("UPDATE leads SET consent_version = 'unmatched' WHERE source = 'greenput'").run();
      }
      if (scenario === 'withdrawn' || scenario === 'suppressed') {
        const leads = x.siteEnv.LEADS;
        x.siteEnv.LEADS = { fetch: async (url, init) => {
          if (String(url).endsWith('/doi/welcome-check')) {
            if (scenario === 'withdrawn') {
              await x.request(site, unsubscribe, { 'List-Unsubscribe': 'One-Click' });
            } else {
              await suppress(x.env, email, 'complaint', 'greenput');
            }
          }
          return leads.fetch(url, init);
        } };
      }
      let failedSends = 0;
      if (scenario === 'send fails') x.mailer.send = async () => {
        failedSends++;
        throw new Error('Synthetic sender failure');
      };
      const confirmed = scenario === 'send fails'
        ? await x.request(site, '/verify', { email, code })
        : await x.request(site, link, {});
      assert.equal(confirmed.status, 200);
      assert.equal(x.mailer.sent.length, 1);
      assert.equal((await x.request(site, link, {})).status, 409);
      if (scenario === 'withdrawn' || scenario === 'suppressed') {
        assert.equal(x.lookup(site).status, scenario === 'withdrawn' ? 'unsubscribed' : 'suppressed');
      }
      assert.equal(failedSends, scenario === 'send fails' ? 1 : 0);
    });
  }
});

test('waitlist selection checks confirmation evidence, tenant, withdrawal, DNC and suppression before review', async (t) => {
  const x = fixture(t);
  const { resolveLead, canInvite } = invitationLeadSource(x.LEADS);
  await x.signup('t4bs');
  const { id } = x.lookup('t4bs');
  assert.equal(await resolveLead('t4bs', id), null);
  assert.equal(await canInvite('t4bs', email), false);
  const mail = x.mailer.sent[0];
  const link = mail.text.match(/\/confirm\/[\w.-]+/)[0];
  await x.request('t4bs', link, {});
  assert.equal(await resolveLead('basenative', id), null);
  assert.equal((await resolveLead('t4bs', id)).email, email);
  assert.equal(await canInvite('t4bs', email), true);
  await x.request('t4bs', mail.headers['List-Unsubscribe'].match(/\/unsubscribe\/[\w.-]+/)[0], {});
  assert.equal(await resolveLead('t4bs', id), null);
  assert.equal(await canInvite('t4bs', email), false);
  const imported = 'review@example.com';
  assert.equal(await canInvite('t4bs', imported), true);
  await addInternalDnc(x.env, { email: imported, channels: ['email'], subjectId: await subjectIdFor(x.env, imported) });
  assert.equal(await canInvite('t4bs', imported), false);
  await suppress(x.env, 'blocked@example.com', 'complaint', 'greenput');
  assert.equal(await canInvite('t4bs', 'blocked@example.com'), false);
  assert.equal((await x.LEADS.fetch('https://public.example.com/invitations/lead', {
    method: 'POST', body: JSON.stringify({ source: 't4bs', leadId: id }),
  })).status, 404);
});
