import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';

const entry = process.env.TEST_EVENT_WORKER
  ? pathToFileURL(resolve(process.env.TEST_EVENT_WORKER)).href
  : new URL('../src/index.js', import.meta.url).href;
const { createTenantSiteWorker } = await import(entry);
assert.equal(typeof createTenantSiteWorker, 'function', 'Expected exact Worker factory');
const domain = 'visitnorthwood.com';
const editor = 'private.' + domain + '/publish';
const calendar = domain + '/events';
const preview = 'private.' + domain + '/preview/events';
const event = {
  slug: 'local-event', title: 'Synthetic calendar event', author: 'Example desk', category: 'Events',
  summary: 'This is a local synthetic event.', body: 'Example source note.',
  subjectDate: '2024-03-10', place: 'Example hall', source: 'https://example.org/calendar',
};

async function fixture(t, zone) {
  const { db, DB } = d1();
  db.exec(buildSeedSql());
  t.after(() => db.close());
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected remote call'));
  const env = { DB, OWNER_AUTH_SECRET: crypto.randomUUID(),
    OWNER_EMAILS: 'owner@example.com,other@example.com', TENANT_PUBLICATION_SITE: 'visitnorthwood' };
  const eventPolicyInputs = zone === undefined ? undefined : [{
    siteId: 'visitnorthwood', domain, capabilities: ['editorial', 'events'], eventTimeZone: zone,
  }];
  const worker = createTenantSiteWorker({ eventPolicyInputs });
  const signed = async email => OWNER_SESSION_COOKIE + '=' + await signOwnerSession(email, env.OWNER_AUTH_SECRET);
  const owner = await signed('owner@example.com');
  const run = (host, init) => worker.fetch(new Request('https://' + host, init), env);
  const get = (host, cookie = owner) => run(host, { headers: { cookie } });
  async function form(host = editor) {
    const page = await get(host);
    assert.equal(page.status, 200, host);
    const html = await page.text();
    const cookie = page.headers.get('set-cookie')?.split(';')[0];
    const generation = html.match(/name="generation" value="(\d+)"/)?.[1];
    const token = html.match(/name="token" value="([^"]+)"/)?.[1];
    assert.ok(cookie && generation && token, host);
    return (action, data = {}) => run(host, {
      method: 'POST', body: new URLSearchParams({ generation, token, action, ...data }),
      headers: { origin: 'https://private.' + domain, cookie: owner + '; ' + cookie },
    });
  }
  const send = async (action, fields, host = editor) => (await form(host))(action, fields);
  return { env, db, run, get, send, signed };
}

function group(html, expected) {
  const absent = expected === 'Today and upcoming' ? 'Past events' : 'Today and upcoming';
  assert.ok(html.includes('aria-label="' + expected + '"'), expected);
  assert.ok(!html.includes('aria-label="' + absent + '"'), absent);
  assert.match(html, /Synthetic calendar event/);
  assert.match(html, /Example hall/);
}

async function scenario(t, { zone, date, before, after, initial = 'Today and upcoming' }) {
  let now = Date.parse(before);
  t.mock.method(Date, 'now', () => now);
  const x = await fixture(t, zone);
  assert.equal((await x.run(calendar)).status, 404);
  assert.equal((await x.run(preview)).status, 403);
  const data = { ...event, subjectDate: date };
  assert.equal((await x.send('article', data, editor + '/articles')).status, 303);
  const privatePage = await x.get(preview);
  assert.equal(privatePage.status, 200);
  assert.match(privatePage.headers.get('cache-control'), /no-store/);
  assert.match(privatePage.headers.get('content-security-policy'), /form-action 'none'; sandbox/);
  const previewHtml = await privatePage.text();
  group(previewHtml, initial);
  assert.match(previewHtml, /href="\/preview\/articles\/local-event"/);
  assert.doesNotMatch(previewHtml, /<form|<script|<iframe|https:\/\/example.org\/calendar/);
  const detail = await x.get('private.' + domain + '/preview/articles/local-event');
  assert.match(await detail.text(), /Organizer source: https:\/\/example.org\/calendar/);
  assert.equal((await x.run(calendar)).status, 404);
  assert.equal((await x.send('publish', { version: 2 })).status, 303);
  assert.equal((await x.run(calendar)).status, 404);
  assert.equal((await x.send('launch')).status, 403);
  x.env.TENANT_LAUNCH_SITE = 'visitnorthwood';
  assert.equal((await x.send('launch')).status, 303);
  const publicPage = await x.run(calendar);
  assert.equal(publicPage.status, 200);
  assert.match(publicPage.headers.get('cache-control'), /(?:no-cache|must-revalidate)/);
  const etag = publicPage.headers.get('etag');
  assert.ok(etag);
  const html = await publicPage.text();
  group(html, initial);
  assert.ok(html.includes(zone ?? 'UTC'));
  assert.match(html, /href="\/articles\/local-event"/);
  assert.equal((await x.run(calendar, { headers: { 'if-none-match': etag } })).status, 304);
  const firstRevision = x.db.prepare("SELECT site_generation, marketing_version FROM tenants WHERE slug='visitnorthwood'").get();
  now = Date.parse(after);
  const revalidated = await x.run(calendar, { headers: { 'if-none-match': etag } });
  assert.equal(revalidated.status, 200);
  assert.notEqual(revalidated.headers.get('etag'), etag);
  group(await revalidated.text(), 'Past events');
  group(await (await x.get(preview)).text(), 'Past events');
  assert.deepEqual(x.db.prepare("SELECT site_generation, marketing_version FROM tenants WHERE slug='visitnorthwood'").get(), firstRevision);
  assert.equal((await x.run('boxsized.com/events')).status, 404);
  assert.equal((await x.run('private.' + domain + '/events')).status, 302);
  const privateEvent = await x.get('private.' + domain + '/events');
  assert.doesNotMatch(await privateEvent.text(), /Synthetic calendar event/);
  assert.equal((await x.send('pause')).status, 303);
  assert.equal((await x.run(calendar)).status, 404);
}

