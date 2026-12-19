#!/usr/bin/env node
/**
 * Legacy script retained as a no-op check.
 *
 * `libs/shared/design/src/platform-sheet.ts` is now maintained directly in-repo
 * using canonical unprefixed BaseNative tokens (ADR 0011 §2.2); the legacy
 * `@basenative/platform` npm package has been removed.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..', '..');
const sheetPath = resolve(root, 'libs/shared/design/src/platform-sheet.ts');
const content = readFileSync(sheetPath, 'utf8');
if (/--bn-[a-z0-9-]+:/i.test(content)) {
  console.error('platform-sheet.ts contains retired --bn-* declarations');
  process.exit(1);
}
if (/#[0-9a-fA-F]{3,8}\b/.test(content)) {
  console.error('platform-sheet.ts contains raw hex colour literals');
  process.exit(1);
}
console.log('platform-sheet.ts verified:', content.length, 'bytes (canonical tokens, zero --bn-*, zero raw hex)');
