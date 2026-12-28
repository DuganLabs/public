// Pin one locally built Worker across the existing browser suite. The portfolio
// receipt attests only the compiled publishing matrix, not deployment or the
// supplemental signup/reflow cases. No credentials or remote preview are used.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { fingerprint } from './_compiled-worker.mjs';
import { checkPortfolio } from './_portfolio-evidence.mjs';
import { checkHostReceipt } from './_tenant-routes.mjs';

const suites = ['tenant-host-matrix.mjs', 'signup-browser.mjs', 'portfolio-browser.mjs', 'signin-reflow-browser.mjs'];
const execute = (file, sha256) => {
  const result = spawnSync(process.execPath, ['--test', fileURLToPath(new URL(file, import.meta.url))], {
    stdio: 'inherit', env: { ...process.env, TENANT_WORKER_SHA256: sha256 },
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${file} did not complete successfully`);
};

export function verifySelectedPortfolio({ readFingerprint = fingerprint, run = execute,
  verify = sha256 => checkPortfolio(loadAllDomainConfigs(), undefined, sha256),
  verifyHosts = checkHostReceipt,
  expected = process.env.TENANT_WORKER_SHA256 } = {}) {
  const artifact = readFingerprint();
  assert.match(artifact.sha256, /^[a-f0-9]{64}$/);
  assert.ok(Number.isSafeInteger(artifact.uncompressedBytes) && artifact.uncompressedBytes > 0);
  if (expected !== undefined) assert.equal(artifact.sha256, expected, 'Unexpected selected Worker');
  let routes;
  for (const file of suites) {
    assert.deepEqual(readFingerprint(), artifact, 'Selected Worker changed before ' + file);
    run(file, artifact.sha256);
    assert.deepEqual(readFingerprint(), artifact, 'Selected Worker changed after ' + file);
    if (file === 'tenant-host-matrix.mjs') {
      routes = verifyHosts(artifact);
      assert.deepEqual(routes, { publicHosts: 32, routeChecks: 64, privateRoutePatterns: 13 });
    }
  }
  assert.deepEqual(verifyHosts(artifact), routes, 'Public route receipt changed during browser checks');
  const totals = verify(artifact.sha256);
  assert.deepEqual(totals, { journeys: 66, screenshots: 396, actions: 462 });
  assert.deepEqual(readFingerprint(), artifact, 'Selected Worker changed during receipt verification');
  return { ...artifact, ...totals, ...routes };
}

if (import.meta.main) console.log('Verified local compiled publishing portfolio', verifySelectedPortfolio());
