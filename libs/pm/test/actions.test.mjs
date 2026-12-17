// duganlabs T9 / brief F7: owner write actions on /pm open a pull request.
// Proves every AC offline with a fixture owner session, read-only svc-test-owner,
// stubbed GitHub client (both dry-run and full REST mock), and strict CSP/a11y checks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../basenative/src/auth/webauthn.js';
import { createPrivateGate } from '@duganlabs/basenative';
import { createTenant as createSite } from '@duganlabs/greenput';
import { mountPmBoard } from '../src/mount.js';
import { pmUpstream } from '../src/handler.js';
import { portfolioUpstream } from '../src/portfolio.js';
import { planOwnerAction, openActionPullRequest } from '../src/actions.js';
import { refusal } from '../src/fsm.js';
import { loadPm, parseCard, parseBrief, serializeBoard, cardOrder, lint } from '../src/model.js';
import { product, brief } from './fixtures.mjs';

const content = {
  name: 'Demo',
  domain: 'demo.com',
  source: 'demo',
  status: 'coming-soon',
  headline: 'Hello',
  idea: 'An idea.',
  theme: { accent: '#2255aa' },
};

const FAKE_TOKEN = 'ghp_super_secret_do_not_leak_9876543210';

const env = {
  OWNER_AUTH_SECRET: 'unit-test-secret-value-1234567890',
  OWNER_EMAILS: 'owner@example.org',
  TEST_OWNER_EMAILS: 'svc-test-owner@example.org',
  PM_GITHUB_TOKEN: FAKE_TOKEN,
  LEADS: { fetch: async () => new Response('{}') },
};

const cards = {
  'T1.md': '# T1 — Proposed feature\n\n- status: proposed\n- brief: F1\n- priority: P1\n',
  'T2.md': '# T2 — Spend card\n\n- status: proposed\n- spend: yes\n- priority: P2\n',
  'T3.md': '# T3 — Ready first\n\n- status: accepted\n- priority: P0\n',
  'T4.md': '# T4 — Ready second\n\n- status: accepted\n- priority: P2\n',
  'T5.md': '# T5 — In progress task\n\n- status: in_progress\n',
  'T6.md': '# T6 — Review task\n\n- status: review\n',
  'T7.md': '# T7 — Done task\n\n- status: done\n- pr: https://github.com/DuganLabs/public/pull/1\n',
  'T8.md': '# T8 — Blocked task\n\n- status: blocked\n',
};

const proposedBrief = brief
  .replace('status: accepted', 'status: proposed')
  .replace('cards: T1, T2', 'cards: T1');

const pm = loadPm({
  app: 'demo',
  product,
  cards,
  briefs: { 'F1-thing.md': proposedBrief },
});

const ownerCookie = async () => `${OWNER_SESSION_COOKIE}=${await signOwnerSession('owner@example.org', env.OWNER_AUTH_SECRET)}`;
const readerCookie = async () => `${OWNER_SESSION_COOKIE}=${await signOwnerSession('svc-test-owner@example.org', env.OWNER_AUTH_SECRET)}`;

