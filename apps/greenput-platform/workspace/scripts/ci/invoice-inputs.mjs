import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// The shared invoice renderer's external BaseNative input is outside the
// nested Nx workspace. Put its bytes into the renderer's production hash so
// its consumers' existing ^production inputs also see changes.
const standalone = new URL(
  '../../../../../libs/basenative/src/standalone-document.js',
  import.meta.url,
);

export function invoiceInputs(read = readFileSync) {
  return createHash('sha256').update(read(standalone)).digest('hex');
}

if (import.meta.main) console.log(invoiceInputs());
