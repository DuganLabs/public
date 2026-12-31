import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { publicInformationPage } from '@duganlabs/greenput/publishing';
import { createD1TenantConfigStore, createTenantSiteWorker } from '../src/index.js';

async function fixture(t, site = 'hipowerinc', mount = '') {
  const { db, DB } = d1();
  db.exec(buildSeedSql());
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));
  const env = { DB, OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: 'owner@example.com,other@example.com',
    TEST_OWNER_EMAILS: 'reader@example.com', TENANT_PUBLICATION_SITE: site };
  t.after(() => db.close());
  const editor = 'private.' + site + '.com' + mount + '/publish';
  const worker = createTenantSiteWorker();
  const signed = async (email) => OWNER_SESSION_COOKIE + '=' + await signOwnerSession(email, env.OWNER_AUTH_SECRET);
  const owner = await signed('owner@example.com');
  const run = (url, init) => worker.fetch(new Request('https://' + url, init), env);
  const get = (host, cookie = owner) => run(host, { headers: { cookie } });
  async function form(host = editor) {
    const page = await get(host);
    assert.equal(page.status, 200, host);
    const html = await page.text();
    const cookie = page.headers.get('set-cookie')?.split(';')[0];
    const generation = html.match(/name="generation" value="(\d+)"/)?.[1];
    const token = html.match(/name="token" value="([^"]+)"/)?.[1];
    assert.ok(generation && token && cookie, host);
    return (action, data = {}, headers = {}) => run(host, {
      method: 'POST', body: new URLSearchParams({ generation, token, action, ...data }),
      headers: { origin: new URL('https://' + host).origin, cookie: owner + '; ' + cookie, ...headers },
    });
  }
  return { db, env, signed, run, get, form, owner, editor };
}

const draft = { headline: 'First private revision', summary: 'An independent local example.' };
const story = { slug: 'note', title: 'Draft note', summary: 'A private summary', category: 'News',
  body: 'Paragraph one\nAnother paragraph', author: 'Editorial desk' };

test('branding and information pages persist in the site revision across reloads and restores', async t => {
  const { db, env, run, get, form, owner, editor } = await fixture(t, 't4bs', '/owner');
  const pages = editor + '/pages';
  const preview = 'private.t4bs.com/owner/preview/pages/';
  const brand = { displayName: 'Sample & Co', primary: '#27644D' };
  const page = { slug: 'about-us', title: 'About the team', summary: 'Meet our team.',
    title1: 'Our work', body1: 'An example project.' };
  const reload = async path => (await createTenantSiteWorker().fetch(
    new Request('https://' + path, { headers: { cookie: owner } }), env)).text();
  const saved = version => JSON.parse(db.prepare(`SELECT c.manifest_json FROM tenant_site_configs c
    JOIN tenants t ON t.id=c.tenant_id WHERE t.slug='t4bs' AND version=?`).get(version).manifest_json);
  const base = saved(1);
  const submit = async (action, data) => (await form())(action, data);
  const save = async data => (await form(pages))('page', data);
  assert.match(await reload(editor), /href="\/owner\/publish\/pages"/);
  assert.equal((await submit('brand', brand)).status, 303);
  assert.match(await reload(editor), /value="Sample &amp; Co"/);
  const created = await save(page);
  assert.equal(created.status, 303);
  assert.equal(created.headers.get('location'), '/owner/publish/pages?result=page&edit=about-us');
  assert.match(await reload(editor), /href="\/owner\/publish\/pages\?edit=about-us"/);
  const edit = await reload(pages + '?edit=about-us');
  assert.ok(edit.includes(page.body1));
  assert.match(edit, /href="\/owner\/preview\/pages\/about-us\?revision=3"/);
  const document = await get(preview + 'about-us?revision=3');
  assert.equal(document.status, 200);
  assert.match(document.headers.get('content-security-policy'), /form-action 'none'; sandbox/);
  assert.match(document.headers.get('cache-control'), /no-store/);
  const html = await document.text();
  for (const value of ['Sample &amp; Co', '#27644d', page.title, page.summary, page.title1, page.body1]) {
    assert.ok(html.includes(value), value);
  }
  assert.doesNotMatch(html, /<form|<script|<iframe/i);
  assert.equal((await submit('publish', { version: 3 })).status, 303);
  assert.equal((await save({ ...page, slug: 'another', title: 'Another page' })).status, 303);
  assert.equal((await save({ ...page, editing: page.slug, title: 'Revised page' })).status, 303);
  assert.equal((await get(preview + 'about-us?revision=3')).status, 409);
  assert.match(await reload(preview + 'about-us?revision=5'), /Revised page/);
  assert.match(await reload(preview + 'another?revision=5'), /Another page/);
  assert.equal((await submit('publish', { version: 5 })).status, 303);
  const review = await reload(editor + '?revision=3');
  assert.match(review, /Sample &amp; Co/);
  assert.match(review, /About the team/);
  assert.equal((await submit('rollback', { version: 3 })).status, 303);
  const current = db.prepare("SELECT marketing_version, draft_version, coming_soon FROM tenants WHERE slug='t4bs'").get();
  assert.deepEqual({ ...current }, { marketing_version: 3, draft_version: 5, coming_soon: 1 });
  const restored = saved(current.marketing_version);
  assert.equal(restored.siteName, base.siteName);
  assert.equal(restored.brand.mark, base.brand.mark);
  assert.deepEqual(restored.pages.slice(0, base.pages.length), base.pages);
  assert.equal(restored.pages.at(-1).path, '/pages/about-us');
  const candidate = restored.pages.at(-1);
  assert.deepEqual(publicInformationPage(candidate), candidate);
  candidate.sections[0].props.primaryCta = { href: '/login', label: 'Sign in' };
  assert.equal(publicInformationPage(candidate), null);
  assert.equal(saved(5).pages.length, base.pages.length + 2);
  assert.equal((await run('t4bs.com/pages/about-us')).status, 404);
  assert.doesNotMatch(await (await run('t4bs.com/')).text(), /Sample &amp; Co/);
});

