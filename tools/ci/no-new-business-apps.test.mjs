import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ALLOWED_APPS, checkAppDirs } from './no-new-business-apps.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');
const SCRIPT = join(HERE, 'no-new-business-apps.mjs');

test('checkAppDirs passes on ALLOWED_APPS', () => {
  const res = checkAppDirs(ALLOWED_APPS);
  assert.equal(res.ok, true);
  assert.deepEqual(res.violations, []);
});

test('checkAppDirs fails on unknown apps/acme-plumbing directory', () => {
  const res = checkAppDirs([...ALLOWED_APPS, 'acme-plumbing']);
  assert.equal(res.ok, false);
  assert.equal(res.violations.length, 1);
  assert.match(
    res.violations[0],
    /FAIL \[no-new-business-apps\] apps\/acme-plumbing: new apps\/<business> folders are forbidden by ADR 0012/,
  );
});

test('no-new-business-apps CLI exits 0 on current repo', () => {
  const out = execFileSync(process.execPath, [SCRIPT], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.match(out, /^no-new-business-apps: ok \(\d+ tracked apps\/ directories, all allowlisted\)/);
});
