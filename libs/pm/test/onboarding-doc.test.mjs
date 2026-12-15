import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// duganlabs T60 (brief F34): the onboarding doc leads with new-app and lists the live steps new-app prints,
// and the AGENTS.md map matches main (createTenant tenants; libs/coming-soon is a shim until P6).
const repo = fileURLToPath(new URL('../../..', import.meta.url));
const doc = readFileSync(join(repo, 'docs/greenput/onboarding-micro-site.md'), 'utf8');
const agents = readFileSync(join(repo, 'AGENTS.md'), 'utf8');

function checklist() {
  const cwd = mkdtempSync(join(tmpdir(), 'onboarding-doc-'));
  try {
    const r = spawnSync(process.execPath, [join(repo, 'tools/scripts/new-app.mjs'), 'example.com', '--checklist'], { cwd, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    return [...r.stdout.matchAll(/^\s+(\d+)\. .* \[owner: (.+)\]$/gm)].map((m) => ({ n: Number(m[1]), owner: m[2] }));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

test('onboarding doc opens with the new-app command, before any other section', () => {
  const firstFence = doc.indexOf('```');
  assert.ok(firstFence > 0, 'doc has a code block');
  assert.match(doc.slice(firstFence, firstFence + 80), /node tools\/scripts\/new-app\.mjs example\.com/);
  assert.ok(firstFence < doc.indexOf('\n## '), 'the command comes before the first section heading');
  assert.match(doc, /AGENTS\.md[^\n]*New micro-site \(GreenPut tenant\)/);
  for (const flag of ['--checklist', '--preflight']) assert.ok(doc.includes(flag), flag + ' is documented');
});

test('onboarding doc lists every live step with the owner new-app --checklist prints', () => {
  const steps = checklist();
  assert.equal(steps.length, 8);
  const rows = doc.split('\n').filter((l) => /^\| \d+ \|/.test(l));
  assert.equal(rows.length, steps.length, 'one table row per live step');
  for (const s of steps) {
    const row = rows.find((l) => l.startsWith('| ' + s.n + ' |'));
    assert.ok(row, 'row for step ' + s.n);
    assert.ok(row.endsWith('| ' + s.owner + ' |'), 'step ' + s.n + ' owner is "' + s.owner + '"');
  }
});

test('AGENTS.md map rows match main', () => {
  const row = (p) => agents.split('\n').find((l) => l.startsWith('| `' + p + '`'));
  assert.match(row('apps/<domain>/'), /createTenant/);
  assert.doesNotMatch(row('apps/<domain>/'), /coming-soon kit/);
  assert.match(row('libs/coming-soon/'), /[Ss]him/);
  assert.match(row('libs/coming-soon/'), /T62/);
  assert.doesNotMatch(row('libs/coming-soon/'), /removed|deleted already/i);
  assert.ok(row('libs/basenative/') && row('libs/greenput/'), 'basenative and greenput library rows exist');
});
