import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseProtectedWorkerNames, retireWorkers } from '../retire-workers.mjs';

const SAMPLE_TOML = `
name = "gp-tenant-site"
main = "src/index.js"

[vars]
name = "not-a-worker-name"

[env.staging]
name = "gp-tenant-site-staging"

[env.staging.vars]
name = "also-not-a-worker-name"
`;

function withTempToml(toml, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'retire-workers-'));
  const configPath = join(dir, 'wrangler.toml');
  writeFileSync(configPath, toml, 'utf8');
  return Promise.resolve()
    .then(() => fn(configPath))
    .finally(() => rmSync(dir, { recursive: true, force: true }));
}

function makeMockFetch({
  scripts = [],
  domains = [],
  zones = [],
  routesByZone = {},
  settingsByScript = {},
  pages = [],
  deletes = [],
} = {}) {
  return async (urlStr, init = {}) => {
    const url = new URL(urlStr);
    const method = (init.method ?? 'GET').toUpperCase();
    const ok = (result, result_info) =>
      new Response(JSON.stringify({ success: true, result, ...(result_info ? { result_info } : {}) }), { status: 200 });

    if (method === 'GET' && url.pathname === '/client/v4/accounts/acct-1/workers/scripts') {
      return ok(scripts.map((id) => ({ id })), { total_pages: 1 });
    }
    if (method === 'GET' && url.pathname === '/client/v4/accounts/acct-1/workers/domains') {
      return ok(domains);
    }
    if (method === 'GET' && url.pathname === '/client/v4/zones') {
      return ok(zones, { total_pages: 1 });
    }
    const routesMatch = /^\/client\/v4\/zones\/([^/]+)\/workers\/routes$/.exec(url.pathname);
    if (method === 'GET' && routesMatch) {
      return ok(routesByZone[routesMatch[1]] ?? []);
    }
    const settingsMatch = /^\/client\/v4\/accounts\/acct-1\/workers\/scripts\/([^/]+)\/settings$/.exec(url.pathname);
    if (method === 'GET' && settingsMatch) {
      const name = decodeURIComponent(settingsMatch[1]);
      if (settingsByScript[name] === null) {
        return new Response(JSON.stringify({ success: false, errors: [{ code: 500, message: 'boom' }] }), { status: 500 });
      }
      return ok({ bindings: settingsByScript[name] ?? [] });
    }
    if (method === 'GET' && url.pathname === '/client/v4/accounts/acct-1/pages/projects') {
      return ok(pages, { total_pages: 1 });
    }
    const delMatch = /^\/client\/v4\/accounts\/acct-1\/workers\/scripts\/([^/]+)$/.exec(url.pathname);
    if (method === 'DELETE' && delMatch) {
      assert.equal(url.searchParams.has('force'), false, 'must never pass ?force=true');
      const name = decodeURIComponent(delMatch[1]);
      deletes.push(name);
      return ok({ id: name });
    }
    return new Response(JSON.stringify({ success: false, errors: [{ code: 404, message: `unexpected ${method} ${url.pathname}` }] }), { status: 404 });
  };
}

