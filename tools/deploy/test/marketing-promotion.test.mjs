import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { marketingAssets, marketingCopyOnly, marketingPublicChecks, marketingRelease, marketingReleaseFromServing, verifyMarketingModule } from '../verify-marketing.mjs';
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

test('brand release is bound to the serving source, exact asset delta and canonical mark', async () => {
  const serving = '9'.repeat(40);
  const worker = marketing + '/src/worker/';
  const brand = workspace + '/libs/shared/design/src/brand.generated.ts';
  const inherited = workspace + '/libs/shared/design/src/platform.ts';
  const css = marketing + '/assets/css/gp4.css';
  const screen = marketing + '/assets/screens/scheduling-week.webp';
  const untouched = marketing + '/assets/screens/jobs.webp';
  const pathData = 'M0 0H1V1Z';
  const put = (revision, file) => revision + ':' + file;
  const image = marker => {
    const png = Buffer.alloc(34, marker);
    Buffer.from('89504e470d0a1a0a', 'hex').copy(png);
    png.write('IHDR', 12);
    png.writeUInt32BE(1200, 16);
    png.writeUInt32BE(630, 20);
    return png;
  };
  const bytes = marker => {
    const webp = Buffer.alloc(32, marker);
    webp.write('RIFF');
    webp.writeUInt32LE(24, 4);
    webp.write('WEBP', 8);
    return webp;
  };
  const old = new Map([[css, Buffer.from('old css')], [screen, bytes(1)], [untouched, bytes(4)]]);
  const next = new Map([[css, Buffer.from('reviewed CTA')], [screen, bytes(2)], [untouched, bytes(4)]]);
  const diff = [['A', brand], ['M', worker + 'gp4-shell.ts'], ['M', worker + 'gp4-sprite.ts'],
    ['M', worker + 'og-images-1.ts'], ['M', worker + 'index.ts'], ['M', css], ['M', screen], ['M', inherited]];
  const fixture = ({ changes = diff, active = true, changedInherited = false,
    generated = pathData, updates = next, sameImages = false, routeCode = '' } = {}) => {
    const objects = new Map();
    return args => {
      const [command, a, b, c, d] = args;
      if (command === 'rev-parse') {
        if (a === 'HEAD') return Buffer.from(source);
        assert.ok(a.endsWith(':' + inherited));
        return Buffer.from(changedInherited && a.startsWith(source) ? otherDigest : blob);
      }
      if (command === 'merge-base') {
        assert.equal(a, '--is-ancestor');
        if (b === serving) {
          assert.equal(c, source);
          if (!active) throw new Error('not the verified predecessor');
        } else assert.equal(b, source);
        return Buffer.alloc(0);
      }
      if (command === 'log') return Buffer.from(source);
      if (command === 'diff') {
        if (a === '--name-only') return Buffer.alloc(0);
        assert.deepEqual([a,b,c,d,args[5]], ['--name-status','--no-renames','-z',serving,source]);
        return Buffer.from(changes.flat().join('\0') + '\0');
      }
      if (command === 'ls-tree') {
        assert.equal(a, '-rz');
        return Buffer.from([...(b === serving ? old : updates)].map(([path, content]) => {
          const key = hash(content).slice(0, 40);
          objects.set(key, content);
          return '100644 blob ' + key + '\t' + path + '\0';
        }).join(''));
      }
      if (command === 'cat-file') return objects.get(b);
      if (command === 'show') {
        if (a === put(source, 'libs/basenative/src/marks/greenput.js')) return Buffer.from('body: `<path d="' + pathData + '"/>`');
        if (a === put(source, brand)) return Buffer.from(generated);
        if (a === put(serving, worker + 'index.ts')) return Buffer.from("title: 'Greenput for AI Assistants', description: 'Mock example'");
        if (a === put(source, worker + 'index.ts')) return Buffer.from("title: 'GreenPut for AI Assistants', description: 'Planned flow'" + routeCode);
        if (a === put(serving, worker + 'gp4-shell.ts')) return Buffer.from('<use href="#i-leaf"/>');
        if (/og-images-1\.ts$/.test(a)) {
          const marker = a.startsWith(serving) || sameImages ? 1 : 2;
          return Buffer.from(['home','features'].map(slug => "  " + slug + ": { alt: 'GreenPut', base64: '" + image(marker).toString('base64') + "', },").join('\n'));
        }
        if (/og-images-[2-6]\.ts$/.test(a)) return Buffer.from('unchanged images');
      }
      assert.fail(args.join(' '));
    };
  };
  const evaluate = (options, prior = serving) => marketingReleaseFromServing(source, source, prior, fixture(options));
  const result = evaluate();
  assert.deepEqual(result.files.map(file => file.path), ['/css/gp4.css', '/screens/scheduling-week.webp', '/screens/jobs.webp']);
  assert.ok(result.brand.images.every(probe => probe.sha256 === hash(image(2))));
  assert.ok(result.brand.oldImages.every(probe => probe.sha256 === hash(image(1))));
  assert.throws(() => evaluate({ active: false }), /outside the retained build history/);
  assert.throws(() => evaluate({}, source), /distinct verified/);
  assert.throws(() => evaluate({ changedInherited: true }), /unreviewed cumulative inputs/);
  assert.throws(() => evaluate({ routeCode: ' + dynamic()' }), /unreviewed cumulative inputs/);
  assert.throws(() => evaluate({ changes: [...diff, ['M', worker + 'contact-handler.ts']] }), /unreviewed cumulative inputs/);
  assert.throws(() => evaluate({ changes: [...diff, ['M', untouched]] }), /unreviewed cumulative inputs/);
  assert.throws(() => evaluate({ updates: new Map(next).set(untouched, bytes(8)) }), /unexpected static assets/);
  assert.throws(() => evaluate({ updates: new Map(next).set(screen, Buffer.from('bad image')) }), /verified marketing screenshot/);
  assert.throws(() => evaluate({ generated: 'wrong mark' }), /canonical artwork/);
  assert.throws(() => evaluate({ sameImages: true }), /not refreshed/);

  let phase, incorrect = '';
  const verify = marketingPublicChecks(result.after, async url => {
    const { pathname } = new URL(url);
    const updated = phase === 'candidate' || phase === 'post';
    const staticAsset = (updated ? next : old).get(marketing + '/assets' + pathname);
    if (staticAsset) return new Response(staticAsset, { headers: { 'content-type': pathname.endsWith('css') ? 'text/css' : 'image/webp' } });
    if (pathname.startsWith('/og/')) return new Response(image(incorrect === 'image' ? 3 : updated ? 2 : 1), { headers: { 'content-type': 'image/png' } });
    const id = updated && incorrect !== 'mark' ? 'i-greenput' : 'i-leaf';
    const docs = {
      '/': '<h1 id="home-s1-title">Home</h1><img src="/screens/jobs.webp"><svg><symbol id="' + id
        + '"><path d="' + pathData + '"/></symbol><use href="#' + id + '"/><use href="#' + id + '"/></svg>',
      '/features': '<h1 id="features-s1-title">Features</h1><img src="/screens/today.webp"><img src="/screens/customer-portal.webp"><img src="/screens/signup-confirmation.webp">',
      '/about': '<h1 id="about-s1-title">About</h1><img src="/screens/scheduling-week.webp">',
      '/pricing': '<title>Pricing | GreenPut</title><p>Homeowners do not pay a booking deposit.</p>',
      '/guides': '<h1>Guides for homeowners</h1>',
      '/guides/why-ev-charger-quotes-vary': '<h1>Why EV charger quotes vary</h1><a href="/guides/homeowner-pricing">Pricing</a>',
      '/guides/homeowner-pricing': '<h1>What an install costs</h1><p>There is no homeowner booking deposit.</p>',
    };
    assert.ok(docs[pathname]);
    return new Response(docs[pathname], { headers: { 'content-type': 'text/html' } });
  }, result.before, result.brand);
  for (phase of ['pre', 'candidate', 'post', 'rollback'])
    await verify(phase, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
  phase = 'post';
  incorrect = 'image';
  await assert.rejects(verify(phase), /public asset mismatch/);
  incorrect = 'mark';
  await assert.rejects(verify(phase), /public brand/);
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
