import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertPreviewVersion, assertPublicStageRollback, stagePublicPreview } from '../stage-public-preview.mjs';
const prior = '11111111-1111-1111-1111-111111111111';
const next = '22222222-2222-2222-2222-222222222222';
const before = '33333333-3333-3333-3333-333333333333';
const after = '44444444-4444-4444-4444-444444444444';
const rollbackId = '55555555-5555-5555-5555-555555555555';
const concurrentId = '66666666-6666-6666-6666-666666666666';
const zone = 'c'.repeat(32);
const db = '5e540ab4-2957-4974-bf54-040af4d9a461';
const expected = [ { name: 'DB', type: 'd1', id: db },
  { name: 'ALLOW_PREVIEW_HOST', type: 'plain_text', text: 'true' },
  { name: 'DEFAULT_PREVIEW_HOST', type: 'plain_text', text: 'greenput.com' } ];
const detail = (id, bindings = expected) => ({ id, resources: { script_runtime: { compatibility_date: '2026-11-01', compatibility_flags: [] }, bindings } });
const options = { previous: prior, source: 'a'.repeat(40), bytes: new Uint8Array([1,2,3]), account: 'b'.repeat(32), token: 'synthetic-only' };
const deployed = (id, version, message) => ({ id, strategy: 'percentage',
  versions: [{ version_id: version, percentage: 100 }], annotations: { 'workers/message': message } });
function harness({ invalidCandidate, invalidExposure, invalidDb, changeBeforeDeploy,
  safePrior = false, failDisplay = false, concurrentAfterDeploy = false, zoneRoute = false, schedule = false } = {}) {
  let uploaded = false;
  const deployments = [deployed(before, prior)];
  const calls = [];
  const fetcher = async (request, init) => {
    const url = new URL(request);
    if (url.hostname === 'gp-tenant-site-staging.greenput.workers.dev') {
      assert.equal(url.href, 'https://gp-tenant-site-staging.greenput.workers.dev/?host=greenput.com');
      assert.equal(init.method, 'GET');
      assert.equal(init.credentials, 'omit');
      assert.equal(init.redirect, 'error');
      assert.equal(init.headers, undefined);
      calls.push(['GET', 'public-display']);
      if (failDisplay && deployments[0].versions[0].version_id === next) {
        if (concurrentAfterDeploy) deployments.unshift(deployed(concurrentId, next));
        return new Response('unavailable', { status: 503 });
      }
      return new Response('preview', { headers: { 'x-greenput-tenant': 'greenput',
        'cache-control': 'no-store', 'content-security-policy': "form-action 'none'" } });
    }
    if (url.pathname === '/client/v4/zones') {
      assert.equal(init.method, 'GET');
      assert.equal(url.searchParams.get('account.id'), options.account);
      return Response.json({ success: true, result: [{ id: zone }], result_info: { total_count: 1 } });
    }
    if (url.pathname === '/client/v4/zones/' + zone + '/workers/routes') {
      assert.equal(init.method, 'GET');
      return Response.json({ success: true, result: zoneRoute ? [{ script: 'gp-tenant-site-staging' }] : [] });
    }
    const path = url.pathname.split('/').pop();
    const script = '/workers/scripts/gp-tenant-site-staging/';
    assert.ok(url.pathname.includes(script) || url.pathname.endsWith('/workers/domains') || url.pathname.endsWith('/d1/database/' + db));
    calls.push([init.method, path]);
    let result;
    if (path === db) result = { uuid: db, name: invalidDb ? 'production' : 'dl-leads-staging' };
    else if (path === 'subdomain') result = { enabled: true, previews_enabled: !!invalidExposure };
    else if (path === 'domains') { assert.equal(url.searchParams.get('service'), 'gp-tenant-site-staging'); result = []; }
    else if (path === 'schedules') result = { schedules: schedule ? [{ cron: '0 * * * *' }] : [] };
    else if (path === 'versions' && init.method === 'GET') result = { items: [{ id: uploaded ? next : prior }] };
    else if (path === 'deployments' && init.method === 'GET') result = {
      deployments: uploaded && changeBeforeDeploy ? [deployed(concurrentId, next)] : deployments,
    };
    else if (path === prior) result = detail(prior, safePrior ? expected
      : [...expected, { name: 'OLD_SECRET', type: 'secret_text' }, { name: 'LEADS', type: 'service' }]);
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
      const candidate = deployments.length === 1;
      const target = candidate ? next : prior;
      const message = candidate ? options.source : 'Rollback ' + options.source;
      assert.deepEqual(JSON.parse(init.body).versions, [{ version_id: target, percentage: 100 }]);
      assert.equal(JSON.parse(init.body).annotations['workers/message'], message);
      const id = candidate ? after : rollbackId;
      deployments.unshift(deployed(id, target, message));
      result = { id };
    } else assert.fail('unexpected metadata request');
    return Response.json({ success: true, result });
  };
  return { fetcher, calls, deployments };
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
test('restores only a proven isolated predecessor and rechecks the anonymous display', async () => {
  const h = harness({ safePrior: true, failDisplay: true });
  await assert.rejects(stagePublicPreview({ ...options, requireRestorable: true, fetcher: h.fetcher }), /isolated version restored and verified/);
  assert.equal(h.deployments[0].versions[0].version_id, prior);
  assert.deepEqual(h.calls.filter(([method]) => method === 'POST'),
    [['POST', 'versions'], ['POST', 'deployments'], ['POST', 'deployments']]);
  assert.equal(h.calls.filter(([, path]) => path === 'public-display').length, 3);
  const rejected = { ...detail(next), annotations: { 'workers/message': options.source } };
  assert.doesNotThrow(() => assertPublicStageRollback(h.deployments, prior, next, rejected));
  assert.throws(() => assertPublicStageRollback(h.deployments.slice(0, 2), prior, next, rejected));
  assert.throws(() => assertPublicStageRollback(h.deployments, prior, next, detail(next)));
});
test('retained staging requires a safe rollback pin and an unattached, unscheduled Worker before any upload', async () => {
  for (const scenario of [{}, { safePrior: true, zoneRoute: true }, { safePrior: true, schedule: true }]) {
    const h = harness(scenario);
    await assert.rejects(stagePublicPreview({ ...options, requireRestorable: true, fetcher: h.fetcher }));
    assert.equal(h.calls.some(([method]) => method === 'POST'), false);
  }
  const h = harness({ safePrior: true });
  const result = await stagePublicPreview({ ...options, requireRestorable: true, fetcher: h.fetcher });
  assert.equal(result.version, next);
  assert.equal(h.calls.filter(([, path]) => path === 'public-display').length, 2);
});
test('does not restore the inherited bootstrap version or overwrite a concurrent deployment', async () => {
  for (const scenario of [{ failDisplay: true }, { safePrior: true, failDisplay: true, concurrentAfterDeploy: true }]) {
    const h = harness(scenario);
    await assert.rejects(stagePublicPreview({ ...options, fetcher: h.fetcher }));
    assert.equal(h.calls.filter(([method, path]) => method === 'POST' && path === 'deployments').length, 1);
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