test('page and brand commands reject authority fields, unsafe paths, markup and conflicts', async t => {
  const { db, run, get, form, editor } = await fixture(t);
  const pages = editor + '/pages';
  const page = { slug: 'about', title: 'About', summary: 'An example page.' };
  const brand = { displayName: 'Example', primary: '#27644d' };
  const save = await form(pages);
  const home = await form();
  assert.equal((await run(pages)).status, 403);
  assert.equal((await home('page', page)).status, 400);
  assert.equal((await save('brand', brand)).status, 400);
  assert.equal((await home('brand', { ...brand, mark: 'another' })).status, 400);
  assert.equal((await home('brand', { ...brand, primary: 'red' })).status, 422);
  assert.equal((await home('brand', { ...brand, displayName: '<script>' })).status, 422);
  assert.equal((await save('page', { ...page, path: '/terms' })).status, 400);
  assert.equal((await save('page', { ...page, template: 'AdminConsolePage' })).status, 400);
  assert.equal((await save('page', { ...page, token: 'x' })).status, 403);
  assert.equal((await save('page', page, { origin: 'https://private.t4bs.com' })).status, 403);
  for (const slug of ['../terms', '/login', 'one/two', '%2e%2e', 'a.b', 'a--b', 'a'.repeat(65)])
    assert.equal((await save('page', { ...page, slug })).status, 422, slug);
  assert.equal((await save('page', { ...page, title1: 'Missing text' })).status, 422);
  assert.equal((await save('page', { ...page, summary: '<b>HTML</b>' })).status, 422);
  assert.equal((await save('page', page)).status, 303);
  assert.equal((await home('brand', brand)).status, 409);
  assert.equal((await (await form(pages))('page', page)).status, 409);
  assert.equal((await get(pages + '?edit=unknown')).status, 404);
  assert.equal((await run('private.hipowerinc.com/preview/pages/about')).status, 403);
  assert.equal(db.prepare('SELECT SUM(site_generation) AS edits FROM tenants').get().edits, 1);
});

