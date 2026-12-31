import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { autoContext, automaticMainSafety, eligible, retainedArtifact, runAutomatic } from '../auto-release.mjs';
const source = 'a'.repeat(40), previous = 'b'.repeat(40), archive = 'c'.repeat(64);
const repo = 'DuganLabs/public';
const env = { GITHUB_EVENT_NAME:'workflow_run', GITHUB_REF:'refs/heads/main', GITHUB_REPOSITORY:repo, GITHUB_SHA:source };
const event = workflow_run => ({action:'completed',repository:{full_name:repo},workflow:{path:workflow_run.path},workflow_run});
const run = { id:123, path:'.github/workflows/ci.yml', event:'push', head_branch:'main', head_sha:source,
  actor:{id:23459839}, head_repository:{full_name:repo}, repository:{full_name:repo},
  status:'completed', conclusion:'success', run_attempt:1 };
const prBrowserSelector = 'apps/greenput-platform/workspace/scripts/ci/e2e-scope.mjs';
const tenantBrowserFiles = [
  'e2e/responsive/tenant-env.ts',
  'scripts/e2e/tenant-dev.sh',
  'e2e/responsive/tenant-visual.spec.ts-snapshots/contact-320-dark-chromium-linux.png',
  'e2e/responsive/tenant-visual.spec.ts-snapshots/home-768-light-chromium-linux.png',
  'e2e/responsive/marketing-visual.spec.ts-snapshots/about-768-light-chromium-linux.png',
  'e2e/responsive/tenant-visual.spec.ts-snapshots/services-1280-dark-chromium-linux.png',
].map(path => 'apps/greenput-platform/workspace/' + path);
test('trusted owner successful main completion only; no PR, stale, retry or failed builds', () => {
  assert.deepEqual(autoContext(env,event(run)),{source,run:'123',root:true});
  for (const change of [{event:'pull_request'},{head_branch:'feature'},{head_sha:previous},{actor:{id:1}},
    {run_attempt:2},{conclusion:'failure'},{head_repository:{full_name:'fork/public'}},{path:'.github/workflows/promote.yml'}]) {
    assert.throws(()=>autoContext(env,event({...run,...change})));
  }
});

test('an advanced nested build still requires the exact trusted owner source event', () => {
  const build = { ...run, path: '.github/workflows/greenput.yml', name: 'GreenPut (apps/greenput-platform)' };
  assert.deepEqual(autoContext({ ...env, GITHUB_SHA: previous }, event(build)), { source, run: '123', root: false });
  assert.throws(() => autoContext({ ...env, GITHUB_SHA: 'invalid' }, event(build)));
  for (const change of [{actor:{id:1}}, {run_attempt:2}, {head_branch:'feature'}, {event:'pull_request'}, {conclusion:'failure'}]) {
    assert.throws(() => autoContext({ ...env, GITHUB_SHA: previous }, event({ ...build, ...change })));
  }
});

