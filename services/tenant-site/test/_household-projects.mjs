// In-memory site catalog and an independent synthetic maintenance store.
import assert from 'node:assert/strict';
import { OWNER_SESSION_COOKIE, signOwnerSession } from '@duganlabs/basenative';
import { registrationDb } from '../../../libs/greenput/test/registration-d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { d1 } from '../../leads/test/_d1.mjs';
import { createTenantSiteWorker } from '../src/index.js';

export const origin = 'https://app.theduganhouse.com';

export async function householdFixture(t) {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected network request'));
  const catalog = d1();
  t.after(() => catalog.db.close());
  catalog.db.exec(buildSeedSql());
  const home = registrationDb(t, ['051-business-projects']);
  const env = {
    DB: catalog.DB, HOUSEHOLD_DB: home.DB, HOUSEHOLD_APP_ENABLED: 'true', GREENPUT_OWNER_ID: 'primary',
    OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: 'primary@example.com,second@example.com',
    TEST_OWNER_EMAILS: 'reader@example.com',
  };
  const signed = async name => OWNER_SESSION_COOKIE + '=' + await signOwnerSession(name + '@example.com', env.OWNER_AUTH_SECRET);
  const owner = await signed('primary');
  const worker = createTenantSiteWorker();
  const run = (path, init = {}) => worker.fetch(new Request(new URL(path, origin), init), env);
  const get = (path, cookie = owner) => run(path, { headers: { cookie } });
  const writes = db => db.prepare('SELECT total_changes() AS n').get().n;
  return { env, worker, signed, owner, run, get, db: home.db, catalog: catalog.db, writes };
}
