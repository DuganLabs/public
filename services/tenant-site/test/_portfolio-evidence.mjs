// Local browser evidence only. No credentials, page contents or database rows.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';

export const output = 'dist/audit/portfolio';
export const layouts = [390, 768, 1440].flatMap(width => ['light', 'dark'].map(colorScheme => ({ width, colorScheme })));
export const digest = data => createHash('sha256').update(data).digest('hex');
const read = path => readFileSync(output + '/' + path);
const write = (name, data) => writeFileSync(output + '/' + name, JSON.stringify(data, null, 2) + '\n');

export function validatePortfolio(rows, tenants, image = read, workerSha256) {
  if (workerSha256 !== undefined) assert.match(workerSha256, /^[0-9a-f]{64}$/);
  const expected = new Set(tenants.flatMap(({ slug }) => layouts.map(({ width, colorScheme }) =>
    slug + '/' + width + '-' + colorScheme)));
  assert.equal(expected.size, 66, 'expected eleven tenants in six layouts');
  assert.equal(rows.length, expected.size, 'incomplete portfolio');
  let actions = 0;
  let screenshots = 0;
  for (const row of rows) {
    const { slug, width, colorScheme, shots } = row;
    const key = slug + '/' + width + '-' + colorScheme;
    assert.ok(expected.delete(key), 'unexpected or duplicate layout ' + key);
    assert.equal(row.workerSha256, workerSha256, key + ' journey Worker mismatch');
    assert.deepEqual(row.actions, ['save', 'publish', 'launch', 'save', 'publish', 'rollback', 'pause'], key + ' actions');
    const stages = ['apex', 'confirmed', 'editor', 'preview', 'released', 'restore'];
    assert.deepEqual(shots.map(s => s.stage), stages, key + ' stages');
    for (const shot of shots) {
      const path = key + '/' + shot.stage + '.png';
      const bytes = image(path);
      assert.ok(bytes.length > 0 && digest(bytes) === shot.sha256, 'missing or changed screenshot ' + path);
    }
    actions += row.actions.length;
    screenshots += shots.length;
  }
  return { journeys: rows.length, screenshots, actions };
}

// Invalidate the previous run before opening Chromium. On interruption the
// incomplete marker remains in place even if all old images still exist.
export function startPortfolio(workerSha256) {
  mkdirSync(output, { recursive: true });
  const run = { id: randomUUID(), started: new Date().toISOString(), status: 'incomplete' };
  if (workerSha256 !== undefined) run.workerSha256 = workerSha256;
  write('status.json', run);
  write('report.json', []);
  return run;
}

export function finishPortfolio(run, rows, tenants) {
  const totals = validatePortfolio(rows, tenants, read, run.workerSha256);
  const current = JSON.parse(read('status.json'));
  assert.deepEqual(current, run, 'another portfolio run replaced these results');
  write('report.json', rows);
  write('status.json', { ...run, status: 'complete', finished: new Date().toISOString(),
    reportSha256: digest(read('report.json')), ...totals });
}

export function checkPortfolio(tenants, file = read, expectedWorker) {
  const status = JSON.parse(file('status.json'));
  assert.equal(status.status, 'complete', 'portfolio run is incomplete');
  if (expectedWorker !== undefined) assert.equal(status.workerSha256, expectedWorker, 'expected the selected Worker');
  const report = file('report.json');
  assert.equal(status.reportSha256, digest(report), 'portfolio report changed');
  const totals = validatePortfolio(JSON.parse(report), tenants, file, status.workerSha256);
  for (const [name, total] of Object.entries(totals)) assert.equal(status[name], total, name);
  assert.deepEqual(JSON.parse(file('status.json')), status, 'portfolio changed during verification');
  return totals;
}

if (import.meta.main) console.log('Verified local portfolio', checkPortfolio(loadAllDomainConfigs(), read, process.env.TENANT_WORKER_SHA256));
