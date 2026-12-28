// Compiled public Worker route matrix. No browser, network or live bindings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { compiledWorker, fingerprint } from './_compiled-worker.mjs';
import { d1 } from '../../leads/test/_d1.mjs';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { checkTenantRoutes, verifyTenantRouteReceipt, checkHostReceipt } from './_tenant-routes.mjs';

const directory = new URL('../../../dist/audit/tenant-compiled/', import.meta.url);
const output = new URL('host-routes.json', directory);

test('exact compiled Worker public host and role matrix stays offline', async t => {
  mkdirSync(directory, { recursive: true });
  const write = receipt => writeFileSync(output, JSON.stringify(receipt, null, 2) + '\n');
  write({ status: 'incomplete' });
  const artifact = fingerprint();
  if (process.env.TENANT_WORKER_SHA256 !== undefined) assert.equal(artifact.sha256, process.env.TENANT_WORKER_SHA256, 'selected Worker changed');
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));
  const worker = await compiledWorker(artifact.sha256);
  const { db, DB } = d1();
  t.after(() => db.close());
  db.exec(buildSeedSql());
  db.exec('PRAGMA query_only = ON');
  const routes = await checkTenantRoutes({ workerSha256: artifact.sha256,
    run: (host, init) => worker.fetch(new Request('https://' + host, init), { DB }),
  });
  assert.deepEqual(fingerprint(), artifact, 'Worker changed during public route matrix');
  const receipt = { status: 'passed', ...artifact, routes };
  assert.deepEqual(verifyTenantRouteReceipt(receipt, artifact), { publicHosts: 32, routeChecks: 64, privateRoutePatterns: 13 });
  write(receipt);
  assert.deepEqual(checkHostReceipt(artifact), { publicHosts: 32, routeChecks: 64, privateRoutePatterns: 13 });
});
