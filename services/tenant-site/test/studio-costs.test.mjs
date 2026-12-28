import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './_studio-fixture.mjs';
import { exampleCosts } from './_studio-costs.mjs';
import { TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { studioCosts } from '../src/studio-costs.js';
import { prepareCostSnapshots, readProjectCosts } from '../../../libs/usage/src/cost-read.js';

const host = 'admin.duganlabs.com/operations/costs';
const project = 'admin.greenput.com/costs';

test('portfolio keeps recorded shares when the site catalog is partial, empty or unavailable', async () => {
  const { source, reads } = exampleCosts();
  const sites = Object.values(TENANT_EXPERIENCES).map(({ siteId, domain }) => ({
    mark: siteId, title: domain, href: 'https://admin.' + domain + '/',
  }));
  const partial = sites.filter(site => site.mark !== 't4bs');
  const mismatched = [...partial, { mark: 't4bs', href: 'https://admin.greenput.com/' }];
  for (const [catalog, expectedLinks, message] of [
    [partial, 10, '10 of 11 project links'],
    [mismatched, 10, '10 of 11 project links'],
    [[], 0, '0 of 11 project links'],
    [null, 0, 'Site catalog unavailable'],
    [sites, 11, '11 of 11 project links'],
  ]) {
    const { content, sidebar } = await studioCosts(source, { sites: catalog });
    assert.ok(sidebar.s.includes(message));
    assert.match(content.s, /\$103\.05/);
    assert.match(content.s, /2 of 11/);
    const rows = sidebar.s.match(/<li\b[^>]*>.*?<\/li>/gs);
    assert.equal(rows.length, 11);
    assert.equal(rows.filter(row => row.includes('<a ')).length, expectedLinks);
    const t4bs = rows.find(row => row.includes('t4bs.com'));
    assert.match(t4bs, /\$87\.33/);
    if (catalog === sites) assert.match(t4bs, /href="https:\/\/admin\.t4bs\.com\/costs"/);
    else {
      assert.match(t4bs, /Link unavailable/);
      assert.doesNotMatch(t4bs, /<a\b|<button\b|tabindex=|role="link"/);
    }
    if (catalog) assert.doesNotMatch(sidebar.s, /Site catalog unavailable/);
  }
  assert.deepEqual(reads, Array(5).fill('cost-centers/v1/portfolio'));
});

test('portfolio, site and merchant use the same 35-day age from the UTC coverage date', async t => {
  const { ledger, source } = exampleCosts();
  const cutoff = Date.parse(ledger.asOf) + 35 * 86400000;
  let now = cutoff;
  t.mock.method(Date, 'now', () => now);
  const records = prepareCostSnapshots(ledger, {
    capturedAt: new Date(cutoff - 1000).toISOString(), workspaces: ['greenput', 't4bs'],
  });
  const merchant = { getWithMetadata: key => records.get(key) };
  for (const [time, stale] of [[cutoff, false], [cutoff + 1, true]]) {
    now = time;
    for (const scope of [{ sites: [] }, { tenant: TENANT_EXPERIENCES.greenput }]) {
      const { content } = await studioCosts(source, scope);
      assert.ok(content.s.includes('Through ' + ledger.asOf));
      assert.equal(content.s.includes('Stale'), stale);
    }
    assert.equal((await readProjectCosts(merchant, 'greenput')).stale, stale);
  }
});

test('studio and each project read only their authorized cost snapshots', async t => {
  const { env, get, db, signed, run, owner } = await fixture();
  t.after(() => db.close());
  const { source, reads, records } = exampleCosts();
  assert.equal((await get(host)).status, 404);
  env.STUDIO_USAGE = source;
  const writes = () => db.prepare('SELECT total_changes() AS n').get().n;
  const before = writes();
  for (const path of [project, host]) {
    assert.equal((await get(path, '')).status, 303);
    assert.ok([403, 404].includes((await get(path, await signed('other@example.com'))).status));
    assert.equal((await get(path + '?project=t4bs')).status, 404);
    assert.equal((await run(path, { method: 'POST', headers: { cookie: owner } })).status, 405);
  }
  assert.equal((await get('admin.greenput.com/operations/costs')).status, 404);
  assert.deepEqual(reads, []);
  const studio = await get(host);
  assert.equal(studio.status, 200);
  assert.match(studio.headers.get('cache-control'), /no-store/);
  const body = await studio.text();
  assert.match(body, /\$103\.05/);
  assert.match(body, /\$8\.85/);
  assert.match(body, /721 minutes/);
  assert.match(body, /\$18\.99 per year/);
  assert.doesNotMatch(body, /withheld-source|<script|<form/);
  assert.deepEqual(reads, ['cost-centers/v1/portfolio']);
  for (const { domain, siteId } of Object.values(TENANT_EXPERIENCES)) {
    const path = 'admin.' + domain + '/costs';
    assert.ok(body.includes('https://' + path), domain);
    const response = await get(path);
    assert.equal(response.status, 200, domain);
    assert.match(response.headers.get('cache-control'), /no-store/);
    const page = await response.text();
    assert.equal(reads.at(-1), 'cost-centers/v1/project/' + siteId);
    assert.doesNotMatch(page, /withheld-source|\$103\.05|\$8\.85|721 minutes|\$18\.99|<script|<form/);
    if (siteId === 'greenput') {
      assert.match(page, /\$6\.87/);
      assert.match(page, /\$0\.83/);
      assert.match(page, /\$6\.90 per month/);
      assert.match(page, /Metered share/);
      assert.doesNotMatch(page, /\$87\.33/);
    } else if (siteId !== 't4bs') assert.match(page, /Unknown/);
  }
  assert.match(await (await get('admin.duganlabs.com/operations')).text(), /href="\/operations\/costs"/);
  assert.match(await (await get(project)).text(), /href="https:\/\/private\.greenput\.com\/pm"/);
  records.set('cost-centers/v1/project/greenput', records.get('cost-centers/v1/project/t4bs'));
  const invalid = await (await get(project)).text();
  assert.match(invalid, /No verified cost snapshot/);
  assert.doesNotMatch(invalid, /\$87\.33/);
  assert.equal(writes(), before);
});
