// Use the already built entry, even when the fixture is loaded inside verify-public.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const artifact = new URL('../../../dist/apps/tenant-site-worker/index.js', import.meta.url);
export function fingerprint() {
  const bytes = readFileSync(artifact);
  return { sha256: createHash('sha256').update(bytes).digest('hex'), uncompressedBytes: bytes.length };
}

export async function compiledWorker(expected) {
  assert.match(expected, /^[0-9a-f]{64}$/);
  assert.equal(fingerprint().sha256, expected, 'Unexpected tenant Worker before import');
  const { default: worker } = await import(artifact.href);
  assert.equal(typeof worker.fetch, 'function');
  assert.equal(fingerprint().sha256, expected, 'Tenant Worker changed during import');
  return worker;
}
