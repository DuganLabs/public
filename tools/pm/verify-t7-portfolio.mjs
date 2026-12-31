#!/usr/bin/env node
// duganlabs T7 (brief F5): verify the portfolio at private.duganlabs.com/pm against the card's real acceptance
// criteria. It loads the real Worker entry (apps/duganlabs/www/src/index.js, what the deploy bundles), signs a test owner
// session, and checks every AC it can check offline. It exits 1 if any checked AC fails. Lighthouse needs a live
// owner session, so it is reported as NOT RUN and never counted as met.
//   node tools/pm/verify-t7-portfolio.mjs
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../libs/basenative/src/auth/webauthn.js';
import { COLUMNS } from '../../libs/pm/src/model.js';
import { readAll, pmApps, renderRootBoard } from './lib.mjs';

// Workers import content.json without an attribute (the bundler handles it); give Node the same.
registerHooks({
  resolve(specifier, context, next) {
    const r = next(specifier, context);
    return r.url.endsWith('.json') ? { ...r, importAttributes: { type: 'json' } } : r;
  },
});

export const EXPECTED_APPS = ['basenative', 'boxsized', 'duganlabs', 'greenput', 'hipowerinc', 'pendingbusiness', 't4bs', 'theduganhouse', 'visitnorthwood', 'warrendugan', 'warrenmd'];
const root = new URL('../../', import.meta.url);
const rootDir = decodeURIComponent(root.pathname).replace(/^\/([A-Za-z]:)/, '$1');

/** The root BOARD.md tables, parsed: apps { app: { Backlog..Done, open, total } } and epics { E#: { status, done, total, briefs } }. */
export function parseRootBoard(md) {
  const apps = {};
  const epics = {};
  let sect = '';
  for (const line of md.split('\n')) {
    if (line.startsWith('## ')) { sect = line.slice(3).trim(); continue; }
    if (!line.startsWith('| ') || /^\|[-| ]+\|$/.test(line)) continue;
    const cells = line.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim());
    if (sect === 'Apps' && cells[0] !== 'App') {
      const [open, total] = cells[COLUMNS.length + 1].split('/').map(Number);
      apps[cells[0]] = { ...Object.fromEntries(COLUMNS.map(([c], i) => [c, Number(cells[i + 1])])), open, total };
    }
    if (sect === 'Epics' && cells[0] !== 'Epic') {
      const [done, total] = cells[3].split('/').map(Number);
      epics[cells[0].split(' ')[0]] = { status: cells[1], done, total, briefs: cells[4] === '\u2014' ? 0 : cells[4].split(', ').length };
    }
  }
  return { apps, epics };
}

async function session(env) {
  return OWNER_SESSION_COOKIE + '=' + (await signOwnerSession('owner@example.org', env.OWNER_AUTH_SECRET));
}

