import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tenantReleaseReceipt } from '../tenant-release-proof.mjs';
const source='a'.repeat(40),sha256='b'.repeat(64);
const artifact={sha256,uncompressedBytes:123};
const routes={publicHosts:32,routeChecks:64,privateRoutePatterns:13};
const product={...artifact,total:66,screenshots:132};
const base={source,run:'123',attempt:'1',expected:sha256,readFingerprint:()=>artifact,
  hosts:()=>routes,journeys:()=>product,summary:()=>({status:'passed',scope:'portfolio-products-offline',...product})};

test('reuse only complete exact Worker host and product receipts for this trusted source and run',()=>{
  assert.deepEqual(tenantReleaseReceipt(base),{schemaVersion:1,scope:'tenant-production-offline',source,run:'123',attempt:'1',
    ...artifact,...routes,total:66,screenshots:132});
  for(const invalid of [
    {expected:'c'.repeat(64)},{readFingerprint:()=>({...artifact,uncompressedBytes:0})},
    {hosts:()=>({...routes,routeChecks:63})},{journeys:()=>({...product,screenshots:131})},
    {summary:()=>({status:'incomplete',scope:'portfolio-products-offline',...product})},
    {summary:()=>({status:'passed',scope:'portfolio-products-offline',...product,sha256:'c'.repeat(64)})},
    {summary:()=>{throw Error('missing receipt');}},{source:'bad'}, {run:'0'},
  ])assert.throws(()=>tenantReleaseReceipt({...base,...invalid}));
  let calls=0;assert.throws(()=>tenantReleaseReceipt({...base,readFingerprint:()=>++calls<3?artifact:{...artifact,uncompressedBytes:124}}),/changed during product/);
});

test('production selection gates archive and manual release, leaves public stage and T4BS independent',()=>{
  const workflow=readFileSync(new URL('../../../.github/workflows/ci.yml',import.meta.url),'utf8');
  const proof=workflow.indexOf('- name: Verify exact compiled tenant production journeys');
  const retain=workflow.indexOf('- name: Retain exact tenant production proof separately');
  const dist=workflow.indexOf('- id: dist');
  assert.ok(proof>workflow.indexOf('- id: plan')&&proof<retain&&retain<dist);
  const production=workflow.slice(proof,retain);
  assert.match(production,/github.ref == 'refs\/heads\/main' && contains\(fromJSON\(steps.plan.outputs.production_apps\), 'tenant-site-worker'\)/);
  assert.match(production,/if ! node tools\/deploy\/tenant-release-proof\.mjs; then/);
  assert.match(production,/sha256sum dist\/apps\/tenant-site-worker\/index\.js/);
  assert.match(production,/node --test services\/tenant-site\/test\/tenant-host-matrix\.mjs/);
  assert.match(production,/node services\/tenant-site\/test\/verify-journeys\.mjs/);
  assert.doesNotMatch(production,/secrets\.|CLOUDFLARE_API_TOKEN|deploy\.sh/);
  const stageStart=workflow.indexOf('- id: public_stage_candidate');
  const stage=workflow.slice(stageStart,workflow.indexOf('\n  e2e:',stageStart));
  assert.match(stage,/public-stage-/);
  assert.doesNotMatch(stage,/tenant-product-review|verify-journeys/);
  const manual=workflow.slice(workflow.indexOf('  deploy-production:'));
  assert.ok(manual.indexOf('--check-tenant-receipt')<manual.indexOf('Install Doppler CLI'));
});