function makeActionReq(url, body, { cookie = '', origin = 'https://private.demo.com', contentType = 'application/json', extraHeaders = {} } = {}) {
  const headers = { ...extraHeaders };
  if (cookie) headers.cookie = cookie;
  if (origin !== null) headers.origin = origin;
  if (contentType !== null) headers['content-type'] = contentType;
  return new Request(url, {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function makeMockGitHub({ prNumber = 42, failAt = null } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    const parsedBody = init.body ? JSON.parse(init.body) : null;
    calls.push({ method, url, headers: init.headers, body: parsedBody });

    if (failAt && url.includes(failAt)) {
      return new Response(JSON.stringify({ message: `forced error with ${FAKE_TOKEN}` }), { status: 500 });
    }
    if (method === 'GET' && url.endsWith('/git/ref/heads/main')) {
      return new Response(JSON.stringify({ object: { sha: 'abc123base' } }), { status: 200 });
    }
    if (method === 'POST' && url.endsWith('/git/refs')) {
      return new Response(JSON.stringify({ ref: parsedBody.ref, object: { sha: parsedBody.sha } }), { status: 201 });
    }
    if (method === 'GET' && url.includes('/contents/')) {
      return new Response(JSON.stringify({ sha: 'deadbeefsha', content: '' }), { status: 200 });
    }
    if (method === 'PUT' && url.includes('/contents/')) {
      return new Response(JSON.stringify({ commit: { sha: 'newcommitsha' } }), { status: 200 });
    }
    if (method === 'POST' && url.endsWith('/pulls')) {
      return new Response(JSON.stringify({
        number: prNumber,
        html_url: `https://github.com/DuganLabs/public/pull/${prNumber}`,
      }), { status: 201 });
    }
    return new Response('unexpected', { status: 404 });
  };
  return { calls, fetchImpl };
}

test('no owner session: write is rejected (403), GET redirects to login, no PR opened, next upstream untouched', async () => {
  const nextCalls = [];
  const prCalls = [];
  const openPr = async (args) => { prCalls.push(args); return { ok: true, number: 1, url: 'https://github.com/DuganLabs/public/pull/1' }; };

  // Default /pm mount
  const app = mountPmBoard({ content, pm, next: async (r) => { nextCalls.push(r.url); return new Response('NEXT'); }, openPr });
  const postRes = await app.fetch(makeActionReq('https://private.demo.com/pm/actions', { id: 'T1', action: 'accept' }), env);
  assert.equal(postRes.status, 403);
  const getRes = await app.fetch(new Request('https://private.demo.com/pm'), env);
  assert.equal(getRes.status, 302);
  assert.equal(getRes.headers.get('location'), '/login?next=%2Fpm');

  // /owner/pm mount (t4bs, pendingbusiness)
  const ownerMountApp = mountPmBoard({ content, pm, siteOptions: { ownerMount: '/owner' }, openPr });
  const omPost = await ownerMountApp.fetch(makeActionReq('https://private.demo.com/owner/pm/actions', { id: 'T1', action: 'accept' }), env);
  assert.equal(omPost.status, 403);
  const omGet = await ownerMountApp.fetch(new Request('https://private.demo.com/owner/pm'), env);
  assert.equal(omGet.status, 302);
  assert.equal(omGet.headers.get('location'), '/owner/login?next=%2Fowner%2Fpm');

  // Unconfigured gate -> 403
  const uncfg = await app.fetch(makeActionReq('https://private.demo.com/pm/actions', { id: 'T1', action: 'accept' }), {});
  assert.equal(uncfg.status, 403);
  const uncfgGet = await app.fetch(new Request('https://private.demo.com/pm'), {});
  assert.equal(uncfgGet.status, 403);

  assert.equal(prCalls.length, 0, 'no PR opened without owner session');
  assert.equal(nextCalls.length, 0, 'next upstream is never asked to perform the write');
});

test('svc-test-owner (reader) is strictly read-only: no action buttons on GET, 403 on POST, zero GitHub calls', async () => {
  const prCalls = [];
  const openPr = async (args) => { prCalls.push(args); return { ok: true, number: 1, url: 'https://github.com/DuganLabs/public/pull/1' }; };
  const app = mountPmBoard({ content, pm, openPr });
  const rc = await readerCookie();

  const getRes = await app.fetch(new Request('https://private.demo.com/pm', { headers: { cookie: rc } }), env);
  assert.equal(getRes.status, 200);
  const html = await getRes.text();
  assert.doesNotMatch(html, /data-action=/, 'reader never sees action buttons');
  assert.doesNotMatch(html, /pm-drop-dialog/, 'reader never sees drop confirmation dialog');
  assert.doesNotMatch(html, /data-actions-url/, 'reader never sees actions endpoint');

  // Through gate: requireOwner blocks non-GET for reader
  const postRes = await app.fetch(makeActionReq('https://private.demo.com/pm/actions', { id: 'T1', action: 'accept' }, { cookie: rc }), env);
  assert.equal(postRes.status, 403);

  // Defense-in-depth: direct call to pmUpstream with reader or unknown/missing role also fails closed
  const direct = pmUpstream({ content, pm, openPr });
  for (const who of [{ email: 'svc@example.org', role: 'reader' }, { email: 'x@example.org', role: 'tpm' }, {}]) {
    const r = await direct(makeActionReq('https://private.demo.com/pm/actions', { id: 'T1', action: 'accept' }), env, who);
    assert.equal(r.status, 403);
    const body = await r.json();
    assert.equal(body.ok, false);
  }
  assert.equal(prCalls.length, 0);
});

test('CSRF / Origin, Sec-Fetch-Site, Content-Type, and JSON validation fail closed before GitHub', async () => {
  const prCalls = [];
  const app = mountPmBoard({ content, pm, openPr: async (a) => { prCalls.push(a); return { ok: true, number: 1, url: 'https://github.com/DuganLabs/public/pull/1' }; } });
  const oc = await ownerCookie();

  const badOrigin = await app.fetch(makeActionReq('https://private.demo.com/pm/actions', { id: 'T1', action: 'accept' }, { cookie: oc, origin: 'https://evil.example' }), env);
  assert.equal(badOrigin.status, 403);

  const badFetchSite = await app.fetch(makeActionReq('https://private.demo.com/pm/actions', { id: 'T1', action: 'accept' }, { cookie: oc, extraHeaders: { 'sec-fetch-site': 'cross-site' } }), env);
  assert.equal(badFetchSite.status, 403);

  const badCt = await app.fetch(makeActionReq('https://private.demo.com/pm/actions', 'id=T1&action=accept', { cookie: oc, contentType: 'application/x-www-form-urlencoded' }), env);
  assert.equal(badCt.status, 415);

  const badJson = await app.fetch(makeActionReq('https://private.demo.com/pm/actions', '{not-json', { cookie: oc }), env);
  assert.equal(badJson.status, 400);

  const badMethod = await app.fetch(new Request('https://private.demo.com/pm/actions', { method: 'GET', headers: { cookie: oc } }), env);
  assert.equal(badMethod.status, 405);
  assert.equal(badMethod.headers.get('allow'), 'POST');

  assert.equal(prCalls.length, 0);
});

test('accept moves proposed card (including spend: yes) and proposed brief to accepted (Ready) via dry-run PR', async () => {
  const recorded = [];
  const app = mountPmBoard({
    content,
    pm,
    openPr: async (args) => {
      const out = await openActionPullRequest({ ...args, dryRun: true });
      recorded.push({ plan: args.plan, out });
      return out;
    },
  });
  const oc = await ownerCookie();

  // Proposed card T1
  const r1 = await app.fetch(makeActionReq('https://private.demo.com/pm/actions', { id: 'T1', action: 'accept' }, { cookie: oc }), env);
  assert.equal(r1.status, 201);
  const j1 = await r1.json();
  assert.equal(j1.ok, true);
  assert.equal(j1.from, 'proposed');
  assert.equal(j1.to, 'accepted');
  assert.equal(recorded[0].plan.path, 'apps/demo/pm/cards/T1.md');
  const parsedCard = parseCard(recorded[0].plan.content, { file: 'T1.md' });
  assert.deepEqual(parsedCard.errors, []);
  assert.equal(parsedCard.doc.status, 'accepted');

  // spend: yes card T2 (only owner can accept)
  const r2 = await app.fetch(makeActionReq('https://private.demo.com/pm/actions', { id: 'T2', action: 'accept' }, { cookie: oc }), env);
  assert.equal(r2.status, 201);
  assert.equal(parseCard(recorded[1].plan.content, { file: 'T2.md' }).doc.status, 'accepted');

  // Proposed brief F1
  const r3 = await app.fetch(makeActionReq('https://private.demo.com/pm/actions', { id: 'F1', action: 'accept' }, { cookie: oc }), env);
  assert.equal(r3.status, 201);
  assert.equal(recorded[2].plan.path, 'apps/demo/pm/briefs/F1-thing.md');
  const parsedBrief = parseBrief(recorded[2].plan.content, { file: 'F1-thing.md' });
  assert.deepEqual(parsedBrief.errors, []);
  assert.equal(parsedBrief.doc.status, 'accepted');
});

test('drop moves legal items to dropped (Done with state: dropped) and refuses illegal states with refusal() text', async () => {
  const recorded = [];
  const app = mountPmBoard({
    content,
    pm,
    openPr: async (args) => {
      const out = await openActionPullRequest({ ...args, dryRun: true });
      recorded.push(args.plan);
      return out;
    },
  });
  const oc = await ownerCookie();

  // Legal drop: proposed T1 and blocked T8
  for (const id of ['T1', 'T8']) {
    const res = await app.fetch(makeActionReq('https://private.demo.com/pm/actions', { id, action: 'drop' }, { cookie: oc }), env);
    assert.equal(res.status, 201, id);
  }
  const droppedT1 = parseCard(recorded[0].content, { file: 'T1.md' }).doc;
  assert.equal(droppedT1.status, 'dropped');
  const boardMd = serializeBoard({ name: 'Demo', milestones: [], cards: [droppedT1] });
  assert.match(boardMd, /## Done[\s\S]*- T1 — Proposed feature[\s\S]* {2}- state: dropped/);

  // Illegal drops: in_progress (T5), review (T6), done (T7)
  const before = recorded.length;
  for (const [id, st] of [['T5', 'in_progress'], ['T6', 'review'], ['T7', 'done']]) {
    const res = await app.fetch(makeActionReq('https://private.demo.com/pm/actions', { id, action: 'drop' }, { cookie: oc }), env);
    assert.equal(res.status, 422, id);
    const body = await res.json();
    assert.equal(body.ok, false);
    const expected = refusal({ id, kind: 'task', status: st, props: {} }, 'dropped', { role: 'owner' });
    assert.equal(body.error, expected);
  }
  assert.equal(recorded.length, before, 'no PR opened for illegal drop');
});

test('prioritize puts card first in Backlog or Ready without changing status; refuses In Progress, Review, Done', async () => {
  const recorded = [];
  const app = mountPmBoard({
    content,
    pm,
    openPr: async (args) => {
      const out = await openActionPullRequest({ ...args, dryRun: true });
      recorded.push(args.plan);
      return out;
    },
  });
  const oc = await ownerCookie();

  // T4 is second in Ready (after P0 T3); prioritize makes T4 strictly first without changing status
  const res = await app.fetch(makeActionReq('https://private.demo.com/pm/actions', { id: 'T4', action: 'prioritize' }, { cookie: oc }), env);
  assert.equal(res.status, 201);
  const movedT4 = parseCard(recorded[0].content, { file: 'T4.md' }).doc;
  assert.equal(movedT4.status, 'accepted', 'status unchanged');
  const readyCards = [pm.project.backlog.find((c) => c.id === 'T3'), movedT4].sort(cardOrder);
  assert.equal(readyCards[0].id, 'T4', 'prioritized card sorts strictly first in Ready');

  // T2 is second in Backlog (after P1 T1); prioritize makes T2 first
  const res2 = await app.fetch(makeActionReq('https://private.demo.com/pm/actions', { id: 'T2', action: 'prioritize' }, { cookie: oc }), env);
  assert.equal(res2.status, 201);
  const movedT2 = parseCard(recorded[1].content, { file: 'T2.md' }).doc;
  assert.equal(movedT2.status, 'proposed', 'status unchanged');
  const backlogCards = [pm.project.backlog.find((c) => c.id === 'T1'), movedT2].sort(cardOrder);
  assert.equal(backlogCards[0].id, 'T2', 'prioritized card sorts strictly first in Backlog');

  // Refused in In Progress (T5), Review (T6), Done (T7)
  const before = recorded.length;
  for (const id of ['T5', 'T6', 'T7']) {
    const r = await app.fetch(makeActionReq('https://private.demo.com/pm/actions', { id, action: 'prioritize' }, { cookie: oc }), env);
    assert.equal(r.status, 422, id);
  }
  assert.equal(recorded.length, before, 'no PR opened for non-Backlog/Ready prioritize');
});

test('done uses role owner (succeeds with empty pr and passes lint); non-owner roles are refused', async () => {
  const reviewItem = { id: 'T6', kind: 'task', status: 'review', props: {} };
  assert.equal(refusal(reviewItem, 'done', { role: 'owner' }), null);
  for (const role of ['sem', 'ci']) {
    assert.equal(refusal(reviewItem, 'done', { role }), 'done needs proof: a merged PR (pr: <url>) or the owner');
  }
  for (const role of ['tpm', 'worker']) {
    assert.ok(refusal(reviewItem, 'done', { role }));
  }

  const plan = planOwnerAction(pm, { id: 'T6', action: 'done', role: 'owner' });
  assert.equal(plan.ok, true);
  assert.equal(plan.to, 'done');
  const parsed = parseCard(plan.content, { file: 'T6.md' });
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.doc.status, 'done');
  assert.equal(parsed.doc.props.closed_by, 'owner');
  const lintErrors = lint({ product: pm.product, board: { name: 'Demo', milestones: [], cards: [parsed.doc] }, briefs: [] });
  assert.deepEqual(lintErrors, [], 'owner-closed done card passes model lint');
});

test('full GitHub REST flow opens branch, commits markdown, creates PR, and never leaks PM_GITHUB_TOKEN', async () => {
  const { calls, fetchImpl } = makeMockGitHub({ prNumber: 314 });
  const plan = planOwnerAction(pm, { id: 'T1', action: 'accept', role: 'owner' });
  const result = await openActionPullRequest({ plan, token: FAKE_TOKEN, fetchImpl });

  assert.equal(result.ok, true);
  assert.equal(result.number, 314);
  assert.equal(result.url, 'https://github.com/DuganLabs/public/pull/314');
  assert.equal(calls.length, 5);
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[1].method, 'POST');
  assert.equal(calls[1].body.sha, 'abc123base');
  assert.equal(calls[2].method, 'GET');
  assert.equal(calls[3].method, 'PUT');
  assert.equal(calls[3].body.sha, 'deadbeefsha');
  assert.equal(Buffer.from(calls[3].body.content, 'base64').toString('utf8'), plan.content);
  assert.equal(calls[4].method, 'POST');
  assert.equal(calls[4].body.base, 'main');
  assert.equal(calls[4].body.head, plan.branch);
  assert.doesNotMatch(calls[4].body.body, new RegExp(FAKE_TOKEN), 'token never appears in PR body');

  // Missing token -> clean 503
  const missing = await openActionPullRequest({ plan, token: '', fetchImpl });
  assert.equal(missing.ok, false);
  assert.equal(missing.status, 503);

  // GitHub failure -> token is redacted from error response
  const failing = makeMockGitHub({ failAt: '/pulls' });
  const errRes = await openActionPullRequest({ plan, token: FAKE_TOKEN, fetchImpl: failing.fetchImpl });
  assert.equal(errRes.ok, false);
  assert.equal(errRes.status, 502);
  assert.doesNotMatch(errRes.error, new RegExp(FAKE_TOKEN), 'token redacted from error message');
});

test('portfolioUpstream routes /pm/<own>/actions through the gate for owner actions', async () => {
  const recorded = [];
  const gate = createPrivateGate(createSite(content), {
    domain: 'demo.com',
    upstream: portfolioUpstream({
      content,
      apps: [{ app: 'demo', content, pm }],
      own: 'demo',
      openPr: async (args) => {
        recorded.push(args.plan);
        return { ok: true, number: 99, url: 'https://github.com/DuganLabs/public/pull/99', branch: args.plan.branch, title: args.plan.prTitle };
      },
    }),
  });
  const oc = await ownerCookie();
  const res = await gate.fetch(makeActionReq('https://private.demo.com/pm/demo/actions', { id: 'T1', action: 'accept' }, { cookie: oc }), env);
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.pr.number, 99);
  assert.equal(recorded[0].path, 'apps/demo/pm/cards/T1.md');
});

