import test from 'node:test';
import assert from 'node:assert/strict';
import { projectProviderConnections, integrationChoices, validateProviderConnectionSet } from '../src/provider-connections.js';
const now = Date.parse('2026-12-28T12:00:00Z');
const merchant = (siteId, workspaceId, mode = 'at-cost') => {
  const scope = {siteId, workspaceId, kind:'merchant'};
  const configuration = {schemaVersion:1, siteId, workspaceId, revision:2, connections:[
    {provider:'twilio', mode, requested:true, accountRef:'opaque-'+siteId},
  ]};
  const evidence = [{siteId, workspaceId, revision:2, provider:'twilio', mode,
    accountRef:'opaque-'+siteId, state:'verified', observedAt:'2026-12-28T11:00:00Z', eligibility:'eligible',
    checks:['sender-verified','consent-ready'], spend:{source:'invoice',providerCostMinor:200,fundingMinor:null,greenputFeeMinor:40}}];
  return {scope, configuration, evidence, now};
};
const messaging = value => projectProviderConnections(value).find(x=>x.provider==='twilio');
test('two merchants choose separate compatible payer modes, no raw IDs nor execution authority', () => {
  const a=messaging(merchant('shop-a','workspace-a'));
  const b=messaging(merchant('shop-b','workspace-b','direct'));
  assert.equal(a.status,'ready-for-review');
  assert.equal(b.status,'ready-for-review');
  assert.equal(a.selected.payer,'greenput');
  assert.equal(a.cost.passThroughMinor,200);
  assert.equal(a.cost.businessDirectMinor,null);
  assert.equal(b.selected.payer,'business');
  assert.equal(b.cost.businessDirectMinor,200);
  assert.equal(b.cost.passThroughMinor,null);
  assert.equal(a.cost.greenputFeeMinor,40);
  assert.equal(a.operationAuthorized,false);
  assert.doesNotMatch(JSON.stringify(a),/opaque-shop-a|workspace-a/);
  for(const p of ['stripe','ads','gtm','ga','business_profile']) assert.deepEqual(integrationChoices(p).map(x=>x.mode),['direct']);
});
test('informational tenant is N/A; no implicit connection from default provider settings', () => {
  const out=projectProviderConnections({scope:{siteId:'editor',workspaceId:null,kind:'informational'},configuration:{schemaVersion:1,siteId:'editor',workspaceId:null,revision:1,connections:[]},now});
  assert.equal(out.length,6);assert.ok(out.every(x=>x.status==='not-applicable'&&!x.operationAuthorized));
});
test('unknown, pending, revoked, off, stale and ineligible remain distinct and deny operation', () => {
  const a=merchant('shop-a','workspace-a');
  assert.equal(messaging({...a,evidence:[]}).status,'unknown');
  for(const [patch,status] of [[{state:'revoked'},'revoked'],[{eligibility:'ineligible'},'ineligible'],[{checks:[]},'pending-review'],[{observedAt:'2026-12-26T11:00:00Z'},'unknown']]){
    const value=messaging({...a,evidence:[{...a.evidence[0],...patch}]});
    assert.equal(value.status,status);assert.equal(value.operationAuthorized,false);
  }
  a.configuration.connections[0].requested=false;
  assert.equal(messaging(a).status,'off');
});
test('cross-tenant, duplicate, mismatched revision/account and invalid delegated payer rejected', () => {
  const a=merchant('shop-a','workspace-a'),b=merchant('shop-b','workspace-b');
  for(const evidence of [b.evidence,[a.evidence[0],a.evidence[0]],[{...a.evidence[0],revision:1}],[{...a.evidence[0],accountRef:'wrong'}]]) assert.throws(()=>messaging({...a,evidence}));
  assert.throws(()=>messaging({...a,configuration:{...a.configuration,connections:[...a.configuration.connections,...a.configuration.connections]}}));
  assert.throws(()=>messaging({...a,configuration:{...a.configuration,connections:[{...a.configuration.connections[0],provider:'stripe'}]}}));
});
test('estimated spend and prepaid funding never masquerade as actual pass-through or collected fee', () => {
  const a=merchant('shop-a','workspace-a');
  for(const [spend,field] of [[{source:'estimate',providerCostMinor:200,fundingMinor:null,greenputFeeMinor:null},'estimatedProviderMinor'],[{source:'funding',providerCostMinor:null,fundingMinor:200,greenputFeeMinor:null},'fundingMinor']]){
    const result=messaging({...a,evidence:[{...a.evidence[0],spend}]});
    assert.equal(result.cost[field],200);
    assert.equal(result.cost.actualProviderMinor,null);assert.equal(result.cost.passThroughMinor,null);assert.equal(result.cost.greenputFeeMinor,null);
  }
  assert.throws(()=>messaging({...a,evidence:[{...a.evidence[0],spend:{source:'funding',providerCostMinor:200,fundingMinor:200,greenputFeeMinor:0}}]}));
});

test('portfolio reconciliation denies duplicate canonical provider account refs across merchants',()=>{
  const a=merchant('shop-a','workspace-a'),b=merchant('shop-b','workspace-b');
  assert.equal(validateProviderConnectionSet([a,b]),true);
  b.configuration.connections[0].accountRef=a.configuration.connections[0].accountRef;
  b.evidence[0].accountRef=a.evidence[0].accountRef;
  assert.throws(()=>validateProviderConnectionSet([a,b]));
});
