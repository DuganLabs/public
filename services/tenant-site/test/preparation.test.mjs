import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveTenant } from '../../leads/src/routing.js';
import { seedPreparations } from './_preparation.mjs';
import { setup, admin, path, preview, proposal, current, slug, domain, copy } from './_preparation-fixture.mjs';

test('preparation never registers the proposed site or activates lead, domain or account routing', async (t) => {
  const { env, db, open, get, rows, run } = await setup(t);
  const counts = () =>
    ['tenants', 'tenant_hostnames', 'tenant_site_configs', 'leads', 'consent_events'].map(
      (table) => db.prepare('SELECT COUNT(*) AS n FROM ' + table).get().n,
    );
  const before = counts();
  const changed = () => db.prepare('SELECT total_changes() AS n').get().n;
  const initial = changed();
  const start = await open();
  const saved = await start.post('stage', proposal);
  assert.equal(saved.status, 303);
  assert.equal(saved.headers.get('location'), '/provision/' + slug);
  assert.equal((await start.post('stage', proposal)).status, 409);
  const first = await open(current);
  assert.match(first.body, /Prepare revision 1/);
  const draft = await get(preview + slug);
  assert.equal(draft.status, 200);
  assert.match(draft.headers.get('cache-control'), /no-store/);
  assert.match(draft.headers.get('content-security-policy'), /sandbox/);
  const html = await draft.text();
  assert.match(html, /Follow the shop/);
  assert.doesNotMatch(html, /<form\b|<script\b|\/api\/lead/i);
  assert.equal((await run(preview + slug)).status, 403);
  const second = await first.post('stage', { ...copy, headline: 'Revised application' });
  assert.equal(second.status, 303);
  assert.equal((await first.post('prepare')).status, 409);
  assert.equal((await first.post('stage', copy)).status, 409);
  const latest = await open(current);
  assert.match(await (await get(preview + slug)).text(), /Revised application/);
  assert.equal((await latest.post('prepare')).status, 303);
  assert.equal((await latest.post('prepare')).status, 409);
  assert.equal((await latest.post('stage', copy)).status, 409);
  assert.match(await (await get(current)).text(), /Activation pending/);
  const plans = rows();
  assert.equal(plans.length, 2);
  assert.equal(plans[0].prepared_by, null);
  assert.equal(plans[1].prepared_by, env.GREENPUT_OWNER_ID);
  const manifest = JSON.parse(plans[1].manifest_json);
  assert.equal(manifest.siteId, slug);
  assert.equal(manifest.brand.mark, slug);
  const signup = manifest.pages[0].sections.find((s) => s.type === 'lead-capture-form');
  assert.equal(signup.props.mode, 'email-signup');
  assert.equal(signup.props.doubleOptIn, true);
  assert.equal(await resolveTenant(env, { source: slug, host: domain }), null);
  for (const host of [
    domain,
    'www.' + domain,
    'admin.' + domain,
    'account.' + domain,
    'private.' + domain,
    slug + '.greenput.com',
  ]) {
    assert.equal((await run(host + '/')).status, 404, host);
  }
  assert.deepEqual(counts(), before);
  assert.equal(changed() - initial, 3, 'two private drafts and one lock, no other writes');
});

test('forms cannot edit or lock a different site with the same revision number', async t => {
  const site = await setup(t);
  const { open, rows, env } = site;
  const create = await open();
  const second = path + '/other-shop';
  assert.equal((await create.post('stage', proposal)).status, 303);
  assert.equal((await create.post('stage', { ...proposal, slug: 'other-shop', domain: 'other.example.com' })).status, 303);
  const first = current;
  const draft = await open(first);
  const other = await open(second);
  const initial = rows();
  assert.equal((await draft.post('prepare', {}, {}, second)).status, 409);
  assert.equal((await draft.post('stage', copy, {}, second)).status, 409);
  assert.equal((await draft.post('prepare', { snapshot: 'incorrect' })).status, 409);
  env.GREENPUT_PROVISIONING_ENABLED = 'false';
  assert.equal((await draft.post('prepare')).status, 404);
  env.GREENPUT_PROVISIONING_ENABLED = 'true';
  assert.deepEqual(rows(), initial);
  assert.equal((await draft.post('prepare')).status, 303);
  assert.equal((await other.post('prepare')).status, 303);
  const locked = await (await site.get(first)).text();
  assert.match(locked, /Start correction/);
  assert.doesNotMatch(locked, /Save revision|Prepare revision 1/);
});