test('stale GreenPut reuse requires ancestry and unrelated immutable first-parent changes', () => {
  const main = 'e'.repeat(40);
  const readerPaths = ['libs/greenput/src/reader-interface.js', 'services/tenant-site/test/reader-routed.test.mjs'];
  const receiptRecoveryPaths = [
    'docs/architecture/experience-portfolio.md',
    'libs/pm/src/intelligence.js',
    'libs/pm/test/portfolio.test.mjs',
    'tools/experience/history.test.mjs',
    'tools/experience/record.mjs',
    'tools/experience/regressions.mjs',
  ];
  const plan = (files, related = true) => args => {
    if (args[0] === 'merge-base') {
      assert.deepEqual(args, ['merge-base', '--is-ancestor', source, main]);
      if (!related) throw new Error('Not an ancestor');
      return '';
    }
    assert.deepEqual(args, ['log', '--first-parent', '--diff-merges=first-parent', '--format=', '--name-only',
      '--no-renames', '-z', source + '..' + main]);
    return files.join('\0');
  };
  for (const target of ['greenput-api', 'greenput-app']) {
    const testScope = (files, related) => automaticMainSafety({ target, source, main, git: plan(files, related) });
    assert.equal(testScope(readerPaths), true);
    assert.equal(testScope(['docs/greenput/consumer-governance.md', 'services/tenant-site/src/overview.js']), true);
    assert.equal(testScope(readerPaths, false), false);
    assert.equal(testScope(receiptRecoveryPaths), true);
    assert.equal(testScope(receiptRecoveryPaths, false), false);
    for (const file of [
      'libs/basenative/src/builder.js',
      'libs/pm/src/merge.js',
      'tools/experience/portfolio.mjs',
      'apps/greenput-platform/workspace/libs/shared/utils/src/phone.ts',
      'apps/greenput-platform/workspace/apps/api/src/routes/auth.ts',
      '.github/workflows/greenput.yml',
      '.github/workflows/promote.yml',
    ]) {
      assert.equal(testScope([...receiptRecoveryPaths, file]), false, file);
    }
    for (const file of ['.github/workflows/promote.yml', 'tools/deploy/release_archive.py', '.nvmrc', '.npmrc',
      '.nxignore', 'nx.json', 'libs/basenative/src/standalone-document.js', 'libs/basenative/src/picker.js',
      'services/tenant-site/src/registration-routes.js', 'services/tenant-site/wrangler.toml',
      'apps/greenput-platform/workspace/apps/api/src/routes/chat.ts', 'apps/greenput-platform/workspace/migrations/060.sql',
      'unexpected.mjs']) {
      assert.equal(testScope([...readerPaths, file]), false, file);
    }
  }
  assert.equal(automaticMainSafety({ target: 'gp-tenant-site', source, main, git: plan(readerPaths) }), false);
  assert.equal(automaticMainSafety({ target: 'gp-tenant-site', source, main, git: plan(receiptRecoveryPaths) }), false);
  assert.equal(automaticMainSafety({ target: 'gp-tenant-site', source, main: source }), true);
});
test('ordinary code-only merge selects exact target artifact and prior pin; blocked config/migration never release', async () => {
  const calls = [];
  const context = autoContext(env,event(run));
  const base = {context,mode:'production',artifact:async target=>{assert.equal(target,'gp-tenant-site');return archive;},
    pin:async target=>({previous:'uuid',source:previous}),current:async()=>true,health:async()=>assert.fail('unexpected API check'),
    release:async pins=>calls.push(pins)};
  assert.deepEqual(await runAutomatic({...base,changes:async()=>['services/tenant-site/src/layout.js']}),[{target:'gp-tenant-site',status:'verified'}]);
  assert.deepEqual(calls,[{target:'gp-tenant-site',previous:'uuid',archive}]);
  for (const file of ['services/tenant-site/wrangler.toml','services/leads/migrations/0012.sql','libs/basenative/package.json','services/tenant-site/src/provider-grants.js']) {
    calls.length=0;
    assert.deepEqual(await runAutomatic({...base,changes:async()=>['services/tenant-site/src/layout.js',file]}),[{target:'gp-tenant-site',status:'hold'}]);
    assert.equal(calls.length,0);
  }
  assert.throws(()=>eligible('t4bs',[]));
});
test('nested eligible API is verified before compatible Pages; blocked API prevents app when API source differs', async () => {
  let apiSource = previous;
  const calls=[];
  const context = {source,run:'123',root:false};
  const base = {context,mode:'production',artifact:async()=>archive,current:async()=>true,
    pin:async target=>({previous:target,source:target==='greenput-api'?apiSource:previous}),
    health:async()=>calls.push('health'),release:async p=>{calls.push(p.target);if(p.target==='greenput-api')apiSource=source;}};
  const api='apps/greenput-platform/workspace/apps/api/src/lib/format.ts';
  const app='apps/greenput-platform/workspace/apps/platform/src/app/shell.css';
  assert.deepEqual(await runAutomatic({...base,changes:async()=>[api,app,prBrowserSelector]}),[{target:'greenput-api',status:'verified'},{target:'greenput-app',status:'verified'}]);
  assert.deepEqual(calls,['greenput-api','health','greenput-app']);
  apiSource=previous;calls.length=0;
  assert.deepEqual(await runAutomatic({...base,changes:async()=>[api,app,prBrowserSelector,'apps/greenput-platform/workspace/migrations/060.sql']}),[{target:'greenput-api',status:'hold'},{target:'greenput-app',status:'hold'}]);
  assert.deepEqual(calls,[]);
});
test('shared picker assets keep the serving API pinned, and mixed or changing pins stop the app', async () => {
  const app='d'.repeat(40), base='apps/greenput-platform/workspace/apps/';
  const views=['libs/basenative/src/picker.js','libs/basenative/test/picker-browser.mjs',prBrowserSelector,...tenantBrowserFiles];
  const payment=base+'api/src/routes/payments.ts';
  const calls=[];
  const opts={context:{source,root:false},mode:'production',current:async()=>true,artifact:async()=>archive,
    ancestor:async(a,b)=>(a===previous&&b===app)||(a===app&&b===source),
    pin:async target=>({previous:target,source:target==='greenput-api'?previous:app}),
    changes:async from=>from===previous?[payment,...views]:views,
    health:async()=>calls.push('health'),release:async p=>calls.push(p.target)};
  await runAutomatic(opts);
  assert.deepEqual(calls,['health','greenput-app']);
  calls.length=0;
  await runAutomatic({...opts,changes:async()=>[...views,payment]});
  for (const path of ['jobs/jobs','estimates/estimates','opportunities/opportunities','shared/field']) {
    const view=base+'platform/src/routes/'+path+'.ts';
    assert.equal(eligible('greenput-app',[view]),'eligible');
    await runAutomatic({...opts,changes:async from=>[...await opts.changes(from),view]});
  }
  await runAutomatic({...opts,ancestor:async(a,b)=>a===app&&b===source});
  await assert.rejects(runAutomatic({...opts,ancestor:async()=>false}),/Serving app is newer/);
  let reads=0;
  await assert.rejects(runAutomatic({...opts,pin:async target=>({...await opts.pin(target),previous:++reads})}),/Serving app or API changed/);
  assert.deepEqual(calls,[]);
});
test('automatic staging is rejected before reading the provider or releasing', async () => {
  await assert.rejects(runAutomatic({ mode: 'staging', context: { source, root: true } }), /Unknown release mode/);
});

