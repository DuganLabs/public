import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAllDomainConfigs } from '../../../tools/greenput/seed-all-domains.mjs';
import { checkPortfolio, digest, validatePortfolio } from './_portfolio-evidence.mjs';

const tenants = loadAllDomainConfigs();
const totals = { journeys: 66, screenshots: 396, actions: 462 };
const image = path => Buffer.from(path);

function sample() {
  const rows = [];
  for (const { slug } of tenants) for (const width of [390, 768, 1440]) for (const colorScheme of ['light', 'dark']) {
    const stages = ['apex', 'confirmed', 'editor', 'preview', 'released', 'restore'];
    const actions = ['save', 'publish', 'launch', 'save', 'publish', 'rollback', 'pause'];
    const path = slug + '/' + width + '-' + colorScheme + '/';
    rows.push({ slug, width, colorScheme, actions,
      shots: stages.map(stage => ({ stage, sha256: digest(image(path + stage + '.png')) })) });
  }
  return rows;
}

test('the portfolio requires each site, theme, width, action sequence and matching screenshot', () => {
  const valid = sample();
  assert.deepEqual(validatePortfolio(valid, tenants, image), totals);
  assert.throws(() => validatePortfolio(valid.slice(1), tenants, image), /incomplete portfolio/);
  assert.throws(() => validatePortfolio(valid.with(0, valid[1]), tenants, image), /duplicate layout/);
  assert.throws(() => validatePortfolio(valid, tenants, () => Buffer.of(1)), /changed screenshot/);
  assert.throws(() => validatePortfolio(valid, tenants, () => Buffer.alloc(0)), /missing/);
  const actions = sample();
  actions.find(r => r.width === 390 && r.colorScheme === 'dark').actions = ['save'];
  assert.throws(() => validatePortfolio(actions, tenants, image), /actions/);
  const shots = sample();
  shots.find(r => r.slug === 'theduganhouse').shots.pop();
  assert.throws(() => validatePortfolio(shots, tenants, image), /stages/);
});

test('a previously successful portfolio cannot verify a partial run or a changed report', () => {
  const bytes = Buffer.from(JSON.stringify(sample()));
  const status = { status: 'complete', reportSha256: digest(bytes), ...totals };
  const read = path => path === 'status.json' ? JSON.stringify(status) : path === 'report.json' ? bytes : image(path);
  assert.deepEqual(checkPortfolio(tenants, read), totals);
  status.status = 'incomplete';
  assert.throws(() => checkPortfolio(tenants, read), /incomplete/);
  status.status = 'complete';
  status.actions = 0;
  assert.throws(() => checkPortfolio(tenants, read), /actions/);
  bytes[0]++;
  assert.throws(() => checkPortfolio(tenants, read), /report changed/);
});

test('compiled evidence requires the same selected Worker in every journey and the receipt', () => {
  const rows = sample();
  const expected = digest('selected worker');
  const different = digest('other worker');
  const status = { status: 'complete', ...totals };
  let bytes;
  const save = () => {
    bytes = Buffer.from(JSON.stringify(rows));
    status.reportSha256 = digest(bytes);
  };
  const read = path => path === 'status.json' ? JSON.stringify(status) : path === 'report.json' ? bytes : image(path);
  save();
  assert.throws(() => checkPortfolio(tenants, read, expected), /selected Worker/);
  status.workerSha256 = expected;
  assert.throws(() => checkPortfolio(tenants, read, expected), /journey Worker/);
  for (const row of rows) row.workerSha256 = expected;
  save();
  assert.deepEqual(checkPortfolio(tenants, read, expected), totals);
  assert.throws(() => checkPortfolio(tenants, read, different), /selected Worker/);
  rows.at(-1).workerSha256 = different;
  save();
  assert.throws(() => checkPortfolio(tenants, read, expected), /journey Worker/);
  delete status.workerSha256;
  assert.throws(() => checkPortfolio(tenants, read), /journey Worker/);
});