test('a replaced draft conflicts at submission and again at the database write', async t => {
  const { open, db, env, rows } = await setup(t);
  assert.equal((await (await open()).post('stage', proposal)).status, 303);
  const draft = await open(current);
  const replace = () => db.prepare('UPDATE tenant_site_preparations SET created_at=created_at+1 WHERE slug=?').run(slug);
  replace();
  const changed = rows();
  assert.equal((await draft.post('stage', copy)).status, 409);
  assert.equal((await draft.post('prepare')).status, 409);
  assert.deepEqual(rows(), changed);
  const reopened = await open(current);
  const prepare = env.DB.prepare.bind(env.DB);
  let replaced = false;
  t.mock.method(env.DB, 'prepare', sql => {
    if (sql.includes('INSERT INTO tenant_site_preparations')) {
      replace();
      replaced = true;
    }
    return prepare(sql);
  });
  assert.equal((await reopened.post('stage', copy)).status, 409);
  assert.equal(replaced, true);
  changed[0].created_at++;
  assert.deepEqual(rows(), changed);
});

test('a different valid proposal at the same revision cannot be locked during the write', async t => {
  const { open, env, db, rows, get } = await setup(t);
  assert.equal((await (await open()).post('stage', proposal)).status, 303);
  const original = rows()[0];
  db.exec('SAVEPOINT make_replacement');
  assert.equal((await (await open(current)).post('stage', { ...copy, headline: 'Replacement draft' })).status, 303);
  const replacement = rows()[1].manifest_json;
  // Model a concurrent replacement that retains the exact revision and timestamps.
  db.exec('ROLLBACK TO make_replacement; RELEASE make_replacement');
  const form = await open(current);
  const prepare = env.DB.prepare.bind(env.DB);
  t.mock.method(env.DB, 'prepare', sql => {
    if (sql.includes('UPDATE tenant_site_preparations SET prepared_by')) {
      db.prepare('UPDATE tenant_site_preparations SET manifest_json=? WHERE slug=?').run(replacement, slug);
    }
    return prepare(sql);
  });
  assert.equal((await form.post('prepare')).status, 409);
  assert.deepEqual({ ...rows()[0] }, { ...original, manifest_json: replacement });
  assert.match(await (await get(preview + slug)).text(), /Replacement draft/);
});

test('a failed confirmation leaves the private draft intact and no activation evidence', async t => {
  const { open, get, env, db, rows } = await setup(t);
  assert.equal((await (await open()).post('stage', proposal)).status, 303);
  const form = await open(current);
  const before = rows();
  const prepare = env.DB.prepare.bind(env.DB);
  t.mock.method(env.DB, 'prepare', sql => {
    if (sql.includes('UPDATE tenant_site_preparations SET prepared_by')) throw new Error('withheld');
    return prepare(sql);
  });
  const response = await form.post('prepare');
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('location'), null);
  assert.doesNotMatch(await response.text(), /withheld|Prepared for review|Activation pending/);
  assert.deepEqual(rows(), before);
  assert.match(await (await get(current)).text(), /Private draft/);
  assert.equal(await resolveTenant(env, { source: slug, host: domain }), null);
  assert.equal(db.prepare('SELECT count(*) AS n FROM tenant_hostnames WHERE hostname=?').get(domain).n, 0);
});

test('preparation rejects owner mismatches, unverified command fields and reserved hostnames', async (t) => {
  const { get, env, signed, open, rows } = await setup(t);
  env.GREENPUT_PROVISIONING_ENABLED = 'false';
  assert.equal((await get(path)).status, 404);
  env.GREENPUT_PROVISIONING_ENABLED = 'true';
  assert.equal((await get(path, await signed('other@example.com'))).status, 403);
  assert.equal((await get(path, '')).status, 403);
  assert.equal((await get(path, await signed('reader@example.com'))).status, 403);
  assert.equal((await get('admin.t4bs.com/provision')).status, 404);
  assert.equal((await get('app.greenput.com/provision')).status, 404);
  assert.equal((await get(path + '?slug=other')).status, 404);
  const { post } = await open();
  assert.equal((await post('stage', proposal, { origin: 'https://app.greenput.com' })).status, 403);
  assert.equal((await post('stage', { ...proposal, host: 'other.example.com' })).status, 400);
  assert.equal((await post('publish', proposal)).status, 400);
  assert.equal((await post('prepare')).status, 400);
  assert.equal((await post('correct')).status, 400);
  for (const extra of [
    { slug: 'api' },
    { slug: 'basenative' },
    { slug: 'example-' },
    { domain: 'admin.example.com' },
    { domain: 'test.t4bs.com' },
    { domain: 'greenput.com' },
    { domain: 'https://shop.example.com' },
    { primary: 'blue' },
    { headline: '<b>Sample</b>' },
    { summary: 'short' },
  ]) {
    assert.equal((await post('stage', { ...proposal, ...extra })).status, 422, JSON.stringify(extra));
  }
  assert.equal(rows().length, 0);
});

