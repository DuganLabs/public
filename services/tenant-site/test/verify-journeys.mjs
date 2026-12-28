// The distinct product matrix must consume one selected Worker, including the
// compiled PendingBusiness upstream. This local target never deploys or authenticates.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {mkdirSync,writeFileSync} from 'node:fs';
import {fingerprint} from './_compiled-worker.mjs';
import {checkCompleteJourneys,output,tasks} from './_journeys.mjs';

const execute=(slug,sha256)=>{
  const result=spawnSync(process.execPath,[fileURLToPath(new URL('run-product-journey.mjs',import.meta.url)),slug],{
    stdio:'inherit',env:{...process.env,TENANT_WORKER_SHA256:sha256},
  });
  if(result.error)throw result.error;
  assert.equal(result.status,0,slug+' did not complete successfully');
};
export function verifySelectedJourneys({readFingerprint=fingerprint,run=execute,verify=checkCompleteJourneys,expected=process.env.TENANT_WORKER_SHA256}={}){
  const artifact=readFingerprint();
  assert.match(artifact.sha256,/^[a-f0-9]{64}$/);
  assert.ok(Number.isSafeInteger(artifact.uncompressedBytes)&&artifact.uncompressedBytes>0);
  if(expected!==undefined)assert.equal(artifact.sha256,expected,'Unexpected selected Worker');
  for(const slug of Object.keys(tasks)){
    assert.deepEqual(readFingerprint(),artifact,'Selected Worker changed before '+slug);
    run(slug,artifact.sha256);
    assert.deepEqual(readFingerprint(),artifact,'Selected Worker changed after '+slug);
  }
  const receipt=verify(artifact);
  assert.deepEqual(receipt,{...artifact,total:66,screenshots:132},'Incomplete or mismatched product receipt');
  assert.deepEqual(readFingerprint(),artifact,'Selected Worker changed during product receipt verification');
  return receipt;
}
if(import.meta.main){
  mkdirSync(output,{recursive:true});
  const write=receipt=>writeFileSync(output+'/check.json',JSON.stringify(receipt,null,2)+'\n');
  write({status:'incomplete',scope:'portfolio-products-offline'});
  const receipt=verifySelectedJourneys();
  write({status:'passed',scope:'portfolio-products-offline',...receipt});
  console.log('Verified independent local compiled product journeys',receipt);
}
