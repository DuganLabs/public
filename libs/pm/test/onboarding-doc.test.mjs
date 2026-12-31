import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Preserve the T60 historical migration checklist under the ADR 0012 owner journey.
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

test('new businesses start in Sites and the scaffold appears only under historical migration', () => {
  const firstFence = doc.indexOf('```');
  assert.ok(firstFence > 0, 'doc has a code block');
  assert.match(doc.slice(firstFence, firstFence + 80), /node tools\/scripts\/new-app\.mjs example\.com/);
  const legacy = doc.indexOf('\n## Historical application migration only');
  assert.ok(legacy > 0 && legacy < firstFence);
  const intro = doc.slice(0, legacy);
  assert.ok(intro.includes('https://app.greenput.com/settings?tab=sites'));
  assert.ok(intro.includes('../architecture/greenput-sites-editor.md'));
  assert.doesNotMatch(intro, /new-app\.mjs/);
  assert.match(doc.slice(legacy, firstFence), /frozen for new businesses under ADR 0012/);
  assert.match(agents, /scaffold is frozen for new GreenPut businesses/);
  for (const flag of ['--checklist', '--preflight']) assert.ok(doc.includes(flag), flag + ' is documented');
});

test('onboarding doc lists every live step with the owner new-app --checklist prints', () => {
  const steps = checklist();
  assert.equal(steps.length, 8);
  const rows = doc.split(/\r?\n/).filter((l) => /^\| \d+ \|/.test(l));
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
  assert.equal(row('libs/coming-soon/'), undefined, 'the retired libs/coming-soon shim has no map row');
  assert.ok(row('libs/basenative/') && row('libs/greenput/'), 'basenative and greenput library rows exist');
});