test('a newly occupied hostname blocks confirmation and a corrupt draft cannot enter a preview', async (t) => {
  const { get, db, open, rows } = await setup(t);
  const create = await open();
  assert.equal((await create.post('stage', proposal)).status, 303);
  assert.equal((await create.post('stage', { ...proposal, slug: 'different' })).status, 409);
  const pending = await open(current);
  db.prepare(
    `INSERT INTO tenant_hostnames (hostname,tenant_id,role) SELECT ?,id,'subdomain' FROM tenants WHERE slug='t4bs'`,
  ).run('account.' + domain);
  assert.equal((await pending.post('prepare')).status, 409);
  assert.equal(rows()[0].prepared_at, null);
  const broken = JSON.parse(rows()[0].manifest_json);
  broken.pages[0].sections.at(-1).props.mode = 'private-lead';
  db.prepare('UPDATE tenant_site_preparations SET manifest_json=?').run(JSON.stringify(broken));
  assert.equal((await get(preview + slug)).status, 503);
  assert.equal((await get(current)).status, 503);
});

test('proposals require the original operator and the exact published host for private preview', async t => {
  const { get, open, run, signed, env, db, rows } = await setup(t);
  const active = env.GREENPUT_OWNER_ID;
  delete env.GREENPUT_OWNER_ID;
  assert.equal((await get(path)).status, 403);
  env.GREENPUT_OWNER_ID = active;
  assert.equal((await (await open()).post('stage', proposal)).status, 303);
  assert.equal((await (await open(current)).post('stage', copy)).status, 303);
  const review = await open(current);
  const before = rows();
  const editor = await get(current);
  assert.match(editor.headers.get('cache-control'), /private, no-store/);
  assert.match(editor.headers.get('x-robots-tag'), /noindex/);
  assert.equal((await get(preview + slug, await signed('other@example.com'))).status, 403);
  assert.equal((await run(preview + slug, { method: 'POST', headers: { cookie: (await signed('owner@example.com')) } })).status, 405);
  env.GREENPUT_OWNER_ID = 'replacement-operator';
  assert.doesNotMatch((await open()).body, /shop.example.com/);
  assert.equal((await get(current)).status, 404);
  assert.equal((await get(preview + slug)).status, 404);
  assert.equal((await review.post('prepare')).status, 404);
  assert.deepEqual(rows(), before);
  db.prepare('UPDATE tenant_site_preparations SET created_by=? WHERE slug=? AND revision=2')
    .run(env.GREENPUT_OWNER_ID, slug);
  assert.equal((await get(current)).status, 200);
  env.GREENPUT_OWNER_ID = active;
  assert.equal((await get(current)).status, 404);
  assert.equal((await get(preview + slug)).status, 404);
  env.GREENPUT_OWNER_ID = 'replacement-operator';
  db.prepare('UPDATE tenant_hostnames SET hostname=? WHERE hostname=?').run('offline.example.org', 'private.greenput.com');
  assert.equal((await get(preview + slug)).status, 404);
});

test('storage and the explicit rollout flag are required before a preparation can be created', async t => {
  const { get, env, rows } = await setup(t);
  delete env.GREENPUT_PROVISIONING_ENABLED;
  assert.equal((await get(path)).status, 404);
  env.GREENPUT_PROVISIONING_ENABLED = 'true';
  delete env.DB;
  const fetch = t.mock.fn();
  env.LEADS = { fetch };
  assert.equal((await get(path)).status, 503);
  assert.equal(fetch.mock.callCount(), 0);
  assert.deepEqual(rows(), []);
});