test('only the exact PR browser selector is ignored in the GreenPut serving delta', () => {
  const base = 'apps/greenput-platform/workspace/';
  for (const target of ['greenput-api', 'greenput-app']) {
    assert.equal(eligible(target, [prBrowserSelector, base + 'scripts/ci/e2e-scope.test.mjs']), 'unchanged');
    for (const path of ['scripts/ci/e2e-scope-extra.mjs', 'migrations/060.sql', 'pnpm-lock.yaml']) {
      assert.equal(eligible(target, [prBrowserSelector, base + path]), 'hold', path);
    }
  }
  assert.equal(eligible('greenput-api', [prBrowserSelector, base + 'apps/api/src/routes/chat.ts']), 'hold');
  assert.equal(eligible('greenput-app', [prBrowserSelector, base + 'apps/platform/src/routes/billing/billing.ts']), 'hold');
});

test('the tenant browser fixtures do not hold API or app releases; pricing and build inputs still hold', () => {
  const base = 'apps/greenput-platform/workspace/';
  for (const target of ['greenput-api', 'greenput-app']) {
    assert.equal(eligible(target, tenantBrowserFiles), 'unchanged');
    for (const input of [
      'libs/shared/pricing/src/store.ts',
      'e2e/responsive.config.ts',
      'e2e/responsive/tenant-env-prod.ts',
      'scripts/e2e/tenant-dev-prod.sh',
      'e2e/responsive/tenant-visual.spec.ts-snapshots/unverified.png',
      'package.json',
    ]) {
      assert.equal(eligible(target, [...tenantBrowserFiles, base + input]), 'hold', input);
    }
  }
  assert.equal(eligible('greenput-app', [...tenantBrowserFiles, base + 'apps/platform/src/routes/opportunities/opportunities.ts']), 'eligible');
});

