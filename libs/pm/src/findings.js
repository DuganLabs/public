// Pure owner-board projection. Review work is keyed by signature, with the
// complete evidence revision kept separately. No requests or write authority.
const policy = new Map([
  ['access.publish-link', ['Deferred risk', 'Confirm authorized setup and publication in isolation. Live publication requires separate approval.', 'greenput/T971008']],
  ['data.service-display', ['Unknown', 'Compare the same service revision across all three entry points.', 'greenput/T971008']],
  ['language.invite-state', ['Deferred risk', 'Review status with synthetic invitations only.', 'greenput/T971002']],
  ['state.chat-refresh', ['Deferred risk', 'Reproduce using isolated accounts without sending real messages.']],
  ['delivery.held', ['Unknown', 'Check each target and retry separately. A hold may be intentional.']],
  ['delivery.repeat', ['Unknown', 'Compare distinct build runs for the same workflow and revision.']],
  ['control.dual-picker', ['Unknown', 'The historical deployment cannot establish physical device recovery.']],
  ['evidence.revision-scope', ['Verified defect', 'Retain the selected source across navigation and match both the attempt and deployment.']],
  ['evidence.mounted-path', ['Verified defect', 'Compare the registered and rendered addresses in the new graph. Historical records stay unchanged.']],
]);

export function targetReceipts(events,source,target) {
  if (!target) return [];
  const attempts = new Map();
  for (const event of events) {
    if (event.source!==source) continue;
    const item=event.items.find(i=>i.name===target);
    if (!item) continue;
    const key=event.promotion+'/'+event.attempt;
    if (!attempts.has(key)) attempts.set(key,{event,item});
  }
  return [...attempts.values()];
}

export function reviewFindings(snapshot,events) {
  const findings=new Map();
  for (const r of snapshot.regressions) {
    if (findings.has(r.id)) continue;
    const [disposition,reason,card]=policy.get(r.id)??['Unknown','Reproduce on the selected revision. A test file alone does not establish recovery.'];
    // Both evidence defects concern the owner dashboard served by this
    // Worker. A release of the game or an unrelated API cannot close them.
    const target=disposition==='Verified defect'?'gp-tenant-site':r.serving?.target;
    const verified=targetReceipts(events,snapshot.source,target)
      .find(({item})=>item.status==='verified' && item.deployment && item.version);
    const release=verified
      ? target+' deployment '+verified.item.deployment+' · route retest required'
      : 'No matched deployment proof';
    const priority=r.id==='access.publish-link'||disposition==='Verified defect'?0:disposition==='Deferred risk'?1:2;
    findings.set(r.id,{...r,disposition,reason,card,release,priority});
  }
  return [...findings.values()].sort((a,b)=>a.priority-b.priority);
}
