import assert from 'node:assert/strict';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { createTenantSiteWorker } from '../src/index.js';

export async function fixture(selectedWorker) {
  const { db, DB } = d1();
  db.exec(buildSeedSql());
  const site = 'boxsized';
  const env = { DB, OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: 'owner@example.com,other@example.com',
    TEST_OWNER_EMAILS: 'reader@example.com', GREENPUT_OWNER_ID: 'synthetic-owner',
    GREENPUT_ENGINEERING_ENABLED: 'true', STUDIO_OPERATIONS_ENABLED: 'true', TENANT_PUBLICATION_SITE: site, TENANT_LAUNCH_SITE: site };
  const editor = 'private.' + site + '.com/publish';
  const worker = selectedWorker ?? createTenantSiteWorker();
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
  return { worker, db, env, signed, run, get, form, owner, editor };
}