describe('tools/deploy/retire-workers.mjs', () => {
  it('parseProtectedWorkerNames extracts top-level and env.* Worker names only', () => {
    const names = [...parseProtectedWorkerNames(SAMPLE_TOML)].sort();
    assert.deepEqual(names, ['gp-tenant-site', 'gp-tenant-site-staging']);
  });

  it('deletes present retired scripts, skips alreadyDeleted, and skips checks when all gone', async () => {
    const deletes = [];
    const logs = [];
    await withTempToml(SAMPLE_TOML, async (configPath) => {
      const res = await retireWorkers({
        configPath,
        scripts: ['dl-boxsized', 'dl-warrenmd', 'dl-boxsized'],
        accountId: 'acct-1',
        token: 'tok-test',
        fetchImpl: makeMockFetch({
          scripts: ['gp-tenant-site', 'dl-boxsized'],
          zones: [{ id: 'z1', name: 'boxsized.com' }],
          routesByZone: { z1: [{ pattern: 'boxsized.com/*', script: 'gp-tenant-site' }] },
          deletes,
        }),
        log: (m) => logs.push(m),
      });
      assert.deepEqual(res, { deleted: ['dl-boxsized'], alreadyDeleted: ['dl-warrenmd'] });
      assert.deepEqual(deletes, ['dl-boxsized']);
      assert.deepEqual(logs, ['already deleted dl-warrenmd', 'deleted retired worker dl-boxsized']);

      const emptyDeletes = [];
      const res2 = await retireWorkers({
        configPath,
        scripts: ['dl-boxsized'],
        accountId: 'acct-1',
        token: 'tok-test',
        fetchImpl: makeMockFetch({ scripts: ['gp-tenant-site'], deletes: emptyDeletes }),
        log: () => {},
      });
      assert.deepEqual(res2, { deleted: [], alreadyDeleted: ['dl-boxsized'] });
      assert.deepEqual(emptyDeletes, []);
    });
  });

  it('refuses fail-closed when scripts includes top-level or staging target Worker name', async () => {
    const deletes = [];
    await withTempToml(SAMPLE_TOML, async (configPath) => {
      for (const bad of ['gp-tenant-site', 'gp-tenant-site-staging']) {
        await assert.rejects(
          () => retireWorkers({
            configPath,
            scripts: [bad],
            accountId: 'acct-1',
            token: 'tok-test',
            fetchImpl: makeMockFetch({ scripts: [bad], deletes }),
          }),
          /protected target Worker/,
        );
      }
      assert.deepEqual(deletes, []);
    });
  });

  it('refuses fail-closed when a retired script has an attached Custom Domain', async () => {
    const deletes = [];
    await withTempToml(SAMPLE_TOML, async (configPath) => {
      await assert.rejects(
        () => retireWorkers({
          configPath,
          scripts: ['dl-boxsized'],
          accountId: 'acct-1',
          token: 'tok-test',
          fetchImpl: makeMockFetch({
            scripts: ['gp-tenant-site', 'dl-boxsized'],
            domains: [{ hostname: 'boxsized.com', service: 'dl-boxsized' }],
            deletes,
          }),
        }),
        /Custom Domains: boxsized\.com -> dl-boxsized/,
      );
      assert.deepEqual(deletes, []);
    });
  });

  it('refuses fail-closed when a retired script has an attached zone route', async () => {
    const deletes = [];
    await withTempToml(SAMPLE_TOML, async (configPath) => {
      await assert.rejects(
        () => retireWorkers({
          configPath,
          scripts: ['dl-duganlabs'],
          accountId: 'acct-1',
          token: 'tok-test',
          fetchImpl: makeMockFetch({
            scripts: ['gp-tenant-site', 'dl-duganlabs'],
            zones: [{ id: 'z-dl', name: 'duganlabs.com' }],
            routesByZone: { 'z-dl': [{ pattern: 'duganlabs.com/*', script: 'dl-duganlabs' }] },
            deletes,
          }),
        }),
        /zone routes: duganlabs\.com: duganlabs\.com\/\* -> dl-duganlabs/,
      );
      assert.deepEqual(deletes, []);
    });
  });

  it('refuses fail-closed when an active Worker or Pages project binds a retired script', async () => {
    const deletes = [];
    await withTempToml(SAMPLE_TOML, async (configPath) => {
      await assert.rejects(
        () => retireWorkers({
          configPath,
          scripts: ['dl-pendingbusiness'],
          accountId: 'acct-1',
          token: 'tok-test',
          fetchImpl: makeMockFetch({
            scripts: ['gp-tenant-site', 'pending-business', 'dl-pendingbusiness'],
            settingsByScript: {
              'pending-business': [{ type: 'service', name: 'OWNER', service: 'dl-pendingbusiness' }],
            },
            deletes,
          }),
        }),
        /active Worker service bindings: pending-business\.OWNER -> dl-pendingbusiness/,
      );

      await assert.rejects(
        () => retireWorkers({
          configPath,
          scripts: ['dl-t4bs'],
          accountId: 'acct-1',
          token: 'tok-test',
          fetchImpl: makeMockFetch({
            scripts: ['gp-tenant-site', 'dl-t4bs'],
            pages: [{
              name: 't4bs',
              deployment_configs: {
                production: { services: { OWNER: { service: 'dl-t4bs' } } },
              },
            }],
            deletes,
          }),
        }),
        /Pages service bindings: pages\/t4bs\[production\]\.OWNER -> dl-t4bs/,
      );
      assert.deepEqual(deletes, []);
    });
  });
});