test('only the gated admin origin serves the shared preparation fonts', async t => {
  const { run, env } = await setup(t);
  const font = '/_bn/fonts/alata-latin.woff2';
  const response = await run(admin + font);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'font/woff2');
  assert.equal(response.headers.get('set-cookie'), null);
  assert.equal((await run('admin.t4bs.com' + font)).status, 404);
  assert.equal((await run(admin + font + '?site=other')).status, 404);
  delete env.GREENPUT_PROVISIONING_ENABLED;
  assert.equal((await run(admin + font)).status, 404);
});

test('only an explicit correction copies the latest lock and a fresh private preview can confirm it', async (t) => {
  const { get, open, env, db, rows } = await setup(t);
  const review = async (revision) => {
    const response = await get(preview + slug);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control'), /no-store/);
    assert.match(response.headers.get('content-security-policy'), /sandbox/);
    const html = await response.text();
    assert.match(html, new RegExp('Review revision ' + revision));
    assert.doesNotMatch(html, /<form\b|<script\b|\/api\/lead/i);
    return html.match(/Preview reference ([A-F0-9]{12})/)[1];
  };
  const start = await open();
  assert.equal((await start.post('stage', proposal)).status, 303);
  const draft = await open(current);
  assert.equal((await draft.post('correct')).status, 409);
  assert.equal((await draft.post('prepare')).status, 303);
  const original = rows()[0];
  const locked = await open(current);
  assert.match(locked.body, /Start correction/);
  assert.doesNotMatch(locked.body, /Save revision|Prepare revision 1/);
  assert.equal((await locked.post('stage', copy)).status, 409);
  assert.equal((await locked.post('correct', { domain: 'different.example.com' })).status, 400);
  assert.equal((await locked.post('correct', { headline: 'Unexpected replacement' })).status, 400);
  assert.equal((await locked.post('correct', {}, { origin: 'https://private.greenput.com' })).status, 403);
  assert.equal((await locked.post('correct', { csrf: 'invalid' })).status, 403);
  assert.deepEqual(rows(), [original]);
  const attempts = await Promise.all([locked.post('correct'), locked.post('correct')]);
  assert.deepEqual(attempts.map((r) => r.status).sort(), [303, 409]);
  assert.equal(attempts.find((r) => r.status === 303).headers.get('location'), '/provision/' + slug);
  assert.equal((await locked.post('correct')).status, 409);
  const [preserved, copied] = rows();
  assert.deepEqual(preserved, original);
  assert.equal(copied.revision, 2);
  assert.equal(copied.manifest_json, original.manifest_json);
  assert.equal(copied.domain, original.domain);
  assert.equal(copied.created_by, env.GREENPUT_OWNER_ID);
  assert.equal(copied.prepared_at, null);
  assert.equal(copied.prepared_by, null);
  const correction = await open(current);
  assert.doesNotMatch(correction.body, /Start correction/);
  assert.equal((await correction.post('prepare')).status, 409);
  assert.equal((await correction.post('confirm-correction')).status, 400);
  const prior = await review(2);
  assert.ok(!correction.body.includes(prior));
  assert.equal((await correction.post('stage', { ...copy, headline: 'Confirmed new copy' })).status, 303);
  assert.equal((await correction.post('confirm-correction', { previewRef: prior })).status, 409);
  const edited = await open(current);
  assert.equal((await edited.post('prepare')).status, 409);
  assert.equal((await edited.post('confirm-correction', { previewRef: prior })).status, 409);
  assert.equal(rows()[2].prepared_at, null);
  const previewRef = await review(3);
  assert.notEqual(previewRef, prior);
  assert.ok(!edited.body.includes(previewRef));
  assert.equal((await edited.post('confirm-correction', { previewRef })).status, 303);
  assert.equal((await edited.post('confirm-correction', { previewRef })).status, 409);
  assert.equal((await edited.post('stage', copy)).status, 409);
  assert.doesNotMatch(await (await get(preview + slug)).text(), /Preview reference/);
  const lockedAgain = await open(current);
  const confirmed = rows()[2];
  assert.equal(confirmed.prepared_by, env.GREENPUT_OWNER_ID);
  assert.match(confirmed.manifest_json, /Confirmed new copy/);
  assert.equal((await locked.post('correct')).status, 409);
  assert.equal((await lockedAgain.post('correct')).status, 303);
  assert.deepEqual(rows().slice(0, 3), [original, copied, confirmed]);
  assert.equal(rows()[3].manifest_json, confirmed.manifest_json);
  const last = await open(current);
  assert.equal((await last.post('confirm-correction', { previewRef })).status, 409);
  assert.equal(rows()[3].prepared_at, null);
  assert.equal(await resolveTenant(env, { source: slug, host: domain }), null);
  assert.equal(db.prepare('SELECT count(*) AS n FROM tenants WHERE slug=?').get(slug).n, 0);
});

