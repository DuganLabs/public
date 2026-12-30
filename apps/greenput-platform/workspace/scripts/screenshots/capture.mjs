#!/usr/bin/env node
/**
 * Runner for scripts/screenshots/capture.ts.
 *
 * The capture harness imports apps/api's and apps/tenant-site's Worker
 * sources and `@greenput/shared/testing` directly, so it needs TypeScript and
 * the workspace path aliases. Vite's SSR module runner supplies both (it is
 * what vitest uses under the hood), which keeps the harness itself a normal
 * typed file that lint and tsc can see — this wrapper is the only untyped
 * part, and it does nothing but resolve aliases.
 *
 * TZ is pinned to the seed workspace's zone (Rivertown, TX) BEFORE anything
 * else loads: the seed converts its wall-clock job times through SQLite's
 * 'localtime'/'utc' modifiers, which read the process TZ, and the browser
 * context pins the same zone so the 08:00 job is the 08:00 slot on the
 * calendar — a UTC capture put a 9 AM job at 2 AM.
 *
 * Usage is recorded in README.md.
 */
import { createServer } from 'vite';
import { resolve } from 'node:path';
import tsconfig from '../../tsconfig.json' with { type: 'json' };

process.env.TZ = 'America/Chicago';

const root = resolve(import.meta.dirname, '..', '..');
const vite = await createServer({
  configFile: false,
  root,
  appType: 'custom',
  logLevel: 'warn',
  server: { middlewareMode: true, hmr: false },
  resolve: {
    alias: Object.fromEntries(
      Object.entries(tsconfig.compilerOptions.paths)
        .filter(([name]) => !name.includes('*'))
        .map(([name, [file]]) => [name, resolve(root, file)]),
    ),
  },
});

try {
  await vite.ssrLoadModule('/scripts/screenshots/capture.ts');
} finally {
  await vite.close();
}
