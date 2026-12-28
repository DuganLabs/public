import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { registrationDb } from '../../../libs/greenput/test/registration-d1.mjs';
import { createTenantSiteWorker } from '../src/index.js';

// Independent offline proof through the real Worker; no production data,
// services, network access, actual passkeys or household records.
export async function householdFixture(t, { enable = false } = {}) {
  const { db, DB } = d1();
  db.exec(buildSeedSql());
  t.after(() => db.close());
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));
  const business = registrationDb(t, ['051-business-projects']);
  const household = new DatabaseSync(':memory:');
  household.exec(readFileSync(new URL('../../../apps/greenput-platform/workspace/migrations/051-business-projects.sql', import.meta.url), 'utf8'));
  t.after(() => household.close());
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    all: () => ({ results: household.prepare(sql).all(...args) }),
    first: () => household.prepare(sql).get(...args) ?? null,
    run: () => ({ meta: household.prepare(sql).run(...args) }),
  });
  const home = { DB: { prepare: sql => statement(sql) }, db: household };
  const env = { DB, OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: 'owner@example.com,other@example.com',
    GREENPUT_OWNER_ID: 'synthetic-owner', GREENPUT_DB: business.DB };
  if (enable) Object.assign(env, { HOUSEHOLD_APP_ENABLED: 'true', HOUSEHOLD_DB: home.DB });
  const worker = createTenantSiteWorker();
  const signed = async email => OWNER_SESSION_COOKIE + '=' + await signOwnerSession(email, env.OWNER_AUTH_SECRET);
  const owner = await signed('owner@example.com');
  const run = (host, init) => worker.fetch(new Request('https://' + host, init), env);
  const get = (host, cookie = owner) => run(host, { headers: { cookie } });
  return { db, env, signed, owner, home, business, run, get, worker };
}