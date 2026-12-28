import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertPreviewVersion, stagePublicPreview } from '../stage-public-preview.mjs';
const prior = '11111111-1111-1111-1111-111111111111';
const next = '22222222-2222-2222-2222-222222222222';
const before = '33333333-3333-3333-3333-333333333333';
const after = '44444444-4444-4444-4444-444444444444';
const db = '5e540ab4-2957-4974-bf54-040af4d9a461';
const expected = [ { name: 'DB', type: 'd1', id: db },
  { name: 'ALLOW_PREVIEW_HOST', type: 'plain_text', text: 'true' },
  { name: 'DEFAULT_PREVIEW_HOST', type: 'plain_text', text: 'greenput.com' } ];
const detail = (id, bindings = expected) => ({ id, resources: { script_runtime: { compatibility_date: '2026-11-01', compatibility_flags: [] }, bindings } });
const options = { previous: prior, source: 'a'.repeat(40), bytes: new Uint8Array([1,2,3]), account: 'b'.repeat(32), token: 'synthetic-only' };
function harness({ invalidCandidate, invalidExposure, invalidDb, changeBeforeDeploy } = {}) {
  let uploaded = false, deployed = false;
  const calls = [];
  const fetcher = async (request, init) => {
    const url = new URL(request);
    const path = url.pathname.split('/').pop();
    const script = '/workers/scripts/gp-tenant-site-staging/';
    assert.ok(url.pathname.includes(script) || url.pathname.endsWith('/workers/domains') || url.pathname.endsWith('/d1/database/' + db));
    calls.push([init.method, path]);
    let result;
    if (path === db) result = { uuid: db, name: invalidDb ? 'production' : 'dl-leads-staging' };
    else if (path === 'subdomain') result = { enabled: true, previews_enabled: !!invalidExposure };
    else if (path === 'domains') { assert.equal(url.searchParams.get('service'), 'gp-tenant-site-staging'); result = []; }
    else if (path === 'versions' && init.method === 'GET') result = { items: [{ id: uploaded ? next : prior }] };
    else if (path === 'deployments' && init.method === 'GET') result = { deployments: [{ id: deployed ? after : before, strategy: 'percentage', versions: [{ version_id: deployed || uploaded && changeBeforeDeploy ? next : prior, percentage: 100 }] }] };
    else if (path === prior) result = detail(prior, [...expected, { name: 'OLD_SECRET', type: 'secret_text' }, { name: 'LEADS', type: 'service' }]);
    else if (path === 'versions' && init.method === 'POST') {
      assert.equal(url.searchParams.get('bindings_inherit'), 'strict');
      const metadata = JSON.parse(init.body.get('metadata'));
      assert.deepEqual(metadata.keep_bindings, []);
      assert.deepEqual(metadata.bindings, expected.map(b => b.type === 'd1' ? { name: b.name, type: b.type, database_id: db } : b));
      assert.ok(!JSON.stringify(metadata).includes('synthetic-only'));
      assert.equal(init.body.get('index.js').size, 3);
      uploaded = true; result = { id: next };
    } else if (path === next) result = detail(next, invalidCandidate ? [...expected, { name: 'INHERITED', type: 'secret_text' }] : expected);
    else if (path === 'deployments' && init.method === 'POST') {
      assert.deepEqual(JSON.parse(init.body).versions, [{ version_id: next, percentage: 100 }]);
      deployed = true; result = { id: after };
    } else assert.fail('unexpected metadata request');
    return Response.json({ success: true, result });
  };
  return { fetcher, calls };
}
test('explicit clean candidate replaces unsafe staged version without inheriting or deleting anything', async () => {
  const h = harness();
  const result = await stagePublicPreview({ ...options, fetcher: h.fetcher });
  assert.equal(result.previous, prior); assert.equal(result.version, next); assert.equal(result.deployment, after);
  assert.deepEqual(h.calls.filter(([method]) => method !== 'GET'), [['POST','versions'],['POST','deployments']]);
});
test('unexpected candidate, exposure, D1, or concurrent serving change blocks selection', async () => {
  for (const scenario of [{ invalidCandidate: true }, { invalidExposure: true }, { invalidDb: true }, { changeBeforeDeploy: true }]) {
    const h = harness(scenario);
    await assert.rejects(stagePublicPreview({ ...options, fetcher: h.fetcher }));
    assert.ok(!h.calls.some(([method, path]) => method === 'POST' && path === 'deployments'));
  }
});
test('candidate inspection rejects duplicate, inherited, wrong D1, and runtime changes', () => {
  for (const invalid of [detail(next, [expected[0], expected[0], expected[2]]), detail(next, [{ ...expected[0], id: prior }, ...expected.slice(1)]), detail(next, [...expected, { name: 'EMAIL', type: 'send_email' }]), { ...detail(next), id: prior }]) {
    assert.throws(() => assertPreviewVersion(invalid, next));
  }
});
test('reviewed stage path returns before generic deploy, and workflow does not pass runtime credentials', () => {
  const cli = readFileSync(new URL('../deploy.sh', import.meta.url), 'utf8');
  assert.match(cli, /if \[\[ "\$app" == "tenant-site-worker" && "\$stage" == "staging" \]\]; then[\s\S]*?node tools\/deploy\/stage-public-preview.mjs\s+exit 0\s+fi\s+WR=/);
  const flow = readFileSync(new URL('../../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const step = flow.split('- name: Deploy isolated public projection')[1].split('- name: Install Doppler CLI')[0];
  assert.match(step, /PUBLIC_STAGE_PREVIOUS/); assert.doesNotMatch(step, /DOPPLER|OWNER_|MAIL_|TURNSTILE|IP_SALT/);
  assert.match(flow, /- name: Install Doppler CLI\s+if: matrix.app != 'tenant-site-worker'/);
});