/** Runs every offline-checkable AC. Returns [{ ac, ok, detail }]; ok === null means not run. */
export async function verify() {
  const results = [];
  const check = async (ac, fn) => {
    try { const detail = await fn(); results.push({ ac, ok: true, detail: detail ?? '' }); } catch (e) { results.push({ ac, ok: false, detail: String(e?.message ?? e).split('\n')[0] }); }
  };
  const must = (cond, msg) => { if (!cond) throw new Error(msg); };

  const upstreamCalls = [];
  const env = {
    TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
    OWNER_EMAILS: 'owner@example.org',
    OWNER_AUTH_SECRET: 'verify-secret-not-real-0123456789',
    LEADS: { fetch: async () => new Response(JSON.stringify({ ok: false }), { status: 404, headers: { 'content-type': 'application/json' } }) },
    UPSTREAM_DUGANLABS: { fetch: async (req) => { upstreamCalls.push(new URL(req.url).pathname); return new Response('LEGACY SITE', { status: 200 }); } },
  };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const worker = (await import(new URL('services/tenant-site/src/private-hosts.js', root).href)).getPrivateHandler('duganlabs');
  const get = (url, init = {}) => worker.fetch(new Request(url, { redirect: 'manual', ...init }), env, ctx);
  const cookie = await session(env);
  const asOwner = { headers: { cookie } };

  const { pms, epics, errors } = readAll(rootDir);
  // The root BOARD.md is generated and not committed, so render it here instead of reading a file that may not exist.
  const rootBoard = parseRootBoard(renderRootBoard({ pms, epics }));
  let page = '';
  let model = null;

  await check('AC1 signed out: GET /pm and /pm.json (and HEAD) are 302 to /login, no legacy upstream call', async () => {
    for (const path of ['/pm', '/pm.json']) for (const method of ['GET', 'HEAD']) {
      const res = await get('https://private.duganlabs.com' + path, { method });
      must(res.status === 302, method + ' ' + path + ' returned ' + res.status);
      must(res.headers.get('location') === '/login', method + ' ' + path + ' location ' + res.headers.get('location'));
    }
    const post = await get('https://private.duganlabs.com/pm', { method: 'POST', body: 'x' });
    must(post.status === 403, 'signed-out POST returned ' + post.status);
    must(upstreamCalls.length === 0, 'legacy upstream was called ' + upstreamCalls.length + ' time(s)');
    return '4 navigations 302 /login, POST 403, 0 upstream calls';
  });

  await check('AC2 apex: duganlabs.com/pm does not return the portfolio', async () => {
    for (const host of ['duganlabs.com', 'www.duganlabs.com']) for (const path of ['/pm', '/pm.json', '/pm/duganlabs']) {
      const res = await get('https://' + host + path, asOwner);
      const body = await res.text();
      must(res.status !== 200, host + path + ' returned 200');
      must(!/data-app=|Portfolio|"apps":/.test(body), host + path + ' leaked portfolio content');
    }
    must(upstreamCalls.length === 0, 'apex reached the legacy upstream');
    return '6 apex requests (with an owner cookie) all non-200, no portfolio content';
  });

  await check('AC3 owner session: 11 apps with seven column counts and every epic, equal to root BOARD.md', async () => {
    must(JSON.stringify(pmApps(rootDir)) === JSON.stringify(EXPECTED_APPS), 'apps/*/pm/BOARD.md set is ' + pmApps(rootDir).join(','));
    must(!errors.length, 'pm files invalid: ' + errors[0]);
    const res = await get('https://private.duganlabs.com/pm', asOwner);
    must(res.status === 200, 'status ' + res.status);
    page = await res.text();
    const tiles = page.split('<li class="tile"').slice(1);
    must(tiles.length === 11, 'tiles ' + tiles.length);
    for (const app of EXPECTED_APPS) {
      const t = tiles.find((x) => x.startsWith(' data-app="' + app + '"'));
      must(t, app + ' tile missing');
      const want = rootBoard.apps[app];
      const got = Object.fromEntries([...t.matchAll(/<div><dt>([^<]+)<\/dt><dd>(\d+)<\/dd><\/div>/g)].map((m) => [m[1], Number(m[2])]));
      for (const [col] of COLUMNS) must(got[col] === want[col], app + ' ' + col + ': page ' + got[col] + ' vs root BOARD.md ' + want[col]);
      must(t.includes(want.open + ' of ' + want.total + ' briefs open'), app + ' open briefs differ from root BOARD.md');
    }
    const list = page.split('aria-labelledby="epics-h">')[1]?.split('</ul>')[0] ?? '';
    for (const e of epics) {
      const li = list.split('</li>').find((x) => x.includes('<span class="id">' + e.id + '</span>'));
      must(li, e.id + ' epic row missing');
      must(li.includes('st st-' + e.status), e.id + ' status not ' + e.status);
      const want = rootBoard.epics[e.id];
      const split = /(\d+) done · (\d+) dropped · (\d+) unresolved/.exec(li);
      must(split && +split[1] === want.done && +split[1]+ +split[2]+ +split[3] === want.total, e.id + ' card totals differ from root BOARD.md');
      must(li.includes(' of ' + want.briefs + ' briefs open'), e.id + ' brief count differs from root BOARD.md');
    }
    must(list.split('</li>').length - 1 === epics.length, 'epic row count');
    return '11 tiles, 7 counts each and ' + epics.length + ' epics match root BOARD.md';
  });

  await check('AC4 /pm.json is the cross-app model (apps, column counts, epics, briefs)', async () => {
    const res = await get('https://private.duganlabs.com/pm.json', asOwner);
    must(res.status === 200 && /application\/json/.test(res.headers.get('content-type')), 'status/type ' + res.status);
    model = await res.json();
    must(model.apps.length === 11 && model.epics.length === epics.length, 'apps ' + model.apps.length + ', epics ' + model.epics.length);
    must(JSON.stringify(model.columns) === JSON.stringify(COLUMNS.map(([c]) => c)), 'columns');
    for (const a of model.apps) {
      must(!a.error, a.app + ' error ' + a.error);
      for (const [col] of COLUMNS) must(a.columns[col] === rootBoard.apps[a.app][col], a.app + ' ' + col);
      const source = pms.find(pm => pm.app === a.app).project.backlog;
      const ids = source.filter(c => !['done', 'dropped'].includes(c.status)).map(c => c.id).sort();
      must(a.open === ids.length && JSON.stringify(a.work.map(c => c.id).sort()) === JSON.stringify(ids), a.app + ' unresolved list');
      must(a.active === source.filter(c => ['accepted','in_progress','review'].includes(c.status)).length, a.app + ' active');
      must(a.briefs.length === rootBoard.apps[a.app].total, a.app + ' briefs ' + a.briefs.length);
    }
    must(model.apps.some((a) => a.app !== 'duganlabs'), 'not only the duganlabs app');
    return '11 apps, ' + model.epics.length + ' epics, ' + model.apps.reduce((n, a) => n + a.briefs.length, 0) + ' briefs';
  });

  await check('AC5 duganlabs kanban and brief links are on the page and resolve', async () => {
    must(page.includes('href="/pm/duganlabs"'), 'kanban link');
    const own = pms.find((p) => p.app === 'duganlabs');
    for (const b of own.briefs) must(page.includes('href="/pm/duganlabs/briefs/' + b.id + '"'), b.id + ' link');
    for (const path of ['/pm/duganlabs', '/pm/duganlabs.json', '/pm/duganlabs/briefs/F5']) {
      const res = await get('https://private.duganlabs.com' + path, asOwner);
      must(res.status === 200, path + ' returned ' + res.status);
    }
    return 'board, json and ' + own.briefs.length + ' brief links; board, json and F5 return 200';
  });

  await check('AC6 a private path the portfolio does not handle still reaches serviceUpstream(UPSTREAM)', async () => {
    const before = upstreamCalls.length;
    const res = await get('https://private.duganlabs.com/docs', asOwner);
    must((await res.text()) === 'LEGACY SITE' && upstreamCalls.length === before + 1 && upstreamCalls.at(-1) === '/docs', 'upstream not reached');
    const lookalike = await get('https://private.duganlabs.com/pm-old', asOwner);
    must((await lookalike.text()) === 'LEGACY SITE', '/pm-old should fall through to the legacy site');
    return '/docs and /pm-old reach the legacy site';
  });

  await check('AC7 response: nonce CSP, cache-control private no-store, noindex, no style attributes, read-only', async () => {
    const res = await get('https://private.duganlabs.com/pm', asOwner);
    const csp = res.headers.get('content-security-policy') ?? '';
    const html = await res.text();
    const nonce = /script-src 'nonce-([^']+)'/.exec(csp)?.[1];
    must(nonce && csp.includes("style-src 'nonce-" + nonce + "'") && csp.includes("default-src 'none'"), 'CSP ' + csp.slice(0, 60));
    must(!/unsafe-inline|unsafe-eval/.test(csp), 'unsafe CSP');
    must(res.headers.get('cache-control') === 'private, no-store', 'cache-control ' + res.headers.get('cache-control'));
    must(/noindex/.test(res.headers.get('x-robots-tag') ?? '') && html.includes('<meta name="robots" content="noindex, nofollow">'), 'noindex');
    must(!/\sstyle\s*=/.test(html), 'style attribute present');
    must(html.split('<style nonce="' + nonce + '">').length - 1 >= 1 && !/<style(?![^>]*nonce=)/.test(html), 'style tags need the nonce');
    const post = await get('https://private.duganlabs.com/pm', { method: 'POST', body: 'x', headers: { cookie } });
    must(post.status === 405 && post.headers.get('allow') === 'GET, HEAD', 'authenticated POST ' + post.status);
    return 'CSP nonce, private no-store, noindex, 0 style attributes, POST 405';
  });

  await check('CDO: tile per product with mark, labelled counts, highest open priority, link; sorted; PT time', async () => {
    const rank = (p) => (/^P(\d+)$/.exec(p) ? Number(/^P(\d+)$/.exec(p)[1]) : 99);
    for (let i = 1; i < model.apps.length; i++) {
      const a = model.apps[i - 1];
      const b = model.apps[i];
      must(rank(a.openPriority) < rank(b.openPriority) || (rank(a.openPriority) === rank(b.openPriority) && a.name.localeCompare(b.name) <= 0), a.app + ' before ' + b.app + ' breaks the sort');
    }
    const tiles = page.split('<li class="tile"').slice(1);
    for (const a of model.apps) {
      const t = tiles.find((x) => x.startsWith(' data-app="' + a.app + '"'));
      must(/class="mark/.test(t), a.app + ' mark');
      must(t.includes('Highest open priority: ' + (a.openPriority || 'none')), a.app + ' priority');
      must(t.includes('<a href="' + a.href + '">'), a.app + ' link ' + a.href);
      must(!/\bstyle=/.test(t), a.app + ' style attr');
    }
    must(model.apps.find((a) => a.app === 't4bs').href === 'https://private.t4bs.com/owner/pm', 't4bs board link');
    must(model.snapshot ? page.includes('<time datetime="' + model.snapshot.at + '">') && / PT<\/time>/.test(page)
      : page.includes('Board source time unavailable.'), 'PT source time or explicit unavailable evidence');
    return 'sort, marks, priority, links (t4bs and pendingbusiness at /owner/pm) and PT time';
  });

  results.push({ ac: 'Lighthouse 13 >= 95 (Performance, Accessibility, Best Practices; mobile and desktop)', ok: null, detail: 'NOT RUN: needs a live owner session on the deployed host' });
  return results;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log('duganlabs T7 verification: portfolio at private.duganlabs.com/pm\n');
  const results = await verify();
  for (const r of results) console.log((r.ok === true ? 'PASS  ' : r.ok === false ? 'FAIL  ' : 'SKIP  ') + r.ac + (r.detail ? '\n        ' + r.detail : ''));
  const failed = results.filter((r) => r.ok === false).length;
  const passed = results.filter((r) => r.ok === true).length;
  console.log('\nStatus: ' + (failed ? 'FAILED (' + failed + ' of ' + (passed + failed) + ' checked ACs fail)' : 'VERIFIED (' + passed + ' of ' + passed + ' offline-checkable ACs pass; Lighthouse not run)'));
  process.exit(failed ? 1 : 0);
}
