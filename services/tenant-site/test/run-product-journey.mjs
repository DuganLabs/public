// Verify a selected, implemented product independently. Never treat a single
// product's six local cases as the complete portfolio; no deployed hosts.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { run } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fingerprint } from './_compiled-worker.mjs';
import { checkProductJourney, checkProductReceipt, checkCompleteJourneys, treasurySite, output } from './_journeys.mjs';

const executable = {
  pendingbusiness: ['treasury-history-browser.mjs','native treasury dashboard and account','TENANT_WORKER_PATH'],
  hipowerinc: ['product-guides-studio-browser.mjs','a separate account request','TENANT_WORKER_PATH'],
  warrendugan: ['project-inquiry-browser.mjs','compiled inquiry and owner review','TEST_COLLECTION_WORKER'],
  warrenmd: ['archive-publication-browser.mjs','actual primary owner reviews synthetic scan','TEST_COLLECTION_WORKER'],
  greenput: ['product-guides-studio-browser.mjs','owner can reach scoped tools','TENANT_WORKER_PATH'],
  t4bs: ['t4bs-player-history-browser.mjs', 'member history appears', 'TEST_HISTORY_WORKER'],
  theduganhouse: ['renewals-browser.mjs', 'owner tracks a date', 'TEST_RENEWAL_WORKER'],
  visitnorthwood: ['editorial-directory-browser.mjs', 'directory search and category', 'TEST_COLLECTION_WORKER'],
  boxsized: ['editorial-review-discovery-browser.mjs', 'generated BoxSized index', 'TEST_COLLECTION_WORKER'],
  basenative: ['product-guides-studio-browser.mjs', 'package tutorials support', 'TENANT_WORKER_PATH'],
  duganlabs: ['product-guides-studio-browser.mjs', 'owner operations separates', 'TENANT_WORKER_PATH'],
};

async function execute(slug) {
  assert.ok(Object.hasOwn(executable, slug), 'Product adapter not yet wired; no full receipt');
  const [file, prefix, workerVariable] = executable[slug];
  mkdirSync(output + '/' + slug, { recursive: true });
  const write = info => writeFileSync(output + '/' + slug + '/check.json', JSON.stringify(info, null, 2) + '\n');
  write({ status: 'incomplete', scope: 'single-product-offline', slug });
  const artifact = fingerprint();
  if (process.env.TENANT_WORKER_SHA256 !== undefined) assert.equal(artifact.sha256, process.env.TENANT_WORKER_SHA256, 'selected Worker changed');
  process.env.TENANT_WORKER_SHA256 = artifact.sha256;
  process.env.TENANT_JOURNEY = slug;
  process.env[workerVariable] = fileURLToPath(new URL('../../../dist/apps/tenant-site-worker/index.js', import.meta.url));
  const upstream = slug==='pendingbusiness'?treasurySite():null;
  if(upstream)process.env.TENANT_TREASURY_FINGERPRINT=JSON.stringify(upstream);
  const rows = [], passed = new Set();
  let summary;
  for await (const { type, data } of run({ files: [fileURLToPath(new URL(file, import.meta.url))], testNamePatterns: [new RegExp('^' + prefix)] })) {
    if (type === 'test:pass' && !data.skip && !data.todo) passed.add(data.name);
    if (type === 'test:fail') console.error(slug, data.name, data.details.error?.message?.split('\n')[0]);
    if (type === 'test:summary' && !data.file) summary = data;
    if (type === 'test:diagnostic' && data.message.startsWith('journey ')) {
      const row = JSON.parse(data.message.slice('journey '.length));
      assert.equal(row.slug, slug);
      rows.push(row);
    }
  }
  assert.ok(summary?.success && [...passed].some(name => name.startsWith(prefix)), slug + ' workflow failed');
  for (const row of rows) assert.ok(passed.has(row.width + '-' + row.colorScheme), slug + ' incomplete workflow');
  const read = path => readFileSync(output + '/' + path);
  const total = checkProductJourney(rows, slug, artifact.sha256, read);
  assert.equal(total, 6);
  assert.deepEqual(fingerprint(), artifact, 'Worker changed during selected product');
  if(upstream)assert.deepEqual(treasurySite(),upstream,'PendingBusiness upstream changed during selected product');
  const receipt = { status: 'passed', scope: 'single-product-offline', slug, ...artifact, total, rows, ...(upstream?{treasurySite:upstream}:{}) };
  checkProductReceipt(receipt, artifact, slug, read);
  write(receipt);
  console.log('Verified partial offline product', slug, total, 'workflows,', total*2, 'page/focus captures:', artifact.sha256);
}

const slug = process.argv[2];
if (slug === '--check-complete') console.log('Verified full offline product journeys', checkCompleteJourneys());
else await execute(slug);
