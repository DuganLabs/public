import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import { createAccessPublishingAuthorizer } from '@duganlabs/greenput/publishing';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { d1 } from '../../leads/test/_d1.mjs';
import { createTenantSiteWorker } from '../src/index.js';

function fixture(tenantId = 1, siblingId = 2) {
  const subject = crypto.randomUUID();
  const team = `fixture-${crypto.randomUUID()}.cloudflareaccess.com`;
  const issuer = 'https://' + team;
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const key = { ...publicKey.export({ format: 'jwk' }), kid: 'fixture-key' };
  const box = { tenantId, siteId: 'boxsized', ownerHost: 'private.boxsized.com', apexHost: 'boxsized.com' };
  const other = { tenantId: siblingId, siteId: 'hipowerinc', ownerHost: 'private.hipowerinc.com', apexHost: 'hipowerinc.com' };
  const boxOrigin = 'https://' + box.ownerHost;
  const otherOrigin = 'https://' + other.ownerHost;
  const directory = 'https://admin.greenput.com';
  const applications = [boxOrigin, otherOrigin, directory].map(origin => ({
    origin, audience: createHash('sha256').update('fixture:' + origin).digest('hex'),
  }));
  const [boxApp, otherApp, directoryApp] = applications;
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = (now + 60) * 1000;
  const grants = new Map([[boxOrigin, box], [otherOrigin, other], [directory, box]].map(([origin, target]) => [origin, [{
    ...target, issuer, subject, origin, audience: applications.find(app => app.origin === origin).audience,
    capability: 'site:publish', reviewed: true, revokedAt: null, role: 'editor', expiresAt,
  }]]));
  const queries = [];
  const build = (apps = applications) => createAccessPublishingAuthorizer({ team, applications: apps,
    readGrants: async scope => {
      queries.push(scope);
      return grants.get(scope.origin);
    },
    fetchImpl: async (url, options) => {
      assert.equal(url, issuer + '/cdn-cgi/access/certs');
      assert.deepEqual(options, { redirect: 'error' });
      return Response.json({ keys: [key] });
    },
  });
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = (app, overrides = {}) => {
    const input = encode({ alg: 'RS256', kid: key.kid }) + '.' + encode({
      iss: issuer, aud: [app.audience], type: 'app', sub: subject, email: 'editor@example.com',
      nbf: now - 1, exp: now + 300, ...overrides,
    });
    return input + '.' + sign('sha256', Buffer.from(input), privateKey).toString('base64url');
  };
  return { box, other, boxApp, otherApp, directoryApp, build, token, grants, now, queries, expiresAt, subject };
}

const request = (app, token, method = 'GET') => new Request(app.origin + '/publish', {
  method, headers: token ? { 'cf-access-jwt-assertion': token } : {},
});

test('requires one current Access application token and one exact reviewed publishing grant', async () => {
  const { box, other, boxApp, otherApp, directoryApp, build, token, grants, now, queries, expiresAt, subject } = fixture();
  assert.throws(() => build([boxApp, { ...otherApp, audience: boxApp.audience }]), /Invalid publishing application/);
  assert.throws(() => build([boxApp, boxApp]), /Invalid publishing application/);
  const authorize = build();
  const valid = token(boxApp);
  const validRequest = request(boxApp, valid);
  assert.equal((await authorize(validRequest, box)).expiresAt, expiresAt);
  assert.equal((await authorize(request(otherApp, token(otherApp)), other)).siteId, other.siteId);
  assert.equal((await authorize(request(directoryApp, token(directoryApp)), box)).subject, subject);
  assert.equal(await authorize(request(directoryApp, token(directoryApp), 'POST'), box), null);
  assert.deepEqual(Object.keys(queries[0]).sort(),
    ['apexHost', 'audience', 'capability', 'issuer', 'origin', 'ownerHost', 'siteId', 'subject', 'tenantId']);
  assert.equal(await authorize(validRequest, other), null);
  assert.equal(await authorize(request(otherApp, valid), other), null);
  assert.equal(await authorize(request(boxApp), box), null);

  for (const claims of [
    { aud: [boxApp.audience, otherApp.audience] }, { exp: now - 1 }, { nbf: now + 300 },
    { type: 'org' }, { sub: '' }, { iss: 'https://sibling.cloudflareaccess.com' },
  ]) assert.equal(await authorize(request(boxApp, token(boxApp, claims)), box), null);
  assert.equal(await authorize(request(boxApp, token(boxApp, { sub: crypto.randomUUID() })), box), null);
  const [header, , signature] = valid.split('.');
  const forged = [header, token(boxApp, { exp: now + 600 }).split('.')[1], signature].join('.');
  assert.equal(await authorize(request(boxApp, forged), box), null);

  const [grant] = grants.get(boxApp.origin);
  for (const rows of [[], [grant, grant], [{ ...grant, reviewed: false }], [{ ...grant, revokedAt: now * 1000 }],
    [{ ...grant, expiresAt: now * 1000 }], [{ ...grant, role: 'admin' }], [{ ...grant, capability: 'game:play' }],
    [{ ...grant, origin: otherApp.origin }], [{ ...grant, tenantId: other.tenantId }]]) {
    grants.set(boxApp.origin, rows);
    assert.equal(await authorize(validRequest, box), null);
  }
});

test('worker uses the isolated adapter and rechecks a withdrawn grant without changing other owner surfaces', async t => {
  const { db, DB } = d1();
  t.after(() => db.close());
  db.exec(buildSeedSql());
  const id = slug => db.prepare('SELECT id FROM tenants WHERE slug=?').get(slug).id;
  const { boxApp, otherApp, directoryApp, build, token, grants } = fixture(id('boxsized'), id('hipowerinc'));
  const worker = createTenantSiteWorker({ authorizePublishing: build() });
  const env = { DB };
  const boxSession = token(boxApp);
  assert.equal((await worker.fetch(request(boxApp, boxSession), env)).status, 200);
  assert.equal((await worker.fetch(request(otherApp, token(otherApp)), env)).status, 200);
  assert.equal((await worker.fetch(request(otherApp, boxSession), env)).status, 403);
  const login = await worker.fetch(new Request(boxApp.origin + '/', {
    headers: { 'cf-access-jwt-assertion': boxSession },
  }), env);
  assert.equal(login.status, 403);
  const directory = await worker.fetch(new Request(directoryApp.origin + '/workspaces', {
    headers: { 'cf-access-jwt-assertion': token(directoryApp) },
  }), { ...env, STUDIO_OPERATIONS_ENABLED: 'true', GREENPUT_OWNER_ID: 'fixture-owner' });
  assert.equal(directory.status, 303);
  assert.equal(directory.headers.get('location'), '/login');
  grants.delete(boxApp.origin);
  assert.equal((await worker.fetch(request(boxApp, boxSession), env)).status, 403);
});
