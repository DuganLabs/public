import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { marketingAssets, marketingCopyOnly, marketingPublicChecks, verifyMarketingModule } from '../verify-marketing.mjs';
import { runAutomatic } from '../auto-release.mjs';

const workspace = 'apps/greenput-platform/workspace';
const marketing = workspace + '/apps/marketing';
const copy = marketing + '/src/worker/geo/guides.ts';
const evidence = workspace + '/e2e/responsive/marketing-visual.spec.ts-snapshots/guides-320-light-chromium-linux.png';
const source = '1'.repeat(40);
const control = '2'.repeat(40);
const change = '3'.repeat(40);
const blob = '4'.repeat(40);
const archive = 'a'.repeat(64);
const otherDigest = 'f'.repeat(64);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

test('accepts the marketing copy and snapshot diff, holds assets, other targets and unknown inputs', () => {
  assert.equal(marketingCopyOnly([copy, evidence]), true);
  for (const files of [[evidence], [copy, marketing + '/assets/css/gp4.css'],
    [copy, marketing + '/wrangler.toml'], [copy, marketing + '/src/worker/index.ts'],
    [copy, workspace + '/apps/api/src/index.ts'], [copy, workspace + '/apps/platform/src/main.ts']]) {
    assert.equal(marketingCopyOnly(files), false, files.join(', '));
  }
});

test('can reuse an ancestral marketing build after promoter changes but rejects changed build inputs', () => {
  const contents = Buffer.from('original screens');
  const asset = marketing + '/assets/screens/leads.webp';
  const fixture = ({ modified = '', mode = '100644', delta = copy, ancestor = true } = {}) => args => {
    switch (args[0]) {
      case 'rev-parse': return Buffer.from(control + '\n');
      case 'merge-base':
        assert.deepEqual(args, ['merge-base', '--is-ancestor', source, control]);
        if (!ancestor) throw new Error('fixture ancestor mismatch');
        return Buffer.alloc(0);
      case 'log': return Buffer.from(change + '\n');
      case 'diff': return Buffer.from(args.includes('--') ? modified : delta);
      case 'ls-tree': return Buffer.from(`${mode} blob ${blob}\t${asset}\0`);
      case 'cat-file': return contents;
      default: assert.fail(args[0]);
    }
  };
  const [record] = marketingAssets(source, control, fixture());
  assert.equal(record.path, '/screens/leads.webp');
  assert.equal(record.sha256, hash(contents));
  assert.throws(() => marketingAssets(source, control, fixture({ modified: copy })), /build inputs changed/);
  assert.throws(() => marketingAssets(source, control, fixture({ ancestor: false })), /verified main history/);
  assert.throws(() => marketingAssets(source, control, fixture({ delta: asset })), /reviewed copy scope/);
  assert.throws(() => marketingAssets(source, control, fixture({ mode: '120000' })), /Unexpected marketing asset/);
});

test('module must match the selected marketing archive, run, source and digest', () => {
  const bytes = Buffer.from('verified module');
  const sha256 = hash(bytes);
  const options = { source, run: '123', archive, bytes };
  const receipt = { target: 'greenput-marketing', source, run: '123', archive, sha256 };
  assert.equal(verifyMarketingModule({ ...options, receipt }), sha256);
  for (const change of [{ target: 'greenput-api' }, { source: control }, { run: '124' },
    { archive: otherDigest }, { sha256: otherDigest }, { unrelated: true }]) {
    assert.throws(() => verifyMarketingModule({ ...options, receipt: { ...receipt, ...change } }), /receipt mismatch/);
  }
  assert.throws(() => verifyMarketingModule({ ...options, bytes: Buffer.from('changed'), receipt }), /receipt mismatch/);
});

test('public probes use ordinary GETs and reject altered assets, redirects or stale copy', async () => {
  const bytes = Buffer.from('original asset');
  const asset = { path: '/screens/leads.webp', type: /^image\/webp$/, size: bytes.length, sha256: hash(bytes) };
  let wrongAsset = false;
  let stale = false;
  let redirect = false;
  let candidate = false;
  const version = '30b5ba91-d854-4d02-a686-cbbb0c67b2bd';
  const verify = marketingPublicChecks([asset], async (url, req) => {
    const { hostname, pathname } = new URL(url);
    assert.equal(hostname, (candidate ? '30b5ba91-' : '') + 'greenput-marketing.greenput.workers.dev');
    assert.equal(req.method, 'GET');
    assert.equal(req.credentials, 'omit');
    assert.equal(req.redirect, 'error');
    assert.ok(!Object.hasOwn(req.headers, 'Authorization'));
    if (redirect && pathname === '/pricing') return Response.redirect('https://example.com', 302);
    if (pathname === asset.path)
      return new Response(wrongAsset ? Buffer.from('altered asset!') : bytes, { headers: { 'content-type': 'image/webp' } });
    const copy = {
      '/pricing': '<title>Pricing | GreenPut</title><p>Homeowners do not pay a booking deposit.</p>',
      '/guides': '<h1>Guides for homeowners</h1>',
      '/guides/why-ev-charger-quotes-vary': '<h1>Why EV charger quotes vary</h1><p>There is no homeowner booking deposit.</p>',
    };
    return new Response(stale && pathname === '/pricing' ? '<title>Pricing | GreenPut</title>' : copy[pathname],
      { headers: { 'content-type': 'text/html' } });
  });
  assert.equal(await verify('pre'), true);
  assert.equal(await verify('post'), true);
  wrongAsset = true;
  await assert.rejects(verify('pre'), /asset mismatch/);
  candidate = true;
  await assert.rejects(verify('candidate', version), /asset mismatch/);
  wrongAsset = false;
  assert.equal(await verify('candidate', version), true);
  await assert.rejects(verify('candidate', 'unexpected'), /Invalid marketing candidate/);
  candidate = false;
  stale = true;
  await assert.rejects(verify('post'), /copy mismatch/);
  assert.equal(await verify('rollback'), true);
  redirect = true;
  await assert.rejects(verify('pre'), /response mismatch/);
});

test('normal main completion never selects the manual marketing target', async () => {
  const selected = [];
  await runAutomatic({
    context: { source, root: false }, mode: 'production', current: async () => true,
    pin: async target => {
      selected.push(target);
      return { source: change };
    },
    changes: async () => [copy],
    release: async () => assert.fail('Unexpected automatic marketing activation'),
  });
  assert.deepEqual(selected, ['greenput-api', 'greenput-app']);
});
