// T22 (greenput F20): branded HTML + plain-text templates across all 11 DuganLabs site brand blocks, CAN-SPAM footer with
// the postal address from config only (fail closed without it), visible unsubscribe + RFC 8058 headers, WCAG AA contrast
// for link and button text in light and dark mode, and a PII-free send log.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrast } from '@duganlabs/basenative/brand';
import { buildBrandedEmail, brandedVerificationEmail, verificationEmail, emailBrand, fromDisplayName, usablePostalAddress, LIGHT, DARK } from '../src/email-template.js';
import { verificationCodeEmail } from '../src/doi.js';
import { logMailEvent, mailLogRecord, mailErrorCode } from '../src/mail-log.js';
import { bindingMailer, envMailer } from '../src/mailer.js';
import { createTenant } from '../src/tenant.js';
import { appDir, siteNames } from '../../../tools/deploy/app-dir.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SITES = siteNames();
const contents = SITES.map((app) => { const dir = appDir(app); return { dir, c: JSON.parse(fs.readFileSync(path.join(root, dir, 'content.json'), 'utf8')) }; });

const POSTAL = 'Postal-Test 742 Evergreen Terrace, Springfield';
const CODE = '042917';
const fields = (c) => ({ content: c, code: CODE, ttlMinutes: 15, link: 'https://' + c.domain + '/confirm/tok3nABC.sig', unsubscribeUrl: 'https://' + c.domain + '/unsubscribe/uns8bTOK.sig', postalAddress: POSTAL });
const build = (c, extra = {}) => brandedVerificationEmail({ ...fields(c), ...extra });

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const htmlToText = (h) => decode(h.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<style[\s\S]*?<\/style>/g, ' ').replace(/<head[\s\S]*?<\/head>/, ' ').replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<br\s*\/?>/g, '\n').replace(/<\/(p|td|tr|div|h\d)>/g, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t]+/g, ' ');
const words = (s) => s.split(/\s+/).filter((w) => w !== '--').map((w) => w.trim()).filter(Boolean);

