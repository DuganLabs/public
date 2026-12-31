import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../../libs/basenative/src/auth/webauthn.js';
import { d1 } from '../../leads/test/_d1.mjs';
import { handleInternalProbe, handlePrivateHost } from '../src/private-hosts.js';
import { privateMounts } from '../src/private-mounts.js';
import { onRequest } from '../../../apps/t4bs/private/functions/_middleware.js';
import { followGameLink } from '../../../apps/t4bs/private/src/bn/route-table.js';
import { gameRouting } from '../../../apps/t4bs/private/src/bn/private-routing.js';
import { decidePlayBoot } from '../../../apps/t4bs/private/src/bn/client/play-boot.js';

const hub = {
  OWNER_EMAILS: 'owner@example.com', TEST_OWNER_EMAILS: 'reader@example.com',
  OWNER_AUTH_SECRET: 'test-private-mounts-fixture-32bytes-min',
};
const cookieFor = async (email = hub.OWNER_EMAILS) =>
  OWNER_SESSION_COOKIE + '=' + encodeURIComponent(await signOwnerSession(email, hub.OWNER_AUTH_SECRET));
const origin = 'https://private.t4bs.com';

function gameFixture(t) {
  const root = new URL('../../../apps/t4bs/private/', import.meta.url);
  const { db, DB } = d1(db => {
    db.exec(readFileSync(new URL('schema.sql', root), 'utf8'));
    for (const file of readdirSync(new URL('migrations/', root)).filter(f => f.endsWith('.sql')).sort()) {
      db.exec(readFileSync(new URL('migrations/' + file, root), 'utf8'));
    }
    db.exec("INSERT INTO users(id,handle,role) VALUES ('fixture','maple','admin')");
    db.exec("INSERT INTO puzzles(id,category,phrase,anchors) VALUES (41,'Testing','OPEN THE BOX','[]')");
  });
  t.after(() => db.close());
  const env = {
    DB, ADMIN_HANDLES: 'maple',
    OWNER: { fetch: (url, init) => handleInternalProbe(new Request(url, init), hub) },
    ASSETS: { fetch: () => Response.json({
      'src/bn/client/hydrate.js': { file: 'assets/hydrate.js', css: ['assets/game.css'] },
      'src/views/admin.js': { file: 'assets/admin.js' },
    }) },
  };
  const visit = (path, cookie = '', method = 'GET') => onRequest({
    env, request: new Request(origin + path, { method, headers: { cookie } }),
    next: () => new Response('existing Pages route'),
  });
  return { db, env, visit };
}

test('the private game mount checks the shared owner session and leaves root, assets, APIs and invitation host alone', async t => {
  const { db, env, visit } = gameFixture(t);
  for (const cookie of ['', 'dl_owner_session=invalid', await cookieFor('unknown@example.com')]) {
    const result = await visit('/play/preview?play=41', cookie);
    assert.equal(result.status, 302);
    assert.equal(result.headers.get('location'), '/owner/login?next=%2Fplay%2Fpreview%3Fplay%3D41');
    assert.match(result.headers.get('cache-control'), /no-store/);
  }
  const cookie = await cookieFor();
  for (const path of ['/play/owner/login', '/play/api/admin', '/play//admin', '/play/admin/child', '/play/submit?legacy=1']) {
    assert.equal((await visit(path, cookie)).status, 404, path);
  }
  assert.equal((await visit('/play/admin', cookie, 'POST')).status, 405);
  for (const path of ['/assets/game.css', '/api/auth/me', '/favicon.svg']) {
    assert.equal(await (await visit(path)).text(), 'existing Pages route');
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n, 0);
  assert.match(await (await visit('/play?play=41')).text(), /data-route="play"/);
  assert.match(await (await visit('/')).text(), /data-route="home"/);
  for (const host of ['https://play.t4bs.com', 'https://t4bs.pages.dev', 'https://private.t4bs.com:8443']) {
    assert.equal(gameRouting(new URL(host + '/play/admin')).mounted, false);
  }
  env.OWNER = undefined;
  assert.equal((await visit('/play/', cookie)).status, 302);
});

