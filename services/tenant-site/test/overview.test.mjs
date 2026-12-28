import test from 'node:test';
import assert from 'node:assert/strict';
import '../../leads/test/_ts.mjs';
import leads from '../../leads/src/index.js';
import { TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { OWNER_MOUNTS } from '../src/private-hosts.js';
import { fixture } from './_studio-fixture.mjs';

const admin = 'admin.boxsized.com';
const path = admin + '/overview';

test('overview is optional, owner-only and never accepts a source override', async (t) => {
  const { get, env, run, signed, owner, db } = await fixture();
  t.after(() => db.close());
  const binding = t.mock.fn();
  env.LEADS = { fetch: binding };
  assert.equal((await get(path)).status, 404);
  assert.doesNotMatch(await (await get(admin)).text(), /href="\/overview"/);
  env.GREENPUT_OVERVIEW_ENABLED = 'true';
  assert.match(await (await get(admin)).text(), /href="\/overview"/);
  assert.equal((await get(path, '')).status, 303);
  assert.equal((await get(path, await signed('reader@example.com'))).status, 403);
  assert.equal((await get(path, await signed('other@example.com'))).status, 403);
  assert.equal((await get(path + '?source=basenative')).status, 404);
  assert.equal((await run(path, { method: 'POST', headers: { cookie: owner } })).status, 405);
  assert.equal(binding.mock.callCount(), 0);
});

test('all first-party overviews pair local release state with exactly one lead aggregate', async (t) => {
  const { get, env, run, owner, db, form } = await fixture();
  t.after(() => db.close());
  env.GREENPUT_OVERVIEW_ENABLED = 'true';
  const calls = [];
  env.LEADS = {
    fetch(url, init) {
      calls.push(url);
      return leads.fetch(new Request(url, init), { DB: env.DB });
    },
  };
  const add = db.prepare(
    "INSERT INTO leads(email,source,consent_version,status,created_at) VALUES (?,?,'v1','confirmed',?)",
  );
  add.run('recent@example.com', 'boxsized', new Date(Date.now() - 10_000).toISOString());
  add.run('previous@example.com', 'boxsized', new Date(Date.now() - 36 * 3600_000).toISOString());
  db.prepare("INSERT INTO leads(email,source,consent_version,status,created_at) VALUES (?,?,'v1','pending',?)")
    .run('pending@example.com', 'boxsized', new Date().toISOString());
  add.run('older@example.com', 'boxsized', '2021-03-05T00:00:00.000Z');
  assert.equal(
    (await (await form())('save', { headline: 'Private text', summary: 'Private summary' })).status,
    303,
  );
  for (const { domain, siteId } of Object.values(TENANT_EXPERIENCES)) {
    const response = await get('admin.' + domain + '/overview');
    assert.equal(response.status, 200, domain);
    assert.match(response.headers.get('cache-control'), /private, no-store/);
    assert.match(response.headers.get('x-robots-tag'), /noindex/);
    assert.equal(calls.at(-1), 'https://leads.internal/lead-summary?source=' + siteId);
    const html = await response.text();
    assert.ok(html.includes('https://private.' + domain + (OWNER_MOUNTS[siteId] ?? '') + '/leads'));
    assert.doesNotMatch(html, /<script|<form|<button|example\.com|Private text|Private summary/);
    assert.ok(html.includes('href="https://' + domain + '/"'));
    assert.match(html, /<dt>Marketing release<\/dt><dd>None<\/dd>/);
    assert.match(html, /aria-label="Confirmed leads by signup date"/);
    const counts = [...html.matchAll(/<dd>(\d+)<\/dd>/g)].map((item) => Number(item[1]));
    assert.deepEqual(counts, siteId === 'boxsized' ? [1, 2, 3] : [0, 0, 0], domain);
    if (siteId === 'boxsized') {
      assert.match(html, /<dt>Saved draft<\/dt><dd>Revision 2<\/dd>/);
      assert.match(html, /Your draft is private\.[\s\S]*Review draft/);
    } else {
      assert.doesNotMatch(html, /Open publishing|\/publish"/);
      assert.doesNotMatch(html, /Review draft/);
    }
    if (siteId === 'theduganhouse') assert.match(html, /Launch is on hold/);
    for (const [product, href] of [['duganlabs', '/operations'], ['greenput', '/workspaces']]) {
      assert.equal(html.includes('href="' + href + '"'), product === siteId, domain + href);
    }
  }
  assert.equal(calls.length, 11);
  assert.equal((await (await form())('publish', { version: 2 })).status, 303);
  const staged = await (await get(path)).text();
  assert.match(staged, /Coming soon[\s\S]*The draft matches the release\./);
  assert.doesNotMatch(staged, /Review draft/);
  assert.equal((await (await form())('launch')).status, 303);
  assert.match(await (await get(path)).text(), /Marketing site/);
  const head = await run(path, { method: 'HEAD', headers: { cookie: owner } });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal(calls.length, 13);
});

test('unavailable or inconsistent counts leave the site settings usable and counts unknown', async (t) => {
  const { get, env, db } = await fixture();
  t.after(() => db.close());
  env.GREENPUT_OVERVIEW_ENABLED = 'true';
  const valid = { source: 'boxsized', last1: 1, last7: 2, total: 3 };
  for (const data of [
    null,
    { ...valid, source: 'greenput' },
    { ...valid, total: 1 },
    { ...valid, last7: 1.5 },
    { ...valid, last1: -1 },
    { ...valid, other: 'untrusted' },
    'x'.repeat(600),
  ]) {
    env.LEADS = data ? { fetch: async () => Response.json(data) } : undefined;
    const html = await (await get(path)).text();
    assert.equal(html.match(/>Unknown</g)?.length, 3);
    assert.match(html, /Coming soon/);
    assert.match(html, /Retry lead counts/);
    assert.doesNotMatch(html, /untrusted|<dd>0<\/dd>/);
  }
});

test('the retained draft opens in the authorized editor after rollback and retry only reads evidence', async t => {
  const { env, db, get, form, editor } = await fixture();
  t.after(() => db.close());
  env.GREENPUT_OVERVIEW_ENABLED = 'true';
  const send = async (action, params) => assert.equal((await (await form())(action, params)).status, 303);
  await send('save', { headline: 'Release two', summary: 'Synthetic description.' });
  await send('publish', { version: 2 });
  await send('launch');
  await send('save', { headline: 'Private third revision', summary: 'A newer draft.' });
  await send('publish', { version: 3 });
  await send('rollback', { version: 2 });

  const calls = [];
  env.LEADS = { async fetch(url, init) {
    calls.push([url, init]);
    if (calls.length === 1) return new Response('Unavailable', { status: 503 });
    return leads.fetch(new Request(url, init), { DB: env.DB });
  } };
  const before = db.prepare('SELECT total_changes() AS changes').get();
  const html = await (await get(path)).text();
  assert.match(html, /Marketing site/);
  assert.match(html, /Marketing release<\/dt><dd>Revision 2<\/dd>/);
  assert.match(html, /Saved draft<\/dt><dd>Revision 3<\/dd>/);
  assert.doesNotMatch(html, /Private third revision|A newer draft/);
  assert.equal(html.match(/>Unknown</g)?.length, 3);
  const retry = html.match(/href="([^"]+)"[^>]*>[^<]*Retry lead counts/);
  assert.equal(retry?.[1], '/overview');
  const refreshed = await (await get(admin + retry[1])).text();
  assert.equal(refreshed.match(/<dd>0<\/dd>/g)?.length, 3);
  assert.doesNotMatch(refreshed, /Retry lead counts/);
  assert.deepEqual(calls, Array(2).fill(['https://leads.internal/lead-summary?source=boxsized', { redirect:'error' }]));
  assert.deepEqual(db.prepare('SELECT total_changes() AS changes').get(), before);

  const target = refreshed.match(/href="https:\/\/([^"]+)"[^>]*>[^<]*Review draft/);
  assert.equal(target?.[1], editor);
  const edit = await (await get(target[1])).text();
  assert.match(edit, /Private third revision/);
  assert.match(edit, /href="\/preview"/);
  const preview = await get(admin.replace('admin.', 'private.') + '/preview');
  assert.equal(preview.status, 200);
  assert.match(preview.headers.get('cache-control'), /no-store/);
  assert.match(await preview.text(), /Private third revision/);
  await send('pause');
  assert.match(await (await get(path)).text(), /Coming soon[\s\S]*Review draft/);
});

