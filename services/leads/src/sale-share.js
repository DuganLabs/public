// greenput T15 (brief F13): persist the no-sale/share flag on leads in dl-leads (migration 0022).
// Sources, all server-side:
//   - gpc: the site Worker saw Sec-GPC: 1 on the submit (body.privacy.gpc, derived from the request header);
//   - cmp: the visitor's shared-CMP dl_consent choice had advertising or personalization off (body.privacy.saleShareOptOut);
//   - preferences: the address has a F14 sale/share opt-out in consumer_preferences (pseudonymous subject id).
// Only sets the flag (an opt-out is never cleared by a later submit); a missing column or table is ignored so
// intake never fails because of this flag. Stores no new PII.

import { subjectIdFor } from './consent-ledger.js';

export async function saleShareOptOutFor(env, b) {
  const sources = [];
  const p = b && typeof b.privacy === 'object' && b.privacy ? b.privacy : {};
  if (p.gpc === true) sources.push('gpc');
  if (p.saleShareOptOut === true && p.gpc !== true) sources.push('cmp');
  try {
    const sid = await subjectIdFor(env, b.email);
    const row = await env.DB.prepare('SELECT sale_share_opt_out FROM consumer_preferences WHERE subject_id = ?').bind(sid).first();
    if (row && Number(row.sale_share_opt_out) === 1) sources.push('preferences');
  } catch {
    // consumer_preferences unavailable: rely on the request facts.
  }
  return { optOut: sources.length > 0, source: sources.join('+') || null };
}

export async function recordLeadSaleShareFlag(env, b) {
  if (!env?.DB || !b || typeof b.email !== 'string' || typeof b.source !== 'string') return { updated: false };
  try {
    const r = await saleShareOptOutFor(env, b);
    if (!r.optOut) return { updated: false };
    const res = await env.DB.prepare(
      'UPDATE leads SET sale_share_opt_out = 1, sale_share_opt_out_source = ? WHERE email = ? AND source = ?',
    ).bind(r.source, b.email, b.source).run();
    return { updated: (res?.meta?.changes ?? 0) > 0, source: r.source };
  } catch (e) {
    console.error('sale/share flag not stored', e?.name ?? 'error');
    return { updated: false };
  }
}