test('an occupied host blocks correction without changing any prepared record', async (t) => {
  const { db, open, rows } = await setup(t);
  assert.equal((await (await open()).post('stage', proposal)).status, 303);
  assert.equal((await (await open(current)).post('prepare')).status, 303);
  const prepared = rows();
  const form = await open(current);
  db.prepare(
    `INSERT INTO tenant_hostnames (hostname,tenant_id,role) SELECT ?,id,'subdomain' FROM tenants WHERE slug='t4bs'`,
  ).run('account.' + domain);
  assert.equal((await form.post('correct')).status, 409);
  assert.deepEqual(rows(), prepared);
});

const latest = path + '?sites=latest';
async function browse(site, destination = latest, status = 200) {
  const response = await site.get(destination);
  assert.equal(response.status, status);
  assert.match(response.headers.get('cache-control'), /private, no-store/);
  assert.match(response.headers.get('x-robots-tag'), /noindex/);
  const body = await response.text();
  assert.doesNotMatch(body, /<form|<script|name="csrf"|Preview reference|\/api\/lead/);
  const links = [...body.matchAll(/href="(\/provision[^"]*)"/g)].map(([, href]) => href);
  const page = direction => {
    const link = links.find(href => href.startsWith('/provision?sites=' + direction));
    if (!link) return null;
    assert.match(link, /^\/provision\?sites=(older|newer)-[1-9]\d*$/);
    return admin + link.split('#')[0];
  };
  const keys = links.filter(href => href.startsWith('/provision/')).map(href => href.slice('/provision/'.length));
  return { body, keys, older: page('older'), newer: page('newer') };
}

test('every latest preparation is reachable in both directions and an older draft stays isolated', async t => {
  const site = await setup(t);
  const { open, db, env, get, run } = site;
  const counts = () => ['tenants', 'tenant_hostnames', 'tenant_site_configs', 'leads', 'consent_events']
    .map(table => db.prepare('SELECT count(*) AS n FROM ' + table).get().n);
  const before = counts();
  assert.match((await browse(site)).body, /No sites prepared yet/);
  const keys = await seedPreparations(site, 53);
  const home = await open();
  assert.match(home.body, /Browse sites/);
  assert.doesNotMatch(home.body, /draft-53/);
  let page = await browse(site);
  for (let index = 0; index <= 6; index++) {
    assert.deepEqual(page.keys, keys.slice(index * 8, index * 8 + 8));
    assert.equal(!!page.newer, index > 0);
    assert.equal(!!page.older, index < 6);
    if (page.older) page = await browse(site, page.older);
  }
  const last = page;
  for (let index = 5; index >= 0; index--) {
    page = await browse(site, page.newer);
    assert.deepEqual(page.keys, keys.slice(index * 8, index * 8 + 8));
  }
  const key = last.keys.at(-1);
  const detail = path + '/' + key;
  const unaffected = () => db.prepare('SELECT * FROM tenant_site_preparations WHERE slug<>? ORDER BY slug').all(key);
  const others = unaffected();
  assert.match(await (await get(preview + key)).text(), /Local sample 53/);
  const draft = await open(detail);
  assert.equal((await draft.post('stage', { ...copy, headline: 'Revised older site' })).status, 303);
  assert.equal((await draft.post('prepare')).status, 409);
  assert.equal((await (await open(detail)).post('prepare')).status, 303);
  assert.equal((await (await open(detail)).post('correct')).status, 303);
  const confirmation = await open(detail);
  const previewBody = await (await get(preview + key)).text();
  assert.match(previewBody, /Revised older site/);
  assert.doesNotMatch(previewBody, /<form|<script|\/api\/lead/);
  const previewRef = previewBody.match(/Preview reference ([A-F0-9]{12})/)[1];
  assert.equal((await confirmation.post('confirm-correction', { previewRef })).status, 303);
  const refreshed = await browse(site);
  assert.equal(refreshed.keys[0], key);
  assert.match(refreshed.body, /Revision 3 · Prepared/);
  const listed = [...refreshed.keys];
  page = refreshed;
  while (page.older && listed.length < keys.length) {
    page = await browse(site, page.older);
    listed.push(...page.keys);
  }
  assert.equal(page.older, null);
  assert.deepEqual(listed, [key, ...keys.slice(0, -1)]);
  assert.deepEqual(unaffected(), others);
  assert.equal(await resolveTenant(env, { source: key, host: key + '.example.org' }), null);
  assert.equal((await run(key + '.example.org/')).status, 404);
  assert.equal((await run(key + '.greenput.com/')).status, 404);
  assert.deepEqual(counts(), before);
});

