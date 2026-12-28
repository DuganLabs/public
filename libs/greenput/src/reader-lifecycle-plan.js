// Unregistered, read-only evidence plan for the reader slice of F15. The
// existing verified account receipt and Leads service remain authoritative.
// This does not release an export, execute erasure, issue a review claim,
// disclose reader records, or establish legal policy for any other store.
import { getDsarDataMap, getDsarRequest } from './dsar.js';
import { readerLifecyclePreview } from './platform-dsar.js';
import { readerEmail } from './reader-email.js';

const required = Object.freeze({
  leads: 'pseudonymize_stub',
  consent_ledger: 'append_erasure_stub',
  consent_disclosures: 'append_only_retain',
  consent_ledger_contacts: 'purge',
  consent_events: 'append_only_retain',
  suppressions: 'retain_opt_out_hash',
  internal_dnc: 'retain_dnc_hash',
  compliance_audit_log: 'append_only_retain',
});
const check = ok => { if (!ok) throw Object.assign(new Error('reader-lifecycle-coverage-unavailable'), { status:409 }); };
function declaredPolicy(result) {
  const map = result?.data?.dataMap;
  check(result?.ok && result.status===200 && result.data?.ok===true && map?.version==='f15-datamap-v2' &&
    typeof map.lawyer_review_pending==='boolean' && Array.isArray(map.stores));
  const stores = new Map();
  for (const row of map.stores) {
    check(row && typeof row.id==='string' && !stores.has(row.id));
    stores.set(row.id,row);
  }
  // Evidence comes from the current declared F15 map, not an assumed law.
  // A changed or partial policy is not a successful coverage result.
  for (const [id, action] of Object.entries(required)) {
    const row=stores.get(id);
    check(row?.table===id && row.erasureAction===action && typeof row.exportable==='boolean');
  }
  return {version:map.version,lawyerReviewPending:map.lawyer_review_pending,
    readerRelatedStores:Object.entries(required).map(([id])=>({store:id,exportable:stores.get(id).exportable,
      declaredErasureAction:stores.get(id).erasureAction}))};
}

export async function readerLifecycleCoveragePlan({db,leads,consumerId,requestUid,now=Date.now}) {
  check(db?.prepare && typeof leads?.fetch==='function');
  const lookup=uid=>getDsarRequest(leads,uid);
  const scope={consumerId,requestUid,now};
  const before=await readerLifecyclePreview(db,lookup,scope);
  const current=()=>db.prepare(`SELECT a.id,a.email,a.email_verified_at,s.subject_id
    FROM consumer_accounts a JOIN consumer_data_requests r ON r.consumer_id=a.id AND r.verified_at=a.email_verified_at
    JOIN consumer_data_subject_links s ON s.consumer_id=a.id AND s.verified_at=a.email_verified_at AND s.subject_id=r.subject_id
    WHERE r.request_uid=? AND a.id=?`).bind(requestUid,consumerId).first();
  const person=await current();check(person);
  const policy=declaredPolicy(await getDsarDataMap(leads));
  // Reuse the independently verified subject link and actual publication
  // status. No mutation, sender, external recipient or provider is involved.
  const email=readerEmail({db,person,lookup,transport:request=>leads.fetch(request)});
  const subscriptions=await email.list();
  const after=await readerLifecyclePreview(db,lookup,scope);
  const latest=await current();
  check(latest && latest.id===person.id && latest.email===person.email && latest.email_verified_at===person.email_verified_at &&
    latest.subject_id===person.subject_id && JSON.stringify(before)===JSON.stringify(after));
  const counts={confirmed:0,pending:0,unsubscribed:0,blocked:0,unknown:0};
  for (const row of subscriptions) {check(Object.hasOwn(counts,row.status));counts[row.status]++;}
  const exportPreview=after.preview===true;
  // Counts and declared categories only. Never return email, subject, case,
  // saved URLs/slugs, provider payload, signed export token or review ID.
  return {
    scope:'reader-account', mode:exportPreview?'export-preview':'erasure-dry-run',
    readerChoiceCount:exportPreview?after.readerChoices.length:after.readerChoiceCount,
    subscriptionCounts:counts, leadsPolicy:policy,
    releaseReady:false, requiresFullAccountExecutor:true, requiresPlatformDataMapReview:true,
    requiresReviewedErasureAuthority:!exportPreview,
    requiresCrossStoreReconciliation:true,
  };
}
