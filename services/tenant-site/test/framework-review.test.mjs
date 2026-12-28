import assert from 'node:assert/strict';
import test from 'node:test';
import { frameworkFixture } from './_framework-review.mjs';
import { privateApplication } from '../src/private-application.js';
import { frameworkReleaseEvidence } from '../../../tools/framework-evidence.mjs';
import release from '../../../libs/basenative/src/framework-release.generated.json' with {type:'json'};
import factories from '../../../libs/basenative/src/framework-factories.generated.json' with {type:'json'};
import { componentExample } from '../../../libs/basenative/src/component-examples.js';
import { esc } from '../../../libs/basenative/src/escape.js';

function readOnly(body){
  const main=body.match(/<main\b[\s\S]*?<\/main>/)?.[0];assert.ok(main);
  assert.doesNotMatch(main,/<form|<script|<button|<textarea|<input|<select/);
  assert.doesNotMatch(body,/owner@example.test|<script|method="post"/);
  return main;
}
test('framework local release metadata equals actual workspace manifests, changesets and roadmap',()=>{
  const actual=frameworkReleaseEvidence();
  assert.deepEqual(release,actual);
  assert.equal(release.packages.length,45);
  assert.equal(release.roadmap.length,9);
  assert.equal(new Set(release.packages.map(p=>p.name)).size,release.packages.length);
  assert.ok(release.roadmap.some(row=>row.items.some(item=>!item.markedComplete)));
});
test('only the existing primary mapped admin can inspect local release and component evidence; never write or infer live status',async t=>{
  t.mock.method(globalThis,'fetch',()=>assert.fail('Unexpected external network'));
  const x=await frameworkFixture(t);
  const paths=['/releases','/framework-components','/framework-components?factory=app-shell'];
  delete x.env.GREENPUT_ENGINEERING_ENABLED;
  for(const path of paths)assert.equal((await x.get(path)).status,404);
  x.env.GREENPUT_ENGINEERING_ENABLED='true';
  const root=await x.get('/');assert.equal(root.status,200);
  const home=await root.text();for(const path of paths.slice(0,2))assert.ok(home.includes('href="'+path+'"'));
  for(const path of paths){
    assert.equal((await x.get(path,'')).status,303);
    for(const email of ['other@example.test','reader@example.test'])assert.equal((await x.get(path,await x.signed(email))).status,403);
    const r=await x.get(path);assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);
    assert.match(r.headers.get('x-robots-tag'),/noindex/);assert.match(r.headers.get('content-security-policy'),/script-src 'none'/);
    assert.equal(r.headers.has('set-cookie'),false);
    readOnly(await r.text());
    assert.equal((await x.run(path,{headers:{cookie:x.owner},method:'POST'})).status,405);
    const head=await x.run(path,{headers:{cookie:x.owner},method:'HEAD'});assert.equal(head.status,200);assert.equal(await head.text(),'');
  }
  const main=readOnly(await (await x.get('/releases')).text());
  for(const p of release.packages)assert.ok(main.includes(esc(p.name)));
  assert.ok(main.includes('Registry status')&&main.includes('Deployment status')&&main.includes('Not checked'));
  assert.match(main,/Pending local changeset files/);
  assert.match(main,/Authored roadmap/);
  for(const m of release.roadmap)assert.ok(main.includes(esc(m.title)));
  const catalog=readOnly(await (await x.get('/framework-components')).text());
  for(const item of factories){
    const path='/framework-components?factory='+item.slug;
    assert.ok(catalog.includes('href="'+path+'"'));
    const body=readOnly(await (await x.get(path)).text());
    for(const line of componentExample(item).split('\n')) if(line)assert.ok(body.includes(esc(line)),item.slug);
    for(const input of item.inputs)assert.ok(body.includes(esc(input.name)));
    assert.ok(body.includes('No proposal has been written'));
  }
  assert.match(await (await x.get('/framework-components?factory=app-shell')).text(),/focusable main target/);
  for(const path of ['/releases?registry=live','/framework-components?factory=constructor','/framework-components?factory=button&factory=app-shell',
    '/framework-components?other=button'])assert.equal((await x.get(path)).status,404,path);
  for(const host of ['admin.greenput.com','admin.t4bs.com','private.basenative.com','basenative.com']){
    for(const path of paths.slice(0,2)){
      // The admin adapter itself must decline other hosts. Avoid invoking an
      // unrelated legacy private upstream while testing this isolated feature.
      assert.equal(await privateApplication(new Request('https://'+host+path,{headers:{cookie:x.owner}}),x.env,{}),null,host);
      if(host.startsWith('admin.')){
        const r=await x.get('https://'+host+path);assert.doesNotMatch(await r.text(),/Framework release readiness|Component parity review/);
      }
    }
  }
  x.env.ALLOW_PREVIEW_HOST='true';
  assert.notEqual((await x.get('/releases')).status,200);
});