test('T4BS hub, Pages SSR and client routing agree on nested documents, canonical links, preview and reload', async t => {
  const { visit } = gameFixture(t);
  const cookie = await cookieFor();
  const entry = await handlePrivateHost('t4bs', new Request(origin + '/owner', { headers: { cookie } }), hub);
  const html = await entry.text();
  assert.match(html, /href="\/play\/"/);
  assert.match(html, /href="\/owner\/pm"/);
  const game = gameRouting(new URL(origin + '/play/'));
  for (const { path, name } of game.documents) {
    const result = await visit(path, cookie);
    assert.equal(result.status, 200, path);
    const page = await result.text();
    assert.ok(page.includes('data-route="' + name + '"'), path);
    assert.ok(page.includes('rel="canonical" href="' + origin + path + '"'), path);
    assert.match(page, /href="\/play\/"/);
    assert.match(page, /href="\/play\/admin"/);
    assert.match(page, /href="\/play\/moderate"/);
    assert.match(page, /src="\/assets\/hydrate.js"/);
    assert.match(page, /href="\/assets\/game.css"/);
    assert.doesNotMatch(page, /<a href="\/(?:moderate|admin|submit)?"/);
    if (name === 'home') assert.match(page, /href="\/play\/submit"/);
    if (name === 'moderate') assert.match(page, /href="\/play\/preview\?play=41"/);
    if (name === 'admin') assert.match(page, /href="\/assets\/admin.js"/);
    assert.equal(game.href(game.localPath(path)), path);
    const head = await visit(path, cookie, 'HEAD');
    assert.equal(head.status, result.status);
    assert.equal(head.body, null);
  }
  const preview = new URL(origin + '/play/preview?play=41');
  assert.deepEqual(decidePlayBoot({ pathname: game.localPath(preview.pathname), search: preview.search }, null),
    { kind: 'start', puzzleId: 41 });
  const reader = await cookieFor(hub.TEST_OWNER_EMAILS);
  const denied = await (await visit('/play/moderate', reader)).text();
  assert.match(denied, /You need moderator access/);
  assert.doesNotMatch(denied, /OPEN THE BOX|href="\/play\/admin"/);
});

test('following a game link handles a click once and preserves modified clicks', () => {
  const events = [];
  const follow = followGameLink(() => events.push('navigate'));
  const click = {
    button: 0, preventDefault: () => events.push('prevent'),
    stopPropagation: () => events.push('stop'),
  };
  for (const change of [{ ctrlKey: true }, { metaKey: true }, { button: 1 }, { defaultPrevented: true }]) {
    follow({ ...click, ...change });
  }
  assert.deepEqual(events, []);
  follow(click);
  assert.deepEqual(events, ['prevent', 'stop', 'navigate']);
});

test('BaseNative docs keep their native child paths, query and credential-stripping owner gate', async t => {
  const base = 'https://private.basenative.com';
  const path = '/docs/api/router.md?section=links';
  const upstream = t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(String(url), 'https://basenative-docs.pages.dev' + path);
    for (const key of ['cookie', 'authorization', 'cf-access-jwt-assertion']) assert.equal(init.headers.has(key), false);
    return new Response('fixture docs', { headers: { 'set-cookie': 'ignore' } });
  });
  const get = (path, headers) => handlePrivateHost('basenative', new Request(base + path, { headers }), hub);
  assert.equal(privateMounts.basenative.contains(new URL(base + path)), true);
  const redirect = await get(path);
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('location'), '/login?next=' + encodeURIComponent(path));
  assert.equal((await get('/playground/')).headers.get('location'), '/login');
  const cookie = await cookieFor();
  const home = await (await get('/', { cookie })).text();
  assert.match(home, /href="\/docs\/"/);
  assert.match(home, /href="\/site"/);
  assert.equal(upstream.mock.callCount(), 0);
  const docs = await get(path, { cookie, authorization: 'fixture', 'cf-access-jwt-assertion': 'fixture' });
  assert.equal(docs.headers.has('set-cookie'), false);
  assert.equal(await docs.text(), 'fixture docs');
  assert.equal(upstream.mock.callCount(), 1);
});