test('only a separately enabled, live marketing revision serves information pages and navigation', async t => {
  const { db, env, run, form, editor } = await fixture(t);
  const command = async (action, data) => (await form())(action, data);
  const save = async page => (await form(editor + '/pages'))('page', page);
  const home = async () => (await run('hipowerinc.com/')).text();
  const about = 'hipowerinc.com/pages/about';
  const team = 'hipowerinc.com/pages/team';
  const hidden = async () => {
    assert.equal((await run(about)).status, 404);
    assert.doesNotMatch(await home(), /href="\/pages\//);
  };
  const first = { slug: 'about', title: 'About the workshop', summary: 'Our local projects.' };
  assert.equal((await command('brand', { displayName: 'Sample Workshop', primary: '#27644D' })).status, 303);
  assert.equal((await save(first)).status, 303);
  env.TENANT_LAUNCH_SITE = env.TENANT_PAGES_SITE = 'hipowerinc';
  await hidden();
  assert.equal((await command('publish', { version: 3 })).status, 303);
  await hidden();
  delete env.TENANT_PAGES_SITE;
  assert.equal((await command('launch')).status, 303);
  await hidden();
  env.TENANT_PAGES_SITE = 'hipowerinc';
  for (const gate of ['TENANT_PUBLICATION_SITE', 'TENANT_LAUNCH_SITE', 'TENANT_PAGES_SITE']) {
    env[gate] = 'boxsized';
    await hidden();
    env[gate] = 'hipowerinc';
  }
  const landing = await home();
  assert.match(landing, /href="\/pages\/about"/);
  assert.match(landing, /action="\/api\/lead"/);
  const response = await run(about);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-cache|must-revalidate/);
  const html = await response.text();
  assert.match(html, /Sample Workshop/);
  assert.match(html, /Our local projects/);
  assert.match(html, /href="\/privacy"/);
  assert.doesNotMatch(html, /action="\/api\/lead"|turnstile\/v0/);
  assert.equal((await run(about, { method: 'HEAD' })).status, 200);
  assert.equal((await run(about, { method: 'POST' })).status, 404);
  assert.equal((await run('hipowerinc.com:8443/pages/about')).status, 404);
  assert.equal((await run('boxsized.com/pages/about')).status, 404);
  assert.equal((await run('hipowerinc.greenput.com/pages/about')).headers.get('location'), 'https://' + about);
  assert.equal((await save({ slug: 'team', title: 'Meet the team', summary: 'Local specialists.' })).status, 303);
  assert.equal((await run(team)).status, 404);
  assert.equal((await command('publish', { version: 4 })).status, 303);
  assert.match(await (await run(about)).text(), /href="\/pages\/team"/);
  assert.match(await (await run(team)).text(), /Local specialists/);
  assert.equal((await command('rollback', { version: 3 })).status, 303);
  assert.equal((await run(team)).status, 404);
  assert.doesNotMatch(await home(), /href="\/pages\/team"/);
  assert.equal((await run(about)).status, 200);

  const store = createD1TenantConfigStore(env.DB);
  const inconsistent = createTenantSiteWorker({ store: { async getActiveByHostname(hostname) {
    const entry = await store.getActiveByHostname(hostname);
    entry.config.manifest.pages.at(-1).sections[0].props.headline = 'Unverified copy';
    return entry;
  } } });
  assert.equal((await inconsistent.fetch(new Request('https://' + about), env)).status, 404);
  assert.equal((await command('pause')).status, 303);
  await hidden();
  assert.equal((await command('launch')).status, 303);
  db.prepare(`INSERT INTO tenant_hostnames (hostname, tenant_id, role)
    SELECT 'duplicate.example.com', id, 'public_apex' FROM tenants WHERE slug='hipowerinc'`).run();
  await hidden();
});

