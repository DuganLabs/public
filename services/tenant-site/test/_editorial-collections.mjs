import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';

const entry = process.env.TEST_COLLECTION_WORKER
  ? pathToFileURL(resolve(process.env.TEST_COLLECTION_WORKER)).href : new URL('../src/index.js', import.meta.url).href;
const { createTenantSiteWorker } = await import(entry);
export const story = {
  slug: 'workshop', title: 'Café & Workshop', author: 'Example desk', category: 'Food & drink',
  summary: 'Parts, tea and baked goods.', body: 'Example source note.',
  collection: 'business', place: 'East bank', source: 'https://example.org/workshop',
};

export async function editorialFixture(t, siteId = 'visitnorthwood') {
  const { db, DB } = d1();
  db.exec(buildSeedSql());
  t.after(() => db.close());
  const env = { DB, OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: 'owner@example.com,other@example.com',
    TENANT_PUBLICATION_SITE: siteId };
  const domain = siteId + '.com', origin = 'https://' + domain, editor = 'private.' + domain + '/publish';
  const worker = createTenantSiteWorker();
  const owner = OWNER_SESSION_COOKIE + '=' + await signOwnerSession('owner@example.com', env.OWNER_AUTH_SECRET);
  const run = (host, init) => worker.fetch(new Request('https://' + host, init), env);
  const get = host => run(host, { headers: { cookie: owner } });
  const draftVersion = () => db.prepare('SELECT draft_version FROM tenants WHERE slug=?').get(siteId).draft_version;
  async function form(host = editor) {
    const response = await get(host);
    assert.equal(response.status, 200, host);
    const body = await response.text();
    const cookie = response.headers.get('set-cookie')?.split(';')[0];
    const generation = body.match(/name="generation" value="(\d+)"/)?.[1];
    const token = body.match(/name="token" value="([^"]+)"/)?.[1];
    assert.ok(cookie && generation && token, host);
    return (action, fields = {}) => run(host, {
      method: 'POST', body: new URLSearchParams({ generation, token, action, ...fields }),
      headers: { origin: 'https://private.' + domain, cookie: owner + '; ' + cookie },
    });
  }
  const send = async (action, fields = {}, host = editor) => (await form(host))(action, fields);
  const article = fields => send('article', fields, editor + '/articles');
  const publish = async () => {
    const version = draftVersion();
    assert.equal((await send('publish', { version })).status, 303);
    return version;
  };
  const launch = async () => {
    env.TENANT_LAUNCH_SITE = siteId;
    assert.equal((await send('launch')).status, 303);
  };
  return { db, env, domain, origin, editor, worker, owner, run, get, form, send, article, publish, launch, draftVersion };
}