test('ordinary Messages, customer and read-only Reports UI views are eligible, not route registration or security routes', () => {
  const base='apps/greenput-platform/workspace/apps/';
  const views=['platform/src/routes/chat/chat.ts','platform/src/routes/chat/chat-list.ts','platform/src/routes/customers/customer-detail.ts','platform/src/routes/reports/reports.ts'].map(p=>base+p);
  assert.equal(eligible('greenput-app',views),'eligible');
  assert.equal(eligible('greenput-api',views),'unchanged');
  const phone = ['libs/basenative/src/phone-input.js','apps/basenative-framework/workspace/packages/runtime/src/shared/phone-input.js'];
  for (const target of ['greenput-app','greenput-api','gp-tenant-site']) {
    for (const path of phone) assert.equal(eligible(target,[path]),'eligible');
  }
  assert.equal(eligible('greenput-api',[...phone,base+'api/src/routes/auth.ts']),'hold');
  const external = ['libs/basenative/src/native-controls.js','libs/basenative/src/temporal-picker.js','libs/basenative/src/record-detail.css'];
  assert.equal(eligible('greenput-app',external),'eligible');
  assert.equal(eligible('greenput-api',external),'unchanged');
  assert.equal(eligible('greenput-app',[...external,base+'platform/src/routes/login/login.ts']),'hold');
  assert.equal(eligible('greenput-app',[...views,'services/leads/migrations/0026_project_inquiries.sql']),'eligible');
  for (const path of ['platform/src/routes.ts','platform/src/app/router.ts','platform/src/routes/login/login.ts','platform/src/routes/chat/auth.ts','platform/src/routes/billing/billing.ts','platform/src/routes/accept-invite/accept-invite.ts']) {
    assert.equal(eligible('greenput-app',[...views,base+path]),'hold');
  }
  assert.equal(eligible('greenput-api',[base+'api/src/routes/chat.ts']),'hold');
  assert.equal(eligible('greenput-api',[base+'api/src/routes/auth.ts']),'hold');
  assert.equal(eligible('greenput-app',[...views,'apps/greenput-platform/workspace/migrations/060.sql']),'hold');
});

test('dedicated stage-only archive never enters production or independent T4BS review', () => {
  const context = {source,root:true};
  const stage = {name:'public-stage-'+source,digest:'sha256:'+archive,expired:false};
  const ordinary = {name:'dist-'+source,digest:'sha256:'+'d'.repeat(64),expired:false};
  assert.equal(retainedArtifact(context,'gp-tenant-site-staging',[stage,ordinary]),archive);
  assert.equal(retainedArtifact(context,'gp-tenant-site-staging',[ordinary]),null);
  assert.equal(retainedArtifact(context,'gp-tenant-site',[stage]),null);
  const proof={name:'tenant-product-review-'+source+'-1',digest:'sha256:'+'e'.repeat(64),expired:false};
  assert.equal(retainedArtifact(context,'gp-tenant-site',[stage,ordinary]),null);
  assert.equal(retainedArtifact(context,'gp-tenant-site',[stage,ordinary,proof]),'d'.repeat(64));
  assert.equal(retainedArtifact(context,'gp-tenant-site',[stage,ordinary,proof,proof]),null);
  assert.equal(retainedArtifact(context,'gp-tenant-site',[stage,ordinary,{...proof,expired:true}]),null);
  assert.equal(retainedArtifact(context,'gp-tenant-site',[stage,ordinary,{...proof,digest:'invalid'}]),null);
  assert.equal(retainedArtifact(context,'gp-tenant-site',[stage,ordinary,proof,{name:'t4bs-review-'+source+'-1'}]),null);
  assert.equal(retainedArtifact(context,'gp-tenant-site-staging',[stage,stage,ordinary]),null);
  assert.equal(retainedArtifact(context,'gp-tenant-site-staging',[{...stage,expired:true},ordinary]),null);
});

test('actual serving source distinguishes unchanged, held changes and eligible missing artifact', async () => {
  const context={source,root:true};
  const base={context,mode:'production',artifact:async()=>null,current:async()=>true,
    pin:async()=>({previous:'uuid',source:previous}),
    health:async()=>assert.fail('unexpected health'),release:async()=>assert.fail('unexpected release')};
  assert.deepEqual(await runAutomatic({...base,changes:async()=>['services/tenant-site/src/layout.js']}),[{target:'gp-tenant-site',status:'held: eligible source has no verified artifact'}]);
  assert.deepEqual(await runAutomatic({...base,changes:async()=>['services/leads/migrations/0100.sql']}),[{target:'gp-tenant-site',status:'hold'}]);
  assert.deepEqual(await runAutomatic({...base,changes:async()=>['docs/test.md']}),[{target:'gp-tenant-site',status:'unchanged'}]);
  assert.deepEqual(await runAutomatic({...base,pin:async()=>({previous:'uuid',source}),changes:async()=>assert.fail('no diff')}),[{target:'gp-tenant-site',status:'unchanged'}]);
});

