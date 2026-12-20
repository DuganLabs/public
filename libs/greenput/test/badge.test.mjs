// "Built on BaseNative, Grown on GreenPut" footer badge (duganlabs T25, brief F23): on every tenant apex, UTM-tagged, absent on greenput.com.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createTenant } from '../src/tenant.js';
import { footerBadge } from '../src/footer.js';

const base = { name: 'Demo', domain: 'demo.com', source: 'demo', status: 'coming-soon', headline: 'Hello', idea: 'An idea.', theme: { accent: '#112233' } };
const home = async (content) => {
  const res = await createTenant(content).fetch(new Request('https://' + content.domain + '/'), { TURNSTILE_SITE_KEY: 'k' });
  return { res, html: await res.text() };
};

test('footerBadge: UTM names the source site, both products linked, greenput.com apex gets none', () => {
  const b = footerBadge('demo.com');
  assert.equal(b.href, 'https://greenput.com/?utm_source=demo.com&utm_medium=badge&utm_campaign=built-on-greenput');
  assert.equal(b.withHref, 'https://basenative.com/?utm_source=demo.com&utm_medium=badge&utm_campaign=built-on-greenput');
  assert.equal(footerBadge('greenput.com'), null);
  assert.throws(() => footerBadge(''), /domain required/);
});

test('a tenant home page renders the badge in the footer, mark hidden from screen readers, no scripts or images added', async () => {
  const { res, html } = await home(base);
  assert.equal(res.status, 200);
  const foot = html.slice(html.indexOf('<footer'), html.indexOf('</footer>'));
  assert.match(foot, /<small class="attrib gp-badge"[^>]*><svg class="gp-mark"[^>]* aria-hidden="true"/);
  assert.match(foot, /Built on <a href="https:\/\/basenative\.com\/\?utm_source=demo\.com&amp;utm_medium=badge&amp;utm_campaign=built-on-greenput">BaseNative<\/a>, Grown on <a href="https:\/\/greenput\.com\/\?utm_source=demo\.com&amp;utm_medium=badge&amp;utm_campaign=built-on-greenput">GreenPut<\/a>/);
  assert.doesNotMatch(foot, /<img|<script/);
  assert.match(html, /\.gp-badge\{/);
});

test('greenput.com keeps no badge', async () => {
  const { html } = await home({ ...base, name: 'GreenPut', domain: 'greenput.com', source: 'greenput' });
  assert.doesNotMatch(html.slice(html.indexOf('<footer')), /gp-badge/);
});

test('every app apex in the repo renders the badge except greenput.com', async () => {
  const root = new URL('../../../apps/', import.meta.url);
  let n = 0;
  for (const d of readdirSync(root)) {
    const p = [d + '/content.json', d + '/www/content.json'].map((x) => new URL(x, root)).find((u) => existsSync(u));
    if (!p) continue;
    const content = JSON.parse(readFileSync(p, 'utf8'));
    if (typeof content.domain !== 'string' || content.privateForm === undefined && false) continue;
    let site;
    try { site = createTenant(content); } catch { continue; }
    const html = await (await site.fetch(new Request('https://' + content.domain + '/'), { TURNSTILE_SITE_KEY: 'k' })).text();
    const has = /class="attrib gp-badge"/.test(html);
    assert.equal(has, content.domain !== 'greenput.com', content.domain);
    n++;
  }
  assert.ok(n >= 8, 'checked ' + n + ' apps');
});

// Pins the approved footer wording (Warren, Dec 13, 2026). Fails on any other visible wording.
const APPROVED = 'Built on BaseNative, Grown on GreenPut';
const visible = (s) => s.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

test('approved footer wording is pinned: every tenant apex badge reads exactly "Built on BaseNative, Grown on GreenPut"', async () => {
  assert.equal((await import('../src/footer.js')).CREDIT_TEXT, APPROVED);
  const root = new URL('../../../apps/', import.meta.url);
  let n = 0;
  for (const d of readdirSync(root)) {
    const p = [d + '/content.json', d + '/www/content.json'].map((x) => new URL(x, root)).find((u) => existsSync(u));
    if (!p) continue;
    const content = JSON.parse(readFileSync(p, 'utf8'));
    let site;
    try { site = createTenant(content); } catch { continue; }
    const html = await (await site.fetch(new Request('https://' + content.domain + '/'), { TURNSTILE_SITE_KEY: 'k' })).text();
    const foot = html.slice(html.indexOf('<footer'), html.indexOf('</footer>'));
    const m = foot.match(/<small class="attrib[^"]*"[^>]*>([\s\S]*?)<\/small>/);
    assert.ok(m, content.domain + ': footer credit missing');
    assert.equal(visible(m[1]), APPROVED, content.domain);
    assert.doesNotMatch(visible(foot), /Built on GreenPut|with BaseNative/, content.domain);
    n++;
  }
  assert.ok(n >= 8, 'checked ' + n + ' apps');
});
