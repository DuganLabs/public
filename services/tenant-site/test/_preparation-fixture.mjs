import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { createTenantSiteWorker } from '../src/index.js';

export const admin = 'admin.greenput.com';
export const path = admin + '/provision';
export const preview = 'private.greenput.com/preview/provision/';
export const proposal = {
  slug: 'sample-shop',
  domain: 'shop.example.com',
  name: 'Example shop',
  primary: '#354abc',
  headline: 'Follow the shop',
  summary: 'News from an example business.',
};
export const current = path + '/' + proposal.slug;
export const { slug, domain, ...copy } = proposal;
export async function setup(t) {
  const { db, DB } = d1();
  t.after(() => db.close());
  db.exec(buildSeedSql());
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));
  const env = {
    DB, OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: 'owner@example.com,other@example.com',
    TEST_OWNER_EMAILS: 'reader@example.com', GREENPUT_OWNER_ID: 'synthetic-owner',
  };
  const worker = process.env.TENANT_WORKER_PATH ? (await import(pathToFileURL(process.env.TENANT_WORKER_PATH).href)).default : createTenantSiteWorker();
  const signed = async (email) => OWNER_SESSION_COOKIE + '=' + await signOwnerSession(email, env.OWNER_AUTH_SECRET);
  const owner = await signed('owner@example.com');
  const run = (url, init) => worker.fetch(new Request('https://' + url, init), env);
  const get = (host, cookie = owner) => run(host, { headers: { cookie } });
  env.GREENPUT_PROVISIONING_ENABLED = 'true';
  const rows = () => db.prepare('SELECT * FROM tenant_site_preparations ORDER BY revision').all();
  async function open(route = path) {
    const res = await get(route);
    const body = await res.text();
    assert.equal(res.status, 200, body.slice(0, 100));
    const csrf = body.match(/name="csrf" value="([^"]+)"/)[1];
    const cookie = owner + '; ' + res.headers.get('set-cookie').split(';')[0];
    const revision = body.match(/name="revision" value="(\d+)"/)?.[1];
    const snapshot = body.match(/name="snapshot" value="([^"]+)"/)?.[1];
    const post = (command, data = {}, headers = {}, destination = route) =>
      run(destination, {
        method: 'POST',
        headers: { cookie, origin: 'https://' + admin, ...headers },
        body: new URLSearchParams({ csrf, command, revision, ...(snapshot ? { snapshot } : {}), ...data }),
      });
    return { post, body };
  }
  return { db, env, signed, owner, run, get, rows, open };
}

