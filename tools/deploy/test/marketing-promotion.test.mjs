import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { marketingAssets, marketingCopyOnly, marketingPublicChecks, marketingRelease, verifyMarketingModule } from '../verify-marketing.mjs';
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
  assert.deepEqual(marketingRelease(source, control, undefined, fixture()), { before: [record], after: [record] });
  assert.throws(() => marketingAssets(source, control, fixture({ modified: copy })), /build inputs changed/);
  assert.throws(() => marketingAssets(source, control, fixture({ ancestor: false })), /verified main history/);
  assert.throws(() => marketingAssets(source, control, fixture({ delta: asset })), /reviewed copy scope/);
  assert.throws(() => marketingAssets(source, control, fixture({ mode: '120000' })), /Unexpected marketing asset/);
});

test('pins the reviewed asset tree and its previous version while allowing only unchanged build inputs', () => {
  const reviewed = 'cea4cf594284f7df1c2231f69299478ae4824482';
  const source = '0357fa00d81f974bc2fd14aa03e6f7d3c02caffb';
  const baseline = 'df04b18a21a5e7cb8001cc537e5f863904cc426c';
  const previousSource = '8f891f0bc23729308e6a7253ae40dede3930107a';
  const previousVersion = '30b5ba91-d854-4d02-a686-cbbb0c67b2bd';
  const tree = '04f03e93aea740134a0fa0e83cc8d8cfe2fea1ab';
  const fresh = marketing + '/assets/screens/jobs.webp';
  const former = marketing + '/assets/screens/scheduling.webp';
  const freshBytes = Buffer.from('current Jobs screen');
  const formerBytes = Buffer.from('previous Schedule screen');
  const oldBlob = '5'.repeat(40);
  const fixture = ({ actualTree = tree, parent = previousSource, drift = false,
    mode = '100644', changes = '', afterBaseline = true } = {}) => args => {
    switch (args[0]) {
      case 'rev-parse':
        if (args[1] === 'HEAD') return Buffer.from(control);
        if (args[1] === reviewed + '^') return Buffer.from(parent);
        if (args[1] === source + '^{tree}') return Buffer.from(drift ? blob : 'a344819aa936a585b2f52b4f772273c08240f13b');
        assert.equal(args[1], source + ':' + marketing);
        return Buffer.from(actualTree);
      case 'merge-base':
        assert.equal(args[3], control);
        assert.ok([source, baseline].includes(args[2]));
        if (args[2] === baseline && !afterBaseline) throw new Error('Missing verified control baseline');
        return Buffer.alloc(0);
      case 'diff':
        assert.deepEqual(args.slice(0, 6), ['diff', '--name-only', '-z', baseline, control, '--']);
        assert.ok(args.includes(':(exclude)' + workspace + '/apps/api/src'));
        assert.ok(args.includes(':(exclude)' + workspace + '/apps/platform/src'));
        assert.ok(args.includes(workspace) && args.includes('libs') && args.includes('pnpm-lock.yaml'));
        return Buffer.from(changes);
      case 'log': return Buffer.from(reviewed);
      case 'ls-tree':
        assert.ok(args[2] === previousSource || args[2] === source);
        return args[2] === previousSource
          ? Buffer.from('100644 blob ' + oldBlob + '\t' + former + '\0')
          : Buffer.from(mode + ' blob ' + blob + '\t' + fresh + '\0');
      case 'cat-file':
        assert.ok(args[2] === oldBlob || args[2] === blob);
        return args[2] === oldBlob ? formerBytes : freshBytes;
      default: assert.fail(args[0]);
    }
  };
  const release = marketingRelease(source, control, previousVersion, fixture());
  assert.deepEqual(release.files, [{ path: '/screens/jobs.webp', bytes: freshBytes, sha256: hash(freshBytes) }]);
  assert.deepEqual(release.after, [{ path: '/screens/jobs.webp', type: /^image\/webp\b/i, size: freshBytes.length, sha256: hash(freshBytes) }]);
  assert.deepEqual(release.before, [{ path: '/screens/scheduling.webp', type: /^image\/webp\b/i, size: formerBytes.length, sha256: hash(formerBytes) }]);
  assert.throws(() => marketingRelease(source, control, 'different', fixture()), /Unverified rollback version/);
  for (const changes of [copy, marketing + '/wrangler.toml', 'libs/basenative/src/icon-reference.js', workspace + '/pnpm-lock.yaml']) {
    assert.throws(() => marketingRelease(source, control, previousVersion, fixture({ changes })), /build inputs changed/);
  }
  assert.throws(() => marketingRelease(source, control, previousVersion, fixture({ afterBaseline: false })), /verified main history/);

  for (const failure of [{ actualTree: blob }, { parent: source }, { drift: true }])
    assert.throws(() => marketingRelease(source, control, previousVersion, fixture(failure)), /differs from the reviewed build/);
  assert.throws(() => marketingRelease(source, control, previousVersion, fixture({ mode: '120000' })), /Unexpected marketing asset/);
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

test('the pinned release rejects a different successful run or self-consistent archive receipt', () => {
  const source = '0357fa00d81f974bc2fd14aa03e6f7d3c02caffb';
  const run = '52838779554';
  const archive = '1c225e036cf391cb0a698fa8e4d48af48cb7c667230b366b78055e8e2cd0421c';
  const bytes = Buffer.from('synthetic module');
  const verify = (run, archive) => verifyMarketingModule({
    source, run, archive, bytes,
    receipt: { target: 'greenput-marketing', source, run, archive, sha256: hash(bytes) },
  });
  assert.equal(verify(run, archive), hash(bytes));
  assert.throws(() => verify(run, otherDigest), /differs from the reviewed release/);
  assert.throws(() => verify('123', archive), /differs from the reviewed release/);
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
      '/guides/why-ev-charger-quotes-vary': '<h1>Why EV charger quotes vary</h1><a href="/guides/homeowner-pricing">Pricing</a>',
      '/guides/homeowner-pricing': '<h1>What an install costs</h1><p>There is no homeowner booking deposit.</p>',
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

test('asset promotion uses the appropriate inventory and verifies current image references only on the new version', async () => {
  const oldAsset = { path: '/screens/scheduling.webp', bytes: Buffer.from('previous asset') };
  const newAsset = { path: '/screens/jobs.webp', bytes: Buffer.from('current asset') };
  const probe = ({ path, bytes }) => ({ path, type: /^image\/webp$/, size: bytes.length, sha256: hash(bytes) });
  const version = '30b5ba91-d854-4d02-a686-cbbb0c67b2bd';
  let serving = oldAsset;
  let references = false;
  let brokenHome = false;
  const routes = {
    '/pricing': '<title>Pricing | GreenPut</title><p>Homeowners do not pay a booking deposit.</p>',
    '/guides': '<h1>Guides for homeowners</h1>',
    '/guides/why-ev-charger-quotes-vary': '<h1>Why EV charger quotes vary</h1><a href="/guides/homeowner-pricing">Pricing</a>',
    '/guides/homeowner-pricing': '<h1>What an install costs</h1><p>There is no homeowner booking deposit.</p>',
  };
  const verify = marketingPublicChecks([probe(newAsset)], async (url) => {
    const { pathname } = new URL(url);
    if (pathname.startsWith('/screens/')) {
      assert.equal(pathname, serving.path);
      return new Response(serving.bytes, { headers: { 'content-type': 'image/webp' } });
    }
    const page = {
      ...routes,
      '/': '<h1 id="home-s1-title">Home</h1>' +
        (references && !brokenHome ? '<img src="/screens/jobs.webp">' : ''),
      '/features': '<h1 id="features-s1-title">Features</h1>' +
        (references ? '<img src="/screens/today.webp"><img src="/screens/customer-portal.webp"><img src="/screens/signup-confirmation.webp">' : ''),
    };
    assert.ok(page[pathname], pathname);
    return new Response(page[pathname], { headers: { 'content-type': 'text/html' } });
  }, [probe(oldAsset)]);

  assert.equal(await verify('pre'), true);
  assert.equal(await verify('rollback'), true);
  serving = newAsset;
  await assert.rejects(verify('candidate', version), /screenshot reference mismatch/);
  references = true;
  assert.equal(await verify('candidate', version), true);
  assert.equal(await verify('post'), true);
  brokenHome = true;
  await assert.rejects(verify('post'), /screenshot reference mismatch/);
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