test('owner UI renders accessible verb buttons, destructive drop dialog, aria-live region, and strict CSP', async () => {
  const app = mountPmBoard({ content, pm });
  const oc = await ownerCookie();
  const res = await app.fetch(new Request('https://private.demo.com/pm', { headers: { cookie: oc } }), env);
  assert.equal(res.status, 200);
  const html = await res.text();

  assert.match(html, /data-actions-url="\/pm\/actions"/);
  assert.match(html, /aria-label="Accept T1: Proposed feature">Accept<\/button>/);
  assert.match(html, /aria-label="Set priority for T1: Proposed feature">Set priority<\/button>/);
  assert.match(html, /class="act act-danger" data-action="drop" aria-label="Drop T1: Proposed feature">Drop<\/button>/);
  assert.match(html, /aria-label="Mark done T6: Review task">Mark done<\/button>/);
  assert.match(html, /<dialog id="pm-drop-dialog" class="pm-dialog"/);
  assert.match(html, /class="act-status" role="status" aria-live="polite" hidden>/);
  assert.doesNotMatch(html, / style="/, 'strict CSP: no inline style attributes');
  assert.doesNotMatch(html, new RegExp(FAKE_TOKEN), 'token never appears on page');

  // Brief page also renders owner actions for proposed brief
  const bRes = await app.fetch(new Request('https://private.demo.com/pm/briefs/F1', { headers: { cookie: oc } }), env);
  assert.equal(bRes.status, 200);
  const bHtml = await bRes.text();
  assert.match(bHtml, /aria-label="Accept F1: Thing">Accept<\/button>/);
  assert.match(bHtml, /aria-label="Drop F1: Thing">Drop<\/button>/);
  assert.match(bHtml, /<dialog id="pm-drop-dialog"/);
});