test('there are exactly 11 DuganLabs site brand blocks', () => {
  assert.equal(contents.length, 11);
  assert.equal(new Set(contents.map((x) => x.c.domain)).size, 11);
  for (const { dir, c } of contents) { assert.ok(c.name, dir); assert.match(c.brand?.primary ?? '', /^#[0-9a-f]{6}$/i, dir); assert.ok(c.brand?.mark, dir); }
});

for (const { dir, c } of contents.filter(({ c }) => c.domain !== 'greenput.com')) {
  test(c.name + ' (' + dir + '): branded HTML + text, subject, button, raw URL, CAN-SPAM footer, headers', () => {
    const m = build(c);
    const f = fields(c);
    assert.equal(typeof m.html, 'string');
    assert.equal(typeof m.text, 'string');
    assert.ok(m.html.length > 0 && m.text.length > 0);
    assert.ok(m.subject.startsWith(c.name + ': '), m.subject);
    assert.equal(m.subject, c.name + ': Confirm your email');
    assert.equal(m.fromName, c.name);
    assert.match(m.html, /style="width:100%;max-width:600px;/);
    assert.doesNotMatch(m.html, /<img\b/i);
    const sizes = [...m.html.matchAll(/font-size:(\d+)px/g)].map((x) => Number(x[1]));
    assert.ok(sizes.length > 5);
    assert.ok(Math.min(...sizes) >= 16, 'smallest font ' + Math.min(...sizes));
    assert.ok(m.html.includes('<span style="vertical-align:middle;">' + c.name + '</span>'));
    assert.match(m.html, /<svg class="mk"[^>]*>/);
    assert.ok(m.html.includes(emailBrand(c).light.button), 'button uses the brand accent');
    const btn = m.html.indexOf('Confirm my email</a>');
    assert.ok(btn > 0);
    assert.match(m.html, /<!--\[if mso\]><v:roundrect [^>]*href="https:\/\/[^"]+\/confirm\//);
    assert.match(m.html, /<table role="presentation" class="btn"[\s\S]*?<td align="center" bgcolor="#[0-9a-f]{6}"[\s\S]*?padding:14px 28px/);
    const rawAt = m.html.indexOf('>' + f.link + '</a>');
    assert.ok(rawAt > btn, 'raw confirmation URL is shown below the button');
    assert.ok(m.text.includes('Confirm my email\nOr open this link: ' + f.link));
    assert.ok(m.text.includes('\n' + CODE + '\n') && m.html.includes('>' + CODE + '</p>'));
    assert.doesNotMatch(m.text + m.html, /marketing|consent/i);
    const foot = m.text.slice(m.text.indexOf('\n--\n'));
    assert.ok(foot.includes('\n' + c.name + '\n') && foot.includes(POSTAL) && foot.includes('Unsubscribe: ' + f.unsubscribeUrl));
    const htmlFoot = m.html.slice(m.html.indexOf('border-top:1px solid'));
    assert.ok(htmlFoot.includes('>' + c.name + '</p>') && htmlFoot.includes(POSTAL));
    assert.ok(htmlFoot.includes('<a class="ln" href="' + f.unsubscribeUrl + '"') && htmlFoot.includes('>Unsubscribe:</a> ') && htmlFoot.includes(f.unsubscribeUrl + '</span>'));
    assert.equal(m.headers['List-Unsubscribe'], '<' + f.unsubscribeUrl + '>');
    assert.equal(m.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
    assert.doesNotMatch(m.text, /<[a-z!\/][^>]*>/i);
    assert.doesNotMatch(m.text, /&[a-z]+;|&#\d+;/i);
    const visible = htmlToText(m.html);
    const htmlWords = new Set(words(visible));
    for (const w of words(m.text)) assert.ok(htmlWords.has(w), c.name + ': text word missing from HTML: ' + w);
    const textWords = new Set(words(m.text));
    for (const w of words(visible)) assert.ok(textWords.has(w), c.name + ': HTML word missing from text: ' + w);
    assert.match(m.html, /@media \(prefers-color-scheme: dark\)/);
  });

  test(c.name + ': link text and button text contrast >= 4.5:1 in light and dark mode', () => {
    const b = emailBrand(c);
    const m = build(c);
    const dark = m.html.slice(m.html.indexOf('@media (prefers-color-scheme: dark)'));
    const darkRule = (sel) => { const x = new RegExp(sel.replace(/[.*+?^$()|[\]\\]/g, '\\$&') + '\\{([^}]*)\\}').exec(dark); assert.ok(x, 'dark rule ' + sel); return x[1]; };
    const color = (css, prop) => { const x = new RegExp('(?:^|;)' + prop + ':(#[0-9a-f]{6})', 'i').exec(css); assert.ok(x, prop + ' in ' + css); return x[1]; };
    const linkLight = /<a class="ln" href="[^"]+" style="color:(#[0-9a-f]{6})/i.exec(m.html)[1];
    const btnTag = /<a class="btn-a"[^>]*style="([^"]*)"/.exec(m.html)[1];
    const btnBgLight = /bgcolor="(#[0-9a-f]{6})"/.exec(m.html)[1];
    const btnFgLight = color(btnTag, 'color');
    assert.equal(linkLight, b.light.link);
    for (const bg of [LIGHT.card, LIGHT.page]) assert.ok(contrast(linkLight, bg) >= 4.5, c.name + ' light link ' + contrast(linkLight, bg).toFixed(2));
    assert.ok(contrast(btnFgLight, btnBgLight) >= 4.5, c.name + ' light button ' + contrast(btnFgLight, btnBgLight).toFixed(2));
    assert.ok(contrast(LIGHT.muted, LIGHT.card) >= 4.5);
    const linkDark = color(darkRule('.ln,.ln a'), 'color');
    const btnBgDark = color(darkRule('.btn td'), 'background');
    const btnFgDark = color(darkRule('.btn-a'), 'color');
    const cardDark = color(darkRule('.card'), 'background');
    const pageDark = color(darkRule('.bg'), 'background');
    assert.equal(cardDark, DARK.card);
    for (const bg of [cardDark, pageDark]) assert.ok(contrast(linkDark, bg) >= 4.5, c.name + ' dark link ' + contrast(linkDark, bg).toFixed(2));
    assert.ok(contrast(btnFgDark, btnBgDark) >= 4.5, c.name + ' dark button ' + contrast(btnFgDark, btnBgDark).toFixed(2));
    assert.ok(contrast(DARK.muted, DARK.card) >= 4.5);
    assert.ok(contrast(DARK.text, DARK.card) >= 4.5 && contrast(LIGHT.text, LIGHT.card) >= 4.5);
  });
}

test('GreenPut verification keeps the code and signed link as alternatives in both variants', () => {
  const { c } = contents.find(({ c }) => c.domain === 'greenput.com');
  const f = fields(c);
  const plain = verificationCodeEmail({ ...f, siteName: c.name, domain: c.domain });
  const branded = build(c);
  assert.equal(plain.subject, 'Your GreenPut verification code');
  assert.equal(branded.subject, 'GreenPut: Confirm your email');
  for (const message of [plain, branded]) {
    assert.match(message.html, /Thanks for joining the GreenPut waitlist/);
    assert.ok(message.html.includes('>' + CODE + '</p>'));
    assert.ok(message.html.includes('href="' + f.link + '">Confirm email</a>'));
    assert.ok(!message.html.includes('>' + f.link));
    assert.ok(message.text.includes('Or open this link: ' + f.link));
    assert.ok(message.text.includes('It expires in 15 minutes.'));
    assert.match(message.html, /GreenPut · greenput\.com/);
    assert.match(message.html, /@media \(prefers-color-scheme: dark\)/);
    assert.doesNotMatch(message.html, /<(img|svg|script)\b/);
    assert.equal(message.headers['List-Unsubscribe'], '<' + f.unsubscribeUrl + '>');
    assert.equal(message.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  }
  assert.ok(branded.text.includes(POSTAL) && branded.html.includes(POSTAL));
  assert.ok(branded.html.includes('href="' + f.unsubscribeUrl + '">Unsubscribe</a>'));
  assert.ok(!plain.text.includes(POSTAL) && !plain.html.includes(POSTAL));
  for (const theme of [LIGHT, DARK]) {
    assert.ok(contrast(theme.text, theme.card) >= 4.5);
    assert.ok(contrast(theme.muted, theme.card) >= 4.5);
  }
});

test('structural snapshot: the T4BS text part is stable and readable', () => {
  const c = contents.find((x) => x.c.name === 'T4BS').c;
  assert.equal(build(c).text, [
    'T4BS', '',
    'Your T4BS verification code is:', '',
    '042917', '',
    'Enter it on t4bs.com. It expires in 15 minutes.', '',
    "If this wasn't you, ignore this email.", '',
    'Confirm my email', 'Or open this link: https://t4bs.com/confirm/tok3nABC.sig', '',
    '--', 'T4BS', POSTAL, 'Unsubscribe: https://t4bs.com/unsubscribe/uns8bTOK.sig', '',
  ].join('\n'));
});

test('building fails closed without a usable postal address, and never falls back to a hardcoded one', () => {
  const c = contents[0].c;
  for (const postalAddress of [undefined, null, '', '   ', 42, 'x'.repeat(201), 'Line\u0000break', 'PLACEHOLDER-REPLACE-BEFORE-FIRST-CUSTOMER-MAIL', '  PLACEHOLDER later']) {
    assert.equal(usablePostalAddress(postalAddress), null, String(postalAddress));
    assert.throws(() => build(c, { postalAddress }), /postal-address-missing/, String(postalAddress));
    assert.throws(() => buildBrandedEmail({ content: c, subject: 'Hello', paragraphs: ['Hi'], unsubscribeUrl: fields(c).unsubscribeUrl, postalAddress }), /postal-address-missing/);
    assert.equal(verificationEmail({ ...fields(c), postalAddress }).branded, false);
  }
  assert.equal(usablePostalAddress('  1  Example St '), '1 Example St');
  assert.equal(verificationEmail(fields(c)).branded, true);
  for (const f of ['email-template.js', 'mailer.js', 'site.js']) {
    const src = fs.readFileSync(path.join(root, 'libs/greenput/src', f), 'utf8');
    assert.doesNotMatch(src, /\d+\s+[A-Z][a-z]+\s+(St|Street|Ave|Avenue|Rd|Road|Blvd|Way|Suite)\b/, f);
  }
});

test('a missing or non-https unsubscribe link is refused', () => {
  const c = contents[0].c;
  for (const unsubscribeUrl of [undefined, '', 'http://x.com/unsubscribe/a', 'https://x.com/a b']) assert.throws(() => build(c, { unsubscribeUrl }), /unsubscribe/);
});

test('site names and content are escaped in HTML; From display names are header-safe', () => {
  const c = { ...contents[0].c, name: '<b>"X" & Co</b>' };
  const m = build(c, { postalAddress: 'A <B> St' });
  assert.ok(!m.html.includes('<b>'));
  assert.ok(m.html.includes('&lt;b&gt;&quot;X&quot; &amp; Co&lt;/b&gt;'));
  assert.ok(m.html.includes('A &lt;B&gt; St'));
  assert.equal(fromDisplayName('T4BS'), 'T4BS');
  assert.equal(fromDisplayName('A "B" <c>\r\n'), 'A B c');
  assert.equal(fromDisplayName('Dugan, Labs'), '"Dugan, Labs"');
});

test('the binding mailer sends the branded message with the site From name and both parts unchanged (transactional)', async () => {
  const c = contents.find((x) => x.c.name === 'T4BS').c;
  const m = build(c);
  const b = { calls: [], async send(x) { this.calls.push(x); return { messageId: 'cf-1' }; } };
  const { fromName, ...msg } = m;
  const r = await envMailer({ EMAIL: b, EMAIL_FROM: 'hello@notify.greenput.com', MAIL_SENDING: 'on' }, fromName).send({ to: 'a@example.com', ...msg });
  assert.equal(r.success, true);
  assert.deepEqual(b.calls[0].from, { email: 'hello@notify.greenput.com', name: 'T4BS' });
  assert.equal(b.calls[0].html, m.html);
  assert.equal(b.calls[0].text, m.text);
  assert.equal(b.calls[0].headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
});

// ---- Live signup path (site.js) ----
const leadsStub = (email) => ({ async fetch(u) { if (String(u).endsWith('/suppression/check')) return new Response(JSON.stringify({ suppressed: false })); return new Response(JSON.stringify({ ok: true, doi: { token: 'abcdefghijklmnop.sig', unsub: 'unsubtokenabcdefgh.sig', email, code: CODE, codeTtlMinutes: 15 } })); } });
async function signupSend(content, env, mailer) {
  const site = createTenant({ ...content, signup: { ...(content.signup ?? {}), enabled: true, doubleOptIn: { enabled: true } } }, undefined, { mailer });
  const fd = new FormData();
  for (const [k, v] of Object.entries({ email: 'a@example.com', consent: 'yes', consent_version: 'v2', 'cf-turnstile-response': 'tok' })) fd.set(k, v);
  return site.fetch(new Request('https://' + content.domain + '/api/lead', { method: 'POST', body: fd, headers: { accept: 'application/json' } }), { LEADS: leadsStub('a@example.com'), TURNSTILE_SITE_KEY: 'k', ...env });
}
const recorder = () => ({ sent: [], async send(m) { this.sent.push(m); return { success: true, messageId: 'r' }; } });

test('signup sends the branded template with the footer when MAIL_POSTAL_ADDRESS is usable, on every site', async () => {
  for (const { c } of contents) {
    const m = recorder();
    const res = await signupSend(c, { MAIL_POSTAL_ADDRESS: POSTAL }, m);
    assert.equal(res.status < 400, true, c.name);
    assert.equal(m.sent.length, 1, c.name);
    const s = m.sent[0];
    assert.equal(s.subject, c.name + ': Confirm your email');
    assert.ok(s.text.includes(POSTAL) && s.html.includes(POSTAL), c.name);
    assert.ok(s.text.includes('Unsubscribe: https://' + c.domain + '/unsubscribe/'), c.name);
    assert.equal(s.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  }
});

test('signup keeps the plain code email while MAIL_POSTAL_ADDRESS is missing or a placeholder (live mail keeps flowing)', async () => {
  for (const env of [{}, { MAIL_POSTAL_ADDRESS: '' }, { MAIL_POSTAL_ADDRESS: 'PLACEHOLDER-REPLACE' }]) {
    const m = recorder();
    const res = await signupSend(contents[3].c, env, m);
    assert.equal(res.status < 400, true);
    assert.equal(m.sent.length, 1);
    assert.equal(m.sent[0].subject, 'Your GreenPut verification code');
    assert.ok(!m.sent[0].text.includes('PLACEHOLDER'));
  }
});

// ---- PII-free send log ----
const FAKE_EMAIL = 'pii.canary.zq9@canary-recipient.example';
const FAKE_BODY = 'BODYCANARY-7f3a-secret-snippet';
const FAKE_TOKEN = 'TOKENCANARY9f8e7d.sig';
const FAKE_POSTAL = 'POSTALCANARY 99 Hidden Lane';
const LEAKS = [FAKE_EMAIL, 'pii.canary', 'canary-recipient', FAKE_BODY, FAKE_TOKEN, 'TOKENCANARY', FAKE_POSTAL, 'Hidden Lane'];

async function captureLogs(fn) {
  const out = [];
  const orig = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  for (const k of Object.keys(orig)) console[k] = (...a) => out.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '));
  let thrown = null, result;
  try { result = await fn(); } catch (e) { thrown = e; } finally { Object.assign(console, orig); }
  return { out: out.join('\n'), thrown, result };
}
const assertNoLeaks = (s, label) => { for (const leak of LEAKS) assert.ok(!String(s).includes(leak), label + ' leaked ' + leak); };

test('PII-free send log: success and failure paths log status, counts and codes only', async () => {
  const c = contents[5].c;
  const msg = brandedVerificationEmail({ content: c, code: CODE, ttlMinutes: 15, link: 'https://' + c.domain + '/confirm/' + FAKE_TOKEN, unsubscribeUrl: 'https://' + c.domain + '/unsubscribe/' + FAKE_TOKEN, postalAddress: FAKE_POSTAL });
  const { fromName, ...body } = msg;
  const full = { to: FAKE_EMAIL, ...body, subject: body.subject + ' ' + FAKE_BODY };
  const okBinding = { async send() { return { messageId: 'cf-1' }; } };
  const badBinding = { async send() { const e = new Error('rejected ' + FAKE_EMAIL + ' ' + FAKE_BODY + ' ' + FAKE_TOKEN); e.code = 'E_DELIVERY_FAILED'; throw e; } };
  const leakyCode = { async send() { const e = new Error('x'); e.code = FAKE_EMAIL; throw e; } };
  const env = (b) => ({ EMAIL: b, EMAIL_FROM: 'hello@notify.greenput.com', MAIL_SENDING: 'on', MAIL_POSTAL_ADDRESS: FAKE_POSTAL });

  const ok = await captureLogs(() => envMailer(env(okBinding), fromName).send(full));
  assert.equal(ok.result.success, true);
  assert.match(ok.out, /"status":"sent"/);
  assertNoLeaks(ok.out, 'mailer success log');

  const bad = await captureLogs(() => envMailer(env(badBinding), fromName).send(full));
  assert.deepEqual(bad.result, { success: false, error: 'mailer: E_DELIVERY_FAILED' });
  assert.match(bad.out, /"code":"E_DELIVERY_FAILED"/);
  assertNoLeaks(bad.out + JSON.stringify(bad.result), 'mailer failure');

  const leak = await captureLogs(() => envMailer(env(leakyCode), fromName).send(full));
  assert.equal(leak.result.success, false);
  assertNoLeaks(leak.out + JSON.stringify(leak.result), 'mailer failure with address-shaped code');

  const invalid = await captureLogs(() => envMailer(env(okBinding), fromName).send({ ...full, kind: 'commercial', headers: { 'X-A': FAKE_TOKEN + '\n' } }));
  assertNoLeaks(invalid.out + JSON.stringify(invalid.result), 'mailer invalid header');

  const noPostal = await captureLogs(() => bindingMailer(okBinding, { from: 'hello@notify.greenput.com', postalAddress: '' }).send({ ...full, kind: 'commercial' }));
  assert.equal(noPostal.result.error, 'mailer: postal-address-missing');
  assertNoLeaks(noPostal.out, 'mailer postal missing');

  const siteOk = await captureLogs(() => signupSend(c, { MAIL_POSTAL_ADDRESS: FAKE_POSTAL }, { async send() { return { success: true }; } }));
  assertNoLeaks(siteOk.out, 'site success');
  const siteBad = await captureLogs(() => signupSend(c, { MAIL_POSTAL_ADDRESS: FAKE_POSTAL }, { async send() { return { success: false, error: 'mailer: ' + FAKE_EMAIL + ' ' + FAKE_BODY }; } }));
  assertNoLeaks(siteBad.out, 'site failure');
  const siteThrow = await captureLogs(() => signupSend(c, { MAIL_POSTAL_ADDRESS: FAKE_POSTAL }, { async send() { throw new Error('boom ' + FAKE_EMAIL + ' ' + FAKE_TOKEN + ' ' + FAKE_BODY); } }));
  assertNoLeaks(siteThrow.out, 'site throw');
  const siteSup = await captureLogs(() => signupSend(c, { MAIL_POSTAL_ADDRESS: FAKE_POSTAL }, { async send() { return { success: false, error: 'suppressed' }; } }));
  assertNoLeaks(siteSup.out, 'site suppressed');
});

test('the PII leak check can fail: a raw log of the message is caught', async () => {
  const r = await captureLogs(() => { console.log('sent to ' + FAKE_EMAIL); });
  assert.throws(() => assertNoLeaks(r.out, 'control'));
});

test('safe log records drop free text and unknown fields', () => {
  assert.deepEqual(mailLogRecord({ event: 'mail-send', status: 'sent', count: 1 }), { event: 'mail-send', status: 'sent', count: 1 });
  assert.equal(mailErrorCode('mailer: E_RATE'), 'mailer: E_RATE');
  assert.equal(mailErrorCode('failed for ' + FAKE_EMAIL), 'send-failed');
  assert.equal(mailErrorCode({ code: FAKE_TOKEN }), 'send-failed');
  const rec = mailLogRecord({ event: FAKE_EMAIL, status: FAKE_BODY, code: 'x ' + FAKE_TOKEN, template: FAKE_EMAIL, count: '3', to: FAKE_EMAIL });
  assertNoLeaks(JSON.stringify(rec), 'record');
  const lines = [];
  logMailEvent({ status: 'failed', code: FAKE_BODY }, (l) => lines.push(l));
  assert.deepEqual(JSON.parse(lines[0]), { event: 'mail-send', status: 'failed', code: 'send-failed' });
});