test('only the verified source’s two hash-bound GreenPut showcase stills qualify', async () => {
  const path = 'services/tenant-site/tenants/greenput/photos.json';
  // Real encoded stills, including on the commit before the artwork changes.
  const raw = readFileSync(new URL('../../../' + path, import.meta.url), 'utf8')
    .replaceAll('\r\n', '\n').replace('/field-', '/business-').replace('/doorstep-', '/customer-');
  const photos = JSON.parse(raw);
  const [business, customer] = Object.keys(photos).sort();
  const encode = value => JSON.stringify(value, null, 2) + '\n';
  const released = [], evidence = {};
  const base = {
    context: { source, root: true }, mode: 'production', evidence, current: async () => true,
    pin: async () => ({ previous: 'a0000000-0000-0000-0000-000000000000', source: previous }),
    artifact: async () => archive, health: async () => assert.fail('unexpected API check'),
    release: async pins => {
      released.push(pins);
      return { status: 'verified', version: 'b0000000-0000-0000-0000-000000000000',
        deployment: 'c0000000-0000-0000-0000-000000000000' };
    },
  };
  function classify(manifest, files = [path]) {
    return runAutomatic({ ...base, changes: async () => files,
      readWaitlistPhotos: async head => { assert.equal(head, source); return manifest; } });
  }
  assert.equal(eligible('gp-tenant-site', [path]), 'hold');
  assert.equal(eligible('gp-tenant-site', [path], true), 'hold');
  assert.deepEqual(await runAutomatic({ ...base, changes: async () => [path],
    readWaitlistPhotos: async () => raw, artifact: async () => null }),
    [{ target: 'gp-tenant-site', status: 'held: eligible source has no verified artifact' }]);
  assert.deepEqual(await classify(raw, ['services/tenant-site/src/showcase.js', path]),
    [{ target: 'gp-tenant-site', status: 'verified' }]);
  assert.equal(released.length, 1);
  const changed = Buffer.from(photos[business], 'base64');
  changed[changed.length - 2] ^= 1;
  const wrongContainer = Buffer.from(photos[business], 'base64');
  wrongContainer.write('XMP ', 12, 'ascii');
  const newHash = bytes => path => path.replace(/[a-f0-9]{16}\.webp$/,
    createHash('sha256').update(bytes).digest('hex').slice(0, 16) + '.webp');
  const negative = [
    undefined, '{}', raw.replace('  ', '\t'),
    raw.replace('{\n', '{\n  ' + JSON.stringify(business) + ': "duplicate",\n'),
    encode({ [business]: photos[business] }),
    encode({ ...photos, '/_bn/media/extra-0000000000000000.webp': photos[business] }),
    encode({ ...photos, [business]: changed.toString('base64') }),
    encode({ ...photos, [business]: photos[business] + ' ' }),
    encode({ [newHash(wrongContainer)(business)]: wrongContainer.toString('base64'), [customer]: photos[customer] }),
    encode({ [business]: photos[business], [customer.replace('customer-', 'business-')]: photos[customer] }),
  ];
  for (const candidate of negative) {
    assert.deepEqual(await classify(candidate), [{ target: 'gp-tenant-site', status: 'hold' }]);
    assert.deepEqual(evidence['gp-tenant-site'].inputs, [path]);
  }
  for (const independent of ['services/tenant-site/tenants/basenative/photos.json',
    'services/tenant-site/src/provider-grants.js', 'services/leads/migrations/0100.sql']) {
    assert.deepEqual(await classify(raw, [path, independent]), [{ target: 'gp-tenant-site', status: 'hold' }]);
    assert.deepEqual(evidence['gp-tenant-site'].inputs, [independent]);
  }
  assert.equal(released.length, 1);
});
