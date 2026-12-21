// t4bs/T763800: /owner/login on private.t4bs.com names itself on the private host.
// It gets a canonical on private.t4bs.com and og:url points there (it was the apex
// https://t4bs.com/owner/login). noindex stays, og:image stays the apex brand card,
// and the other sites' owner login pages keep their current head tags.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSite } from '../src/site.js';
import { appDir } from '../../../tools/deploy/app-dir.mjs';

const content = (app) => JSON.parse(readFileSync(new URL(`../../../${appDir(app)}/content.json`, import.meta.url), 'utf8'));
const head = async (site, url) => {
  const res = await site.fetch(new Request(url), {});
  assert.equal(res.status, 200, url);
  return (await res.text()).split('</head>')[0];
};
const tag = (html, re) => (html.match(re) ?? [null])[0];

test('t4bs /owner/login on private.t4bs.com: canonical and og:url on the private host, noindex kept, og:image unchanged', async () => {
  const site = createSite(content('t4bs'), undefined, { ownerMount: '/owner' });
  const html = await head(site, 'https://private.t4bs.com/owner/login');
  assert.equal(tag(html, /<link rel="canonical" href="[^"]*">/), '<link rel="canonical" href="https://private.t4bs.com/owner/login">');
  assert.equal(tag(html, /<meta property="og:url" content="[^"]*">/), '<meta property="og:url" content="https://private.t4bs.com/owner/login">');
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /<meta property="og:image" content="https:\/\/t4bs\.com\/og\.png">/);
  assert.doesNotMatch(html, /https:\/\/t4bs\.com\/owner\/login/);
});

test('t4bs /owner/login with ?next= keeps the same canonical and og:url', async () => {
  const site = createSite(content('t4bs'), undefined, { ownerMount: '/owner' });
  const html = await head(site, 'https://private.t4bs.com/owner/login?next=%2Fsubmit');
  assert.match(html, /<link rel="canonical" href="https:\/\/private\.t4bs\.com\/owner\/login">/);
  assert.match(html, /<meta property="og:url" content="https:\/\/private\.t4bs\.com\/owner\/login">/);
});

test('other sites keep the apex og:url and no canonical on their owner login', async () => {
  for (const [app, mount, path] of [['pendingbusiness', '/owner', '/owner/login'], ['basenative', undefined, '/login'], ['hipowerinc', undefined, '/login']]) {
    const c = content(app);
    const site = createSite(c, undefined, mount ? { ownerMount: mount } : {});
    const html = await head(site, `https://private.${c.domain}${path}`);
    assert.doesNotMatch(html, /rel="canonical"/, app);
    assert.equal(tag(html, /<meta property="og:url" content="[^"]*">/), `<meta property="og:url" content="https://${c.domain}${path}">`, app);
    assert.match(html, /<meta name="robots" content="noindex, nofollow">/, app);
  }
});

test('t4bs hub pages other than the login keep their head tags', async () => {
  const site = createSite(content('t4bs'), undefined, { ownerMount: '/owner' });
  const html = await head(site, 'https://private.t4bs.com/owner/owner-setup');
  assert.doesNotMatch(html, /rel="canonical"/);
  assert.match(html, /<meta property="og:url" content="https:\/\/t4bs\.com\/owner\/owner-setup">/);
});
