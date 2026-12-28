// A read-only projection of reviewed universal-account requests. Authorization
// and the actor come from the registered host and the existing session resolver.
import { allowedOwners, htmlHeaders, json } from '@duganlabs/basenative';
import { address } from './portal-session.js';
import { bnEnrollment } from '@duganlabs/basenative/enrollment';
import { canAccessExperience, TENANT_EXPERIENCES } from './experiences.js';
import { getDsarRequest } from './dsar.js';
import { accountRequestSummary } from './platform-dsar.js';

const privateHeaders = {
  'cache-control': 'private, no-store, no-transform',
  'x-robots-tag': 'noindex, nofollow, noarchive',
  'referrer-policy': 'no-referrer',
};

const when = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC',
});
const time = (value) => when.format(value) + ' UTC';
const requestTypes = { access: 'Access', export: 'Export', correction: 'Correction', erasure: 'Deletion' };
const requestStates = {
  pending_verification: 'Verification required', verified: 'Verified', in_progress: 'In review',
  fulfilled: 'Request fulfilled', unverifiable: 'Unable to verify', denied_exception: 'Denied under an exception',
  rejected: 'Request rejected',
};
const accountActions = {
  download: 'Download used', correct: 'Account name corrected', erase: 'Account erasure step processed',
};

function requestHistory({ requests, requestsUnavailable, requestsLimited }) {
  const notes = [];
  if (requestsLimited) notes.push('Showing up to five requests, with outstanding releases first.');
  if (requestsUnavailable) notes.push('Some statuses are unavailable. Check again before submitting another request.');
  if (!requests.length && !requestsUnavailable) notes.push('No requests to show for this verified account.');
  if (requests.some(item => item.accountAction === 'erase')) {
    notes.push('Some records may be retained. Account processing is separate from the final request decision.');
  }
  return {
    title: 'Request status', description: notes.join(' '),
    rows: requests.map(item => ({
      title: requestTypes[item.type] + ' · ' + requestStates[item.status],
      detail: ['Submitted ' + time(Date.parse(item.requestedAt)),
        item.dueAt && 'Response due ' + time(Date.parse(item.dueAt)),
        item.deliveryExpiresAt && 'Account release approved until ' + time(item.deliveryExpiresAt),
        item.accountAction && accountActions[item.accountAction] + ' ' + time(item.actionAt),
      ].filter(Boolean).join(' · '),
    })),
  };
}


export function accountStatusRequest(url, env) {
  return env.GREENPUT_DSAR_MODE === 'reviewed' && url.hostname === 'account.greenput.com'
    && (url.pathname === '/' || url.pathname === '/api/account' || url.pathname.startsWith('/_bn/fonts/'));
}

export async function accountStatus(request, env, { tenant, identity, manifest, nonce }) {
  const url = new URL(request.url);
  if (!accountStatusRequest(url, env) || url.origin !== 'https://account.greenput.com'
      || tenant !== TENANT_EXPERIENCES.greenput || url.search
      || !['/', '/api/account'].includes(url.pathname)) return json({ error: 'not-found' }, 404);
  if (request.method !== 'GET') return json({ error: 'method-not-allowed' }, 405);
  if (!canAccessExperience(tenant, url.hostname, identity)
      || !/^[a-zA-Z0-9_-]{1,128}$/.test(identity.subject)
      || (identity.owner && identity.subject !== env.GREENPUT_OWNER_ID)) return json({ error: 'forbidden' }, 403);
  const db = env.GREENPUT_DB;
  if (!db?.prepare || db === env.DB) return json({ error: 'account-unavailable' }, 503);
  const consumerId = identity.subject;
  const person = await db.prepare('SELECT email, email_verified_at FROM consumer_accounts WHERE id=?')
    .bind(consumerId).first();
  if (!person || !Number.isFinite(Date.parse(person.email_verified_at))
      || !address(person.email) || (identity.owner && address(person.email) !== address(allowedOwners(env)[0]))) {
    return json({ error: 'forbidden' }, 403);
  }

  // A missing store or incomplete F15 evidence cannot disable other account controls.
  const data = await accountRequestSummary(db, consumerId, Date.now, uid => getDsarRequest(env.LEADS, uid))
    .catch(() => ({ requests: [], requestsUnavailable: true, requestsLimited: false }));
  if (url.pathname === '/api/account') return json({ data });
  const body = bnEnrollment({ manifest, nonce, path: '/', brandHref: '/', title: 'Your account',
    context: 'GreenPut', links: [{ href: '/', label: 'Refresh status' }], sections: [requestHistory(data)] });
  return new Response(body, { headers: htmlHeaders(nonce, { allowScript: true, allowFonts: true, extra: privateHeaders }) });
}
