import assert from 'node:assert/strict';
import { d1 } from '../../leads/test/_d1.mjs';
import { registrationDb } from '../../../libs/greenput/test/registration-d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { createTenantSiteWorker } from '../src/index.js';

export const issuer = 'account.greenput.com';
export const developerPath = issuer + '/join/basenative';

export async function setupEnrollment(t, migrations = []) {
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));
  const worker = createTenantSiteWorker();
  const { db, DB } = d1();
  db.exec(buildSeedSql());
  const env = { DB, OWNER_AUTH_SECRET: crypto.randomUUID(), OWNER_EMAILS: 'owner@example.com,other@example.com',
    GREENPUT_OWNER_ID: 'synthetic-owner' };
  const signed = async email => OWNER_SESSION_COOKIE + '=' + await signOwnerSession(email, env.OWNER_AUTH_SECRET);
  const owner = await signed('owner@example.com');
  const run = (url, init) => worker.fetch(new Request('https://' + url, init), env);
  const get = (url, cookie = owner) => run(url, { headers: { cookie } });
  t.after(() => db.close());
  const portal = registrationDb(t, ['053-tenant-handoffs', ...migrations]);
  const player = portal.account('player');
  const admin = portal.account('manager');
  portal.assign('t4bs', admin.subject, 'admin');
  env.GREENPUT_DB = portal.DB;
  env.GREENPUT_SESSIONS = portal.SESSIONS;
  env.INVITATION_KEY = crypto.randomUUID();
  env.GREENPUT_HANDOFF_KEY = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  async function open(path, auth = player.cookie) {
    const response = await get(path, auth);
    const csrf = response.headers.get('set-cookie')?.split(';')[0];
    const body = await response.text();
    const cookie = auth + '; ' + csrf;
    const token = body.match(/name="csrf" value="([^"]+)"/)?.[1];
    const submit = (command, input = {}, headers = {}) => run(path, {
      method: 'POST', headers: { cookie, origin: 'https://' + path.split('/')[0], ...headers },
      body: new URLSearchParams({ csrf: token, command, ...input }),
    });
    return { submit, body, response };
  }

  return { db, env, run, get, signed, owner, portal, player, admin, open };
}