test('HiPowerInc private draft, preview, publish, separate visibility, rollback and pause', async t => {
  const { db, env, run, get, form, editor } = await fixture(t);
  const send = async (...args) => (await form())(...args);
  const home = async () => (await run('hipowerinc.com/')).text();
  const preview = 'private.hipowerinc.com/preview';
  const visible = async text => assert.ok((await home()).includes(text), text);
  const hidden = async text => assert.ok(!(await home()).includes(text), text);
  assert.equal((await get(preview)).status, 404);
  const stale = await form();
  assert.equal((await send('save', draft)).status, 303);
  assert.equal((await stale('save', draft)).status, 409);
  await hidden(draft.headline);
  const privatePage = await get(preview);
  assert.equal(privatePage.status, 200);
  assert.match(privatePage.headers.get('content-security-policy'), /form-action 'none'; sandbox/);
  assert.match(privatePage.headers.get('cache-control'), /no-store/);
  assert.match(privatePage.headers.get('x-robots-tag'), /noindex/);
  const html = await privatePage.text();
  assert.ok(html.includes('Draft preview') && html.includes(draft.headline));
  assert.ok(!/<form|<script|turnstile\/v0|<iframe/i.test(html));
  assert.equal((await run(preview)).status, 403);
  assert.equal((await run(preview, { method: 'POST' })).status, 405);
  assert.equal((await send('rollback', { version: 2 })).status, 422);
  assert.equal((await send('publish', { version: 2 })).status, 303);
  await hidden(draft.headline);
  assert.equal((await send('launch')).status, 403);
  env.TENANT_LAUNCH_SITE = 'hipowerinc';
  assert.equal((await send('launch')).status, 303);
  await visible(draft.headline);
  const second = 'A different revision';
  assert.equal((await send('save', { ...draft, headline: second })).status, 303);
  await hidden(second);
  assert.equal((await send('publish', { version: 3 })).status, 303);
  await visible(second);
  db.exec(buildSeedSql());
  db.exec(readFileSync(new URL('../seed.sql', import.meta.url), 'utf8'));
  await visible(second);
  const review = await get(editor + '?revision=2');
  assert.ok((await review.text()).includes('Restore revision 2'));
  assert.equal((await send('rollback', { version: 2 })).status, 303);
  await visible(draft.headline);
  assert.ok((await (await get(preview)).text()).includes(second));
  delete env.TENANT_LAUNCH_SITE;
  assert.equal((await send('publish', { version: 3 })).status, 403);
  assert.equal((await send('pause')).status, 303);
  await hidden(draft.headline);
  await hidden(second);
});

test('publication requires the exact enabled host, primary owner, bounded form and current CSRF token', async t => {
  const { db, env, signed, run, get, form, editor } = await fixture(t);
  assert.equal((await run(editor)).status, 403);
  for (const email of ['reader@example.com', 'other@example.com']) {
    assert.equal((await get(editor, await signed(email))).status, 403);
  }
  for (const host of ['admin.hipowerinc.com', 'hipowerinc.com', 'private.boxsized.com']) {
    assert.ok(!(await (await get(host + '/publish')).text()).includes('Save draft'));
  }
  const submit = await form();
  assert.equal((await submit('save', { ...draft, tenantId: '2' })).status, 400);
  assert.equal((await submit('save', { ...draft, token: 'invalid' })).status, 403);
  assert.equal((await submit('save', draft, { origin: 'https://private.boxsized.com' })).status, 403);
  assert.equal((await submit('save', { ...draft, summary: 'x'.repeat(9000) })).status, 413);
  assert.equal((await submit('article', story)).status, 400);
  delete env.TENANT_PUBLICATION_SITE;
  assert.ok(!(await (await get(editor)).text()).includes('Save draft'));
  assert.equal(db.prepare('SELECT SUM(site_generation) AS edits FROM tenants').get().edits, 0);
});

test('BoxSized and GreenPut show owners how to check publishing access without granting it', async t => {
  for (const site of ['boxsized', 'greenput']) {
    const { env, signed, get, editor } = await fixture(t, site);
    delete env.TENANT_PUBLICATION_SITE;
    const hub = 'private.' + site + '.com/';
    const html = await (await get(hub)).text();
    assert.ok(html.includes('app.greenput.com/settings?tab=sites&amp;site=' + site));
    assert.doesNotMatch(html, /href="\/publish"/);
    assert.doesNotMatch(await (await get(editor)).text(), /Save draft/);
    const reader = await get(hub, await signed('reader@example.com'));
    assert.doesNotMatch(await reader.text(), /Publishing access|href="\/publish"/);
  }
});

test('owner shortcuts and previews follow the two existing mounts and the ordinary private hub', async t => {
  for (const site of ['t4bs', 'pendingbusiness', 'boxsized']) {
    const mount = site === 'boxsized' ? '' : '/owner';
    const { form, run, signed, get } = await fixture(t, site, mount);
    const hub = 'private.' + site + '.com' + mount;
    const link = 'href="' + mount + '/publish"';
    assert.ok((await (await get(hub)).text()).includes(link), site);
    assert.ok(!(await (await get(hub, await signed('other@example.com'))).text()).includes(link));
    assert.equal((await (await form())('save', draft)).status, 303);
    const preview = await get(hub + '/preview');
    assert.ok((await preview.text()).includes(draft.headline), site);
    assert.equal((await run(hub + '/preview', { method: 'HEAD' })).status, 403);
    assert.ok(!(await (await get(site + '.com/preview')).text()).includes(draft.headline));
  }
});

