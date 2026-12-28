// Resolve the configured route inventory, but execute only an injected local
// Worker. Do not use this receipt as evidence of remote routing or deployment.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { unstable_readConfig as readConfig } from 'wrangler';
import { baseSecurityHeaders, htmlHeaders } from '../../../libs/basenative/src/headers.js';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';

const config = fileURLToPath(new URL('../wrangler.toml', import.meta.url));
const redirectPath = '/privacy?view=1';

export function expectedTenantRoutes(workerSha256) {
  assert.match(workerSha256 ?? '', /^[a-f0-9]{64}$/, 'compiled Worker digest required');
  const { routes } = readConfig({ config }, { hideWarnings: true });
  const patterns = routes.map(route => route.pattern);
  const privatePatterns = patterns.filter(pattern => pattern.startsWith('private.')).sort();
  const publicPatterns = patterns.filter(pattern => !pattern.startsWith('private.')).map(pattern => pattern.replace(/\/\*$/, ''));
  const hosts = [], held = [], rows = [];
  for (const { slug, domain, hostnames, valid } of loadAllDomainConfigs()) {
    assert.ok(valid, 'Invalid tenant seed ' + slug);
    for (const { hostname, role } of hostnames) {
      if (role === 'private_owner') {
        held.push(hostname);
        const actual = privatePatterns.filter(pattern => pattern.split('/')[0] === hostname);
        if (['t4bs', 'pendingbusiness'].includes(slug)) {
          assert.deepEqual(actual, [hostname + '/owner', hostname + '/owner/*']);
        } else {
          assert.equal(actual.length, 1);
          assert.ok(actual[0] === hostname || actual[0] === hostname + '/*');
        }
        continue;
      }
      assert.ok(['public_apex', 'public_www', 'subdomain'].includes(role));
      assert.ok(!hostname.startsWith('private.'), 'Private host in public inventory');
      hosts.push(hostname);
      const apex = role === 'public_apex';
      for (const method of ['GET', 'HEAD']) {
        rows.push({ workerSha256, slug, hostname, role, method, path: apex ? '/' : redirectPath,
          ...(apex ? { status: 200, csp: method === 'GET' ? 'nonce-and-fonts' : 'script-free-head-and-fonts' }
            : { status: 301, location: 'https://' + domain + redirectPath }),
          body: apex && method === 'GET' ? 'document' : 'empty',
        });
      }
    }
  }
  assert.equal(new Set(hosts).size, 32);
  assert.deepEqual(publicPatterns.sort(), hosts.sort());
  assert.equal(new Set(privatePatterns).size, 13);
  assert.deepEqual([...new Set(privatePatterns.map(p => p.split('/')[0]))].sort(), held.sort());
  assert.equal(patterns.length, 45);
  return { scope: 'offline-compiled-public', workerSha256, publicHosts: hosts.length, checks: rows.length, privatePatterns, rows };
}

// Reconstruct the entire ordered matrix for this checkout. Never store private
// records, bodies, raw headers, nonces, credentials or arbitrary redirects.
export function verifyTenantRoutes(report, expectedSha256) {
  assert.ok(isDeepStrictEqual(report, expectedTenantRoutes(expectedSha256)), 'Public route receipt does not match the selected Worker and routes');
  return report;
}

export async function checkTenantRoutes({ run, workerSha256 }) {
  assert.equal(typeof run, 'function', 'An offline tenant fixture is required');
  const report = expectedTenantRoutes(workerSha256);
  for (const row of report.rows) {
    const { hostname, method, path, status, slug, location } = row;
    const label = method + ' ' + hostname;
    const response = await run(hostname + path, { method, redirect: 'manual', credentials: 'omit' });
    const headers = response.headers;
    assert.ok(!response.redirected && response.status === status, label + ' unexpected status or followed redirect');
    assert.equal(headers.get('x-greenput-tenant'), slug, label + ' wrong tenant');
    assert.ok(!headers.has('set-cookie'), label + ' unexpected cookie');
    assert.equal(headers.get('location'), location ?? null, label + ' wrong redirect');
    for (const [name, value] of Object.entries(baseSecurityHeaders())) assert.equal(headers.get(name), value, label + ' ' + name);
    const body = await response.text();
    if (row.body === 'empty') assert.ok(!body, label + ' unexpected body');
    if (location) continue;
    assert.match(headers.get('content-type') ?? '', /^text\/html\b/i, label + ' expected HTML');
    const policy = headers.get('content-security-policy');
    const nonce = policy?.match(/style-src 'nonce-([A-Za-z0-9+/_=-]+)'/)?.[1];
    assert.ok(nonce && policy === htmlHeaders(nonce, { allowFonts: true, allowScript: method === 'GET' })['content-security-policy'], label + ' unexpected public CSP');
    assert.ok(policy.includes("default-src 'none'") && policy.includes("frame-ancestors 'none'") && !policy.includes('unsafe-inline'), label + ' policy changed');
    if (method === 'GET') {
      assert.ok(body.includes('<main') && body.includes('<footer') && body.includes('data-bn="appearance"'), label + ' missing public frame or appearance control');
      const scripts = [...body.matchAll(/<script\b[^>]*>/g)].map(match => match[0]);
      const styles = [...body.matchAll(/<style\b[^>]*>/g)].map(match => match[0]);
      assert.ok(scripts.length && styles.length && [...scripts, ...styles].every(tag => tag.includes('nonce="' + nonce + '"')), label + ' unmatched CSP nonce');
    }
  }
  return report;
}

const validArtifact = artifact => {
  assert.match(artifact?.sha256 ?? '', /^[a-f0-9]{64}$/, 'compiled Worker digest required');
  assert.ok(Number.isSafeInteger(artifact.uncompressedBytes) && artifact.uncompressedBytes > 0, 'compiled byte count required');
};

export function verifyTenantRouteReceipt(receipt, artifact) {
  validArtifact(artifact);
  assert.equal(receipt?.status, 'passed', 'public route receipt is incomplete');
  assert.equal(receipt.sha256, artifact.sha256, 'public route Worker digest mismatch');
  assert.equal(receipt.uncompressedBytes, artifact.uncompressedBytes, 'public route Worker byte count mismatch');
  assert.deepEqual(Object.keys(receipt).sort(), ['routes', 'sha256', 'status', 'uncompressedBytes']);
  const routes = verifyTenantRoutes(receipt.routes, artifact.sha256);
  return { publicHosts: routes.publicHosts, routeChecks: routes.checks, privateRoutePatterns: routes.privatePatterns.length };
}

export function checkHostReceipt(artifact, read = () => JSON.parse(readFileSync(new URL('../../../dist/audit/tenant-compiled/host-routes.json', import.meta.url), 'utf8'))) {
  return verifyTenantRouteReceipt(read(), artifact);
}
