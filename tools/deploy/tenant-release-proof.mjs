import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fingerprint } from '../../services/tenant-site/test/_compiled-worker.mjs';
import { checkHostReceipt } from '../../services/tenant-site/test/_tenant-routes.mjs';
import { checkCompleteJourneys, output } from '../../services/tenant-site/test/_journeys.mjs';

export function tenantReleaseReceipt({ source, run, attempt, expected, readFingerprint=fingerprint,
  hosts=checkHostReceipt, journeys=checkCompleteJourneys,
  summary=()=>JSON.parse(readFileSync(output+'/check.json','utf8')) }) {
  assert.match(source,/^[a-f0-9]{40}$/);assert.match(run,/^[1-9]\d*$/);assert.match(attempt,/^[1-9]\d*$/);
  assert.match(expected,/^[a-f0-9]{64}$/);
  const artifact=readFingerprint();
  assert.equal(artifact.sha256,expected,'Unexpected selected Worker');
  assert.ok(Number.isSafeInteger(artifact.uncompressedBytes)&&artifact.uncompressedBytes>0);
  const routes=hosts(artifact);
  assert.deepEqual(routes,{publicHosts:32,routeChecks:64,privateRoutePatterns:13});
  assert.deepEqual(readFingerprint(),artifact,'Selected Worker changed during host proof');
  const product=journeys(artifact);
  assert.deepEqual(product,{...artifact,total:66,screenshots:132});
  assert.deepEqual(summary(),{status:'passed',scope:'portfolio-products-offline',...product});
  assert.deepEqual(readFingerprint(),artifact,'Selected Worker changed during product proof');
  return {schemaVersion:1,scope:'tenant-production-offline',source,run,attempt,...artifact,...routes,
    total:product.total,screenshots:product.screenshots};
}

if(import.meta.main){
  const env=process.env;
  const proof=tenantReleaseReceipt({source:env.GITHUB_SHA,run:env.GITHUB_RUN_ID,attempt:env.GITHUB_RUN_ATTEMPT,expected:env.TENANT_WORKER_SHA256});
  mkdirSync('dist/audit/tenant-release',{recursive:true});
  writeFileSync('dist/audit/tenant-release/receipt.json',JSON.stringify(proof,null,2)+'\n');
  console.log('Exact tenant production proof',proof);
}
