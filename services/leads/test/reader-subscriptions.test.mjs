import test from 'node:test';
import assert from 'node:assert/strict';
import { subjectIdFor, checkConsentState } from '../src/consent-ledger.js';
import { verifyAuditChain } from '../src/audit-log.js';
import { addInternalDnc } from '../src/opt-out.js';
import { setupReaderSubscriptions as setup } from './_reader-subscriptions.mjs';

test('one publication pending/confirmed withdrawal is scoped, fresh, audited and preserves independent blocks',async t=>{
  const x=setup(t);
  const first=await x.subscribe('boxsized'),second=await x.subscribe('visitnorthwood');
  assert.ok(first&&second);
  const pending=await x.status();assert.equal(pending.boxsized.status,'pending');assert.equal(pending.visitnorthwood.status,'pending');
  assert.equal((await x.confirm('boxsized',first)).status,200);
  assert.equal((await x.request('withdraw',{siteId:'boxsized',revision:pending.boxsized.revision})).status,409);
  const confirmed=await x.status();assert.equal(confirmed.boxsized.status,'confirmed');
  assert.equal((await x.request('withdraw',{siteId:'boxsized',revision:confirmed.boxsized.revision,subjectId:'sub_'+'a'.repeat(64)})).status,403);
  assert.equal((await x.request('withdraw',{siteId:'greenput',revision:confirmed.boxsized.revision})).status,400);
  const stopped=await x.request('withdraw',{siteId:'boxsized',revision:confirmed.boxsized.revision});assert.equal(stopped.status,200);
  assert.deepEqual(await stopped.json(),{ok:true,siteId:'boxsized',status:'unsubscribed'});
  assert.deepEqual(x.rows(),[{source:'boxsized',status:'unsubscribed'},{source:'visitnorthwood',status:'pending'}]);
  assert.equal((await x.request('withdraw',{siteId:'boxsized',revision:confirmed.boxsized.revision})).status,409);
  const subjectId=await subjectIdFor(x.env,x.email);
  const denied=await checkConsentState(x.env,{subjectId,channel:'email',purpose:'marketing',sellerId:'boxsized'});assert.equal(denied.body.reason,'unsubscribe');
  const other=await checkConsentState(x.env,{subjectId,channel:'email',purpose:'marketing',sellerId:'visitnorthwood'});assert.equal(other.body.reason,'no_consent');
  const event=x.db.prepare("SELECT * FROM compliance_audit_log WHERE event_action='reader_account_unsubscribe'").get();
  assert.equal(event.seller_id,'boxsized');assert.equal(event.subject_id,subjectId);assert.doesNotMatch(JSON.stringify(event),/@example\.com/);
  assert.equal((await verifyAuditChain(x.env)).body.ok,true);
  const current=await x.status();assert.equal((await x.request('withdraw',{siteId:'visitnorthwood',revision:current.visitnorthwood.revision})).status,200);
  await addInternalDnc(x.env,{email:x.email,subjectId,channels:['email'],source:'fixture'});
  // Fresh signup may require ageing the existing pending delivery rate window.
  x.db.exec("UPDATE leads SET doi_last_sent_at='2020-01-01T00:00:00Z' WHERE source='boxsized'");
  const replacement=await x.subscribe('boxsized');assert.ok(replacement);
  assert.equal((await x.confirm('boxsized',replacement,'code')).status,200);
  assert.equal((await x.status()).boxsized.status,'blocked');
});

test('a required audit failure rolls back both consent ledgers and the signup withdrawal',async t=>{
  const x=setup(t);await x.subscribe('boxsized');const before=await x.status();
  const counts=()=>['consent_events','consent_ledger','compliance_audit_log'].map(name=>x.db.prepare('SELECT count(*) n FROM '+name).get().n);
  const prior=counts();x.db.exec("CREATE TRIGGER fixture_audit_failure BEFORE INSERT ON compliance_audit_log WHEN NEW.event_action='reader_account_unsubscribe' BEGIN SELECT RAISE(ABORT,'fixture audit unavailable'); END");
  assert.equal((await x.request('withdraw',{siteId:'boxsized',revision:before.boxsized.revision})).status,503);
  assert.deepEqual(counts(),prior);assert.deepEqual(x.rows(),[{source:'boxsized',status:'pending'}]);
});
