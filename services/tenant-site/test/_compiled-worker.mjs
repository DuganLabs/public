// Use the already built entry, even when the fixture is loaded inside verify-public.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const artifacts = {
  'tenant-site-worker': new URL('../../../dist/apps/tenant-site-worker/index.js', import.meta.url),
  leads: new URL('../../../dist/apps/leads/index.js', import.meta.url),
};
export function fingerprint(project = 'tenant-site-worker') {
  const artifact = artifacts[project];
  assert.ok(artifact, 'Unknown compiled Worker');
  const bytes = readFileSync(artifact);
  return { sha256: createHash('sha256').update(bytes).digest('hex'), uncompressedBytes: bytes.length };
}

export async function compiledWorker(expected, project = 'tenant-site-worker') {
  assert.match(expected, /^[0-9a-f]{64}$/);
  assert.equal(fingerprint(project).sha256, expected, 'Unexpected ' + project + ' Worker before import');
  const { default: worker } = await import(artifacts[project].href);
  assert.equal(typeof worker.fetch, 'function');
  assert.equal(fingerprint(project).sha256, expected, project + ' Worker changed during import');
  return worker;
}
