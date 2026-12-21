import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseZoneRoutes, transferRoutes } from '../transfer-routes.mjs';

const SAMPLE_TOML = `
name = "gp-tenant-site"
main = "src/index.js"
routes = [
  { pattern = "hipowerinc.com", custom_domain = true },
  { pattern = "duganlabs.com/*", zone_name = "duganlabs.com" },
  # comment line should be ignored
  { pattern = "private.pendingbusiness.com/owner/*", zone_name = "pendingbusiness.com" }, # inline comment
]

[env.staging]
name = "gp-tenant-site-staging"
routes = [
  { pattern = "staging.example.com/*", zone_name = "example.com" },
]
`;

function withTempToml(toml, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'transfer-routes-'));
  const configPath = join(dir, 'wrangler.toml');
  writeFileSync(configPath, toml, 'utf8');
  return Promise.resolve()
    .then(() => fn(configPath))
    .finally(() => rmSync(dir, { recursive: true, force: true }));
}

function makeMockFetch({ zones = {}, routesByZone = {}, puts = [] } = {}) {
  return async (urlStr, init = {}) => {
    const url = new URL(urlStr);
    const method = (init.method ?? 'GET').toUpperCase();
    if (method === 'GET' && url.pathname === '/client/v4/zones') {
      const name = url.searchParams.get('name');
      const id = zones[name];
      return new Response(JSON.stringify({ success: true, result: id ? [{ id, name }] : [] }), { status: 200 });
    }
    const listMatch = /^\/client\/v4\/zones\/([^/]+)\/workers\/routes$/.exec(url.pathname);
    if (method === 'GET' && listMatch) {
      return new Response(JSON.stringify({ success: true, result: routesByZone[listMatch[1]] ?? [] }), { status: 200 });
    }
    const putMatch = /^\/client\/v4\/zones\/([^/]+)\/workers\/routes\/([^/]+)$/.exec(url.pathname);
    if (method === 'PUT' && putMatch) {
      const body = JSON.parse(init.body);
      puts.push({ zoneId: putMatch[1], routeId: putMatch[2], body });
      return new Response(JSON.stringify({ success: true, result: { id: putMatch[2], ...body } }), { status: 200 });
    }
    return new Response(JSON.stringify({ success: false, errors: [{ code: 404, message: 'unexpected' }] }), { status: 404 });
  };
}

describe('tools/deploy/transfer-routes.mjs', () => {
  it('parseZoneRoutes extracts top-level name and zone_name routes only', () => {
    const parsed = parseZoneRoutes(SAMPLE_TOML);
    assert.equal(parsed.targetScript, 'gp-tenant-site');
    assert.deepEqual(parsed.routes, [
      { pattern: 'duganlabs.com/*', zoneName: 'duganlabs.com' },
      { pattern: 'private.pendingbusiness.com/owner/*', zoneName: 'pendingbusiness.com' },
    ]);
  });

  it('atomically PUTs allowlisted routes, skips alreadyAssigned and missing', async () => {
    const toml = `
name = "gp-tenant-site"
routes = [
  { pattern = "duganlabs.com/*", zone_name = "duganlabs.com" },
  { pattern = "www.duganlabs.com/*", zone_name = "duganlabs.com" },
  { pattern = "private.duganlabs.com/*", zone_name = "duganlabs.com" },
]
`;
    const puts = [];
    const fetchImpl = makeMockFetch({
      zones: { 'duganlabs.com': 'zone-dl' },
      routesByZone: {
        'zone-dl': [
          { id: 'r1', pattern: 'duganlabs.com/*', script: 'dl-duganlabs' },
          { id: 'r2', pattern: 'www.duganlabs.com/*', script: 'gp-tenant-site' },
        ],
      },
      puts,
    });
    const logs = [];
    await withTempToml(toml, async (configPath) => {
      const res = await transferRoutes({
        configPath,
        allowFrom: ['dl-duganlabs'],
        token: 'tok-test',
        fetchImpl,
        log: (m) => logs.push(m),
      });
      assert.equal(res.transferred.length, 1);
      assert.equal(res.alreadyAssigned.length, 1);
      assert.equal(res.missing.length, 1);
      assert.deepEqual(puts, [
        { zoneId: 'zone-dl', routeId: 'r1', body: { pattern: 'duganlabs.com/*', script: 'gp-tenant-site' } },
      ]);
      assert.deepEqual(logs, ['transferred duganlabs.com/* (dl-duganlabs -> gp-tenant-site)']);
    });
  });

  it('fails closed when a route belongs to a non-allowlisted Worker', async () => {
    const toml = `
name = "gp-tenant-site"
routes = [
  { pattern = "private.pendingbusiness.com/*", zone_name = "pendingbusiness.com" },
]
`;
    const puts = [];
    const fetchImpl = makeMockFetch({
      zones: { 'pendingbusiness.com': 'zone-pb' },
      routesByZone: {
        'zone-pb': [
          { id: 'r9', pattern: 'private.pendingbusiness.com/*', script: 'pending-business' },
        ],
      },
      puts,
    });
    await withTempToml(toml, async (configPath) => {
      await assert.rejects(
        () => transferRoutes({
          configPath,
          allowFrom: ['dl-pendingbusiness'],
          token: 'tok-test',
          fetchImpl,
        }),
        /Refusing to reassign route private\.pendingbusiness\.com\/\*: currently assigned to "pending-business"/,
      );
      assert.equal(puts.length, 0);
    });
  });
});