test('overview mirrors enabled site tools without invoking their data sources', async t => {
  const { env, get, db } = await fixture();
  t.after(() => db.close());
  env.GREENPUT_OVERVIEW_ENABLED = 'true';
  env.GREENPUT_ENGINEERING_ENABLED = 'false';
  env.STUDIO_OPERATIONS_ENABLED = 'false';
  const site = 'admin.greenput.com/overview';
  assert.doesNotMatch(await (await get(site)).text(), /href="\/(workspaces|provision|projects)"/);
  env.STUDIO_OPERATIONS_ENABLED = 'true';
  env.GREENPUT_PROVISIONING_ENABLED = 'true';
  env.GREENPUT_ENGINEERING_ENABLED = 'true';
  const directory = await (await get('admin.greenput.com/workspaces')).text();
  assert.match(directory, /href="https:\/\/admin\.greenput\.com\/overview"/);
  assert.doesNotMatch(directory, /href="https:\/\/admin\.greenput\.com\/workspaces"/);
  const html = await (await get(site)).text();
  assert.match(html, /href="\/workspaces"/);
  assert.match(html, /href="\/provision"/);
  assert.match(html, /href="\/projects"/);
  assert.doesNotMatch(await (await get(path)).text(), /href="\/(workspaces|provision|operations)"/);
});

test('missing publication evidence fails closed before any count request', async t => {
  const { get, env, db } = await fixture();
  t.after(() => db.close());
  env.GREENPUT_OVERVIEW_ENABLED = 'true';
  const fetch = t.mock.fn();
  env.LEADS = { fetch };
  db.exec("UPDATE tenants SET draft_version='missing' WHERE slug='boxsized'");
  const res = await get(path);
  assert.equal(res.status, 503);
  assert.equal(await res.text(), '');
  assert.equal(fetch.mock.callCount(), 0);
});