test('an inconsistent stored draft is never exposed, promoted or used as a base for edits', async t => {
  const { db, form, get, editor } = await fixture(t);
  db.exec(`INSERT INTO tenant_site_configs (tenant_id, version, status, manifest_json, manifest_sha256)
    SELECT id, 2, 'draft', '{"headline":"invalid private text"}', printf('%064d', 0)
    FROM tenants WHERE slug='hipowerinc'`);
  const page = await get(editor);
  const html = await page.text();
  assert.ok(html.includes('Draft unavailable') && !html.includes('invalid private text'));
  assert.equal((await get('private.hipowerinc.com/preview')).status, 404);
  assert.equal(db.prepare("SELECT marketing_version FROM tenants WHERE slug='hipowerinc'").get().marketing_version, null);
});

for (const mode of ['article', 'save']) test('a rejected ' + mode + ' form cannot reuse a newer draft revision', async t => {
  const site = await fixture(t, 'boxsized');
  const articles = site.editor + '/articles';
  assert.equal((await (await site.form(articles))('article', story)).status, 303);
  const host = mode === 'article' ? articles + '?edit=note' : site.editor;
  const submit = await site.form(host);
  const secondTab = await site.form(host);
  const update = mode === 'article'
    ? { ...story, editing: story.slug, title: 'Revised store name' }
    : { headline: 'Revised headline', summary: 'Reviewed introduction' };
  const rejected = mode === 'article'
    ? { ...update, title: 'Earlier store name', summary: 'Two\nlines' }
    : { ...update, headline: 'Earlier headline', summary: '' };
  const revisions = () => ({ ...site.db.prepare("SELECT draft_version,marketing_version FROM tenants WHERE slug='boxsized'").get() });
  const original = revisions();
  // Another tab saves after validation takes its snapshot but before the
  // response form is rendered. Exercise the real revision insert and triggers.
  const prepare = site.env.DB.prepare;
  let saved = false;
  t.mock.method(site.env.DB, 'prepare', sql => {
    const stmt = prepare(sql);
    if (saved || !sql.includes('c.version=t.draft_version OR')) return stmt;
    return { bind(...args) {
      const bound = stmt.bind(...args);
      return { async first() {
        const snapshot = await bound.first();
        saved = true;
        assert.equal((await secondTab(mode, update)).status, 303);
        return snapshot;
      } };
    } };
  });
  const response = await submit(mode, rejected);
  assert.equal(saved, true);
  assert.equal(response.status, 409);
  const html = await response.text();
  assert.match(html, /changed in another window/);
  assert.ok(html.includes(update.title ?? update.headline));
  assert.doesNotMatch(html, /Earlier headline|Earlier store name/);
  assert.doesNotMatch(html, /<[a-z][^>]*\saria-invalid="true"/i);
  assert.deepEqual(revisions(), { ...original, draft_version: original.draft_version + 1 });
});

test('BoxSized articles remain private until explicit launch and retain one URL through edits', async t => {
  const { form, run, get, editor, env } = await fixture(t, 'boxsized');
  const articles = editor + '/articles';
  const published = 'boxsized.com/articles/note';
  const send = async (...args) => (await form(articles))(...args);
  assert.equal((await send('article', story)).status, 303);
  assert.equal((await send('article', story)).status, 409);
  assert.equal((await send('article', { ...story, editing: story.slug, slug: 'different' })).status, 409);
  const draft = await get('private.boxsized.com/preview/articles/note');
  assert.equal(draft.status, 200);
  assert.ok((await draft.text()).includes('Paragraph one'));
  assert.equal((await run(published)).status, 404);
  assert.equal((await (await form())('publish', { version: 2 })).status, 303);
  assert.equal((await run(published)).status, 404);
  env.TENANT_LAUNCH_SITE = 'boxsized';
  assert.equal((await (await form())('launch')).status, 303);
  assert.ok((await (await run(published)).text()).includes('Paragraph one'));
  delete env.TENANT_LAUNCH_SITE;
  assert.equal((await run(published)).status, 404);
  assert.equal((await (await form())('pause')).status, 303);
  env.TENANT_LAUNCH_SITE = 'boxsized';
  assert.equal((await run(published)).status, 404);
});