test('paging is read-only and handles changes to earlier rows and to the page boundary', async t => {
  const site = await setup(t);
  const { open, run, get, owner, signed, env } = site;
  const keys = await seedPreparations(site, 10);
  const first = await browse(site);
  const head = await run(first.older, { method: 'HEAD', headers: { cookie: owner } });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.match(head.headers.get('cache-control'), /no-store/);
  assert.equal((await get(first.older, await signed('other@example.com'))).status, 403);
  const login = await run(first.older);
  assert.equal(login.status, 403);
  assert.equal(login.headers.get('location'), null);
  for (const query of ['', 'older-0', 'older-01', 'older-9007199254740992', 'newer-1x', 'oldest',
    'latest&sites=latest', 'latest&slug=other', '%6Catest']) {
    assert.equal((await get(path + '?sites=' + query)).status, 404, query);
  }
  for (const route of [path + '/' + keys[0], preview + keys[0], 'app.greenput.com/provision',
    'admin.boxsized.com/provision', 'private.greenput.com/preview/provision']) {
    assert.notEqual((await get(route + '?sites=latest')).status, 200, route);
  }
  const form = await open();
  assert.equal((await form.post('stage', proposal, {}, first.older)).status, 404);
  assert.equal((await form.post('stage', proposal)).status, 303);
  assert.deepEqual((await browse(site, first.older)).keys, keys.slice(8));
  const boundary = await open(path + '/' + keys[7]);
  assert.equal((await boundary.post('stage', copy)).status, 303);
  for (const target of [first.older, path + '?sites=older-9999']) {
    const stale = await browse(site, target, 409);
    assert.match(stale.body, /View latest sites/);
    assert.deepEqual(stale.keys, []);
  }
  env.GREENPUT_PROVISIONING_ENABLED = 'false';
  assert.equal((await get(latest)).status, 404);
});

test('operator reassignment leaves previous sites private and cannot reveal a superseded copy', async t => {
  const site = await setup(t);
  const { db, get, open, env, rows } = site;
  const keys = await seedPreparations(site, 9);
  const { older } = await browse(site);
  const create = await open();
  assert.equal((await create.post('stage', proposal)).status, 303);
  assert.equal((await (await open(current)).post('stage', copy)).status, 303);
  const edit = await open(current);
  const original = env.GREENPUT_OWNER_ID;
  env.GREENPUT_OWNER_ID = 'replacement-operator';
  const prior = rows();
  assert.deepEqual((await browse(site)).keys, []);
  assert.deepEqual((await browse(site, older, 409)).keys, []);
  assert.doesNotMatch((await open()).body, /shop.example.com|draft-0/);
  assert.equal((await get(current)).status, 404);
  assert.equal((await get(preview + slug)).status, 404);
  assert.equal((await edit.post('stage', copy)).status, 404);
  assert.equal((await (await open()).post('stage', proposal)).status, 409);
  assert.deepEqual(rows(), prior);
  // A historical mixed-operator site must not fall back to its first draft.
  db.prepare('UPDATE tenant_site_preparations SET created_by=? WHERE slug=? AND revision=2')
    .run(env.GREENPUT_OWNER_ID, slug);
  assert.deepEqual((await browse(site)).keys, [slug]);
  env.GREENPUT_OWNER_ID = original;
  assert.equal((await get(current)).status, 404);
  assert.equal((await get(preview + slug)).status, 404);
  assert.deepEqual((await browse(site)).keys, keys.slice(0, 8));
  assert.deepEqual((await browse(site, older)).keys, keys.slice(8));
  const locked = path + '/' + keys[0];
  const review = await open(locked);
  assert.equal((await review.post('prepare')).status, 303);
  const correct = await open(locked);
  db.prepare("UPDATE tenant_site_preparations SET prepared_by='replacement-operator' WHERE slug=?")
    .run(keys[0]);
  assert.equal((await get(locked)).status, 404);
  assert.equal((await get(preview + keys[0])).status, 404);
  assert.equal((await correct.post('correct')).status, 404);
  assert.deepEqual((await browse(site)).keys, keys.slice(1));
});
