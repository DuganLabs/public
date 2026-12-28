import assert from 'node:assert/strict';
import test from 'node:test';
import { writeFileSync, unlinkSync, readFileSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packageGuides } from '../../../libs/basenative/src/package-guides.js';
import { componentExample } from '../../../libs/basenative/src/component-examples.js';
import { builderStarter } from '../../../libs/basenative/src/catalog.js';
import factories from '../../../libs/basenative/src/framework-factories.generated.json' with { type: 'json' };

const root = fileURLToPath(new URL('../../../',import.meta.url));
const local = 'apps/basenative-framework/workspace/examples/enterprise';
const published = 'apps/t4bs/private';
const output = value => value.replaceAll('\r\n','\n').trim();
function execute(folder,name,source){
  const cwd=resolve(root,folder), f=resolve(cwd,name);
  writeFileSync(f,source,{flag:'wx'}); // never replace a developer's file
  try {
    const result=spawnSync(process.execPath,[name],{cwd,encoding:'utf8',timeout:10000});
    assert.equal(result.status,0,result.stderr||String(result.error));
    return output(result.stdout);
  } finally { unlinkSync(f); }
}
// These tests need the separately locked framework workspace dependencies.
// Keep execution outside the Worker and the ordinary root unit-test target.
test('run each package guide and the first-page example from its documented folder',()=>{
  for(const guide of packageGuides)assert.equal(
    execute('apps/basenative-framework/workspace/packages/'+guide.slug,'guide.mjs',guide.code),guide.expected,guide.slug);
  assert.equal(execute('services/tenant-site','first-page.mjs',builderStarter),'Heading true\nFAQ true\nETag true');
});

test('run all 52 complete documented factories on local and independently installed packages',()=>{
  assert.equal(factories.length,52);
  const componentPath=folder=>realpathSync(resolve(root,folder,'node_modules/@basenative/components'));
  assert.notEqual(componentPath(local),componentPath(published),'must actually run separate package sources');
  for(const folder of [local,published]){
    for(const dependency of ['components','server'])assert.equal(JSON.parse(
      readFileSync(resolve(root,folder,'node_modules/@basenative/'+dependency+'/package.json'),'utf8')).version,'3.3.1');
    for(const item of factories){
      const html=execute(folder,'guide.mjs',componentExample(item));
      assert.match(html,new RegExp('<'+item.root+'(?:\\s|>)'),item.slug+' root in '+folder);
      if(['input','select','textarea'].includes(item.slug))assert.match(html,/<label\b/,item.slug+' external label');
      if(item.slug==='app-shell')assert.equal(/<main\b[^>]*tabindex="-1"/.test(html),folder===local);
    }
  }
});
