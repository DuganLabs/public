#!/usr/bin/env node
// Read-only output; network access and provider credentials are out of scope.
import { readFileSync } from 'node:fs';
import { buildFactoryInventory } from '../../libs/greenput/src/factory-inventory.js';

try {
  const args = process.argv.slice(2);
  if (args.length && !(args.length === 2 && args[0] === '--snapshot' && args[1])) {
    throw new TypeError('usage: node tools/deploy/factory-inventory.mjs [--snapshot normalized-observations.json]');
  }
  const observations = args.length ? JSON.parse(readFileSync(args[1], 'utf8')) : [];
  process.stdout.write(JSON.stringify(buildFactoryInventory({ observations }), null, 2) + '\n');
} catch (error) {
  // The input is operator-local; do not print paths, snapshot data or payloads.
  const message = error instanceof TypeError ? error.message : 'unable to read or parse snapshot';
  process.stderr.write('Factory inventory: ' + message + '\n');
  process.exitCode = 1;
}
