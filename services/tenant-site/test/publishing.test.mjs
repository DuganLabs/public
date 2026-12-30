import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { createTenantSiteWorker } from '../src/index.js';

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
