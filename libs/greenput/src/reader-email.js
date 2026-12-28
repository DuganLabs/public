// Dormant bridge to a reviewed subject link. No routing or delivery is
// configured here. The injected service is internal and synthetic in tests.
import { address } from './portal-session.js';
const uidPattern=/^dsar_[a-f0-9]{16,64}$/;
const subjectPattern=/^sub_[a-f0-9]{64}$/;
const revisionPattern=/^[a-f0-9]{64}$/;
const publishers=new Set(['boxsized','visitnorthwood','warrendugan','warrenmd']);
const states=new Set(['confirmed','pending','unsubscribed','blocked','unknown']);
const check=(ok,status=403)=>{if(!ok)throw Object.assign(new Error('reader-email-unavailable'),{status});};
const hash=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))]
  .map(b=>b.toString(16).padStart(2,'0')).join('');

export function readerEmail({db,person,lookup,transport}) {
  check(person&&address(person.email)===person.email&&Number.isFinite(Date.parse(person.email_verified_at))&&
    typeof lookup==='function'&&typeof transport==='function');
  const scope=[person.id,person.email,person.email_verified_at];
  const current=()=>db.prepare(`SELECT s.subject_id FROM consumer_accounts a JOIN consumer_data_subject_links s
    ON s.consumer_id=a.id AND s.verified_at=a.email_verified_at WHERE a.id=? AND a.email=? AND a.email_verified_at=?`).bind(...scope).first();
  async function linkedSubject() {
    const linked=await current();check(subjectPattern.test(linked?.subject_id??''));
    const subject=linked.subject_id;
    const receipt=await db.prepare(`SELECT r.request_uid,r.account_check,r.received_at,r.request_type,e.review_id,e.occurred_at
      FROM consumer_data_requests r JOIN consumer_data_request_events e ON e.request_uid=r.request_uid AND e.action='link'
      WHERE r.consumer_id=? AND r.verified_at=? AND r.subject_id=? AND e.review_id IS NOT NULL
      ORDER BY e.occurred_at DESC,e.rowid DESC LIMIT 1`).bind(person.id,person.email_verified_at,subject).first();
    // A reviewed link is mandatory. A local subject row alone is not proof.
    check(receipt&&uidPattern.test(receipt.request_uid)&&typeof receipt.review_id==='string'&&receipt.review_id.length>0&&
      Number.isSafeInteger(receipt.occurred_at)&&receipt.account_check===await hash([receipt.request_uid,subject,person.email]));
    const response=await lookup(receipt.request_uid);const proof=response?.data?.request;
    check(response?.ok&&response.status===200&&response.data?.ok===true&&proof?.source==='greenput'&&
      proof.intakeChannel==='web_form'&&proof.contactChannel==='email'&&proof.verificationMethod==='email_code'&&
      proof.requestUid===receipt.request_uid&&proof.subjectId===subject&&proof.requestType===receipt.request_type&&
      proof.clock?.receivedAt===receipt.received_at&&Date.parse(proof.verifiedAt)>=Date.parse(receipt.received_at)&&
      receipt.occurred_at>=Date.parse(proof.verifiedAt)&&
      ['verified','in_progress','fulfilled'].includes(proof.status));
    check((await current())?.subject_id===subject);
    return subject;
  }
  const call=(path,subject,extra={})=>transport(new Request('https://leads.internal/reader/'+path,{method:'POST',redirect:'error',
    headers:{'content-type':'application/json'},body:JSON.stringify({email:person.email,subjectId:subject,...extra})}));
  async function list() {
    const subject=await linkedSubject();const result=await call('email',subject);
    check(result?.ok,503);const data=await result.json();check(data?.ok===true&&Array.isArray(data.subscriptions),503);
    const seen=new Set();const rows=[];
    for(const row of data.subscriptions) {
      check(row&&publishers.has(row.siteId)&&states.has(row.status)&&!seen.has(row.siteId)&&
        (row.revision===undefined||row.status!=='unsubscribed'&&revisionPattern.test(row.revision)),503);
      seen.add(row.siteId);rows.push({siteId:row.siteId,status:row.status,...(row.revision?{revision:row.revision}:{})});
    }
    check(await linkedSubject()===subject);return rows;
  }
  async function withdraw(siteId,revision) {
    check(publishers.has(siteId)&&revisionPattern.test(revision),400);
    const subject=await linkedSubject();
    const result=await call('withdraw',subject,{siteId,revision});check(result?.ok,result?.status===409?409:503);
    const receipt=await result.json();check(receipt?.ok===true&&receipt.siteId===siteId&&receipt.status==='unsubscribed',503);
    // Cross-store requests cannot be atomic with account identity revocation.
    // If a link changed while receiving the receipt, do not claim success.
    try { check(await linkedSubject()===subject,409); } catch { check(false,409); }
    return {status:'unsubscribed'};
  }
  return {list,withdraw};
}