test('UTC fallback revalidates the actual public and private calendars at midnight', async t => {
  await scenario(t, { date: '2024-03-10', before: '2024-03-10T23:59:59.999Z', after: '2024-03-11T00:00:00Z' });
});

test('reviewed synthetic zone revalidates on the 23-hour spring day', async t => {
  await scenario(t, { zone: 'America/New_York', date: '2024-03-10',
    before: '2024-03-11T03:59:59.999Z', after: '2024-03-11T04:00:00Z' });
});

test('reviewed synthetic zone revalidates on the 25-hour autumn day', async t => {
  await scenario(t, { zone: 'America/New_York', date: '2024-11-03',
    before: '2024-11-04T04:59:59.999Z', after: '2024-11-04T05:00:00Z' });
});

test('reviewed synthetic fractional offset revalidates under Intl fallback', async t => {
  if (globalThis.Temporal) t.mock.property(globalThis, 'Temporal', undefined);
  await scenario(t, { zone: 'Asia/Kathmandu', date: '2024-11-03',
    before: '2024-11-03T18:14:59.999Z', after: '2024-11-03T18:15:00Z' });
});

test('invalid times and zone input cannot overwrite a reviewed draft', async t => {
  const x = await fixture(t, 'America/New_York');
  const host = editor + '/articles';
  for (const change of [
    { startTime: '02:30', timeZone: 'America/New_York' },
    { startTime: '12:00', timeZone: 'EST' },
    { subjectDate: '2024-03', endDate: '' },
    { source: 'https://example.org/calendar?token=invalid' },
  ]) assert.equal((await x.send('article', { ...event, ...change }, host)).status, 422);
  assert.equal((await x.send('article', event, host)).status, 303);
  assert.equal((await x.send('article', { ...event, editing: event.slug, title: 'Corrected event' }, host)).status, 303);
  assert.equal((await x.get(preview)).status, 200);
  const result = await x.db.prepare("SELECT site_generation FROM tenants WHERE slug='visitnorthwood'").get();
  assert.equal(result.site_generation, 2);
});

test('organizer time zone overrides the reviewed date-only grouping without inventing a duration', async t => {
  let now = Date.parse('2024-11-04T04:59:59.999Z');
  t.mock.method(Date, 'now', () => now);
  const x = await fixture(t, 'UTC');
  const host = editor + '/articles';
  const date = '2024-11-03';
  assert.equal((await x.send('article', { ...event, subjectDate: date, title: 'Date-only example' }, host)).status, 303);
  assert.equal((await x.send('article', { ...event, slug: 'timed-event', title: 'Timed organizer example',
    subjectDate: date, startTime: '11:00', timeZone: 'America/New_York' }, host)).status, 303);
  const html = await (await x.get(preview)).text();
  assert.match(html, /aria-label="Today and upcoming"[\s\S]*Timed organizer example[\s\S]*aria-label="Past events"[\s\S]*Date-only example/);
  assert.match(html, /11:00 \(America\/New_York\)/);
  assert.equal((await x.send('publish', { version: 3 })).status, 303);
  x.env.TENANT_LAUNCH_SITE = 'visitnorthwood';
  assert.equal((await x.send('launch')).status, 303);
  const publicPage = await x.run(calendar);
  const etag = publicPage.headers.get('etag');
  assert.match(await publicPage.text(), /aria-label="Today and upcoming"[\s\S]*Timed organizer example[\s\S]*aria-label="Past events"[\s\S]*Date-only example/);
  now++;
  const after = await x.run(calendar, { headers: { 'if-none-match': etag } });
  assert.equal(after.status, 200);
  const body = await after.text();
  assert.doesNotMatch(body, /aria-label="Today and upcoming"/);
  assert.match(body, /aria-label="Past events"[\s\S]*Date-only example[\s\S]*Timed organizer example/);
});