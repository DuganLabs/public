// Requests stay read-only. Permission changes require a separate opt-in and
// the same verified account on the registered host.
import { allowedOwners, bnWorkspace, htmlHeaders, json } from '@duganlabs/basenative';
import { address, singleCookie, UUID } from './portal-session.js';
import { bnEnrollment, bnEnrollmentParts } from '@duganlabs/basenative/enrollment';
import { readBoundedText, TenantRequestError } from './tenant-request.js';
import { createGovernance } from './governance.js';
import { accountRelationships } from './account-relationships.js';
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

function requestHistory({ requests, requestsUnavailable, requestsLimited }, hasServiceRequests = false) {
  const notes = [];
  if (requestsLimited) notes.push('Showing up to five requests, with outstanding releases first.');
  if (requestsUnavailable) notes.push('Some statuses are unavailable. Check again before submitting another request.');
  if (!requests.length && !requestsUnavailable) notes.push(hasServiceRequests
    ? 'No requests about your account data.' : 'No requests to show for this verified account.');
  if (requests.some(item => item.accountAction === 'erase')) {
    notes.push('Some records may be retained. Account processing is separate from the final request decision.');
  }
  return {
    title: hasServiceRequests ? 'Data request status' : 'Request status', description: notes.join(' '),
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

const formCookie = '__Host-account-form';

// Tie a short-lived host-only form to the verified account that saw it.
// The cookie carries neither an account identifier nor a consent decision.
export async function formStamp(token, consumerId, verifiedAt, binding = []) {
  const input = new TextEncoder().encode(JSON.stringify([token, consumerId, verifiedAt, ...binding]));
  const digest = await crypto.subtle.digest('SHA-256', input);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

// A tenant account supplies its own host, cookie and server-resolved relationship.
export async function applyPermission(request, service, consumerId, person, {
  origin = 'https://account.greenput.com', cookie = formCookie, binding, workspaceId, relationship,
} = {}) {
  if (request.headers.get('origin') !== origin) {
    throw new TenantRequestError(403, 'forbidden');
  }
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/x-www-form-urlencoded') {
    throw new TenantRequestError(415, 'form-required');
  }
  const form = new URLSearchParams(await readBoundedText(request, 2048));
  const token = form.get('token');
  if (!UUID.test(token) || singleCookie(request, cookie) !== await formStamp(token, consumerId, person.email_verified_at, binding)) {
    throw new TenantRequestError(403, 'expired-form');
  }
  const action = form.get('action');
  const fields = form.getAll('fields');
  const keys = ['token', 'action', 'workspaceId'];
  if (action === 'grant') {
    keys.push('policyId', 'version');
    if (form.has('jobId')) keys.push('jobId');
  } else if (action === 'revoke') {
    keys.push('grantId');
  } else throw new TenantRequestError(400, 'invalid-action');
  if (form.size !== keys.length + (action === 'grant' ? fields.length : 0)
      || !keys.every(key => form.getAll(key).length === 1)) {
    throw new TenantRequestError(400, 'invalid-body');
  }
  if (workspaceId !== undefined && form.get('workspaceId') !== workspaceId) {
    throw new TenantRequestError(403, 'forbidden');
  }
  const account = service.account({ consumerId, workspaceId: workspaceId ?? form.get('workspaceId'), verifiedIdentity: person, relationship });
  if (action === 'revoke') {
    // A former link is not a reason to prevent revocation.
    await account.revoke(form.get('grantId'));
  } else {
    await account.grant({ policyId: form.get('policyId'), version: form.get('version'),
      fields, jobId: form.get('jobId') });
  }
  return new Response(null, { status: 303, headers: {
    ...privateHeaders, location: '/',
    'set-cookie': cookie + '=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0',
  } });
}

export function permissionError(err) {
  return err.message === 'job-required' ? 'Choose a completed job before granting access.'
    : err.message === 'invalid-grant' ? 'Choose at least one field before granting access.'
    : 'Unable to save this change. Refresh your account and check your permissions.';
}

export function accountStatusRequest(url, env) {
  return env.GREENPUT_DSAR_MODE === 'reviewed' && url.hostname === 'account.greenput.com'
    && (url.pathname === '/' || url.pathname === '/api/account' || url.pathname.startsWith('/_bn/fonts/')
      || (env.GREENPUT_ACCOUNT_PERMISSIONS_ENABLED === 'true' && url.pathname === '/actions'));
}

export async function accountStatus(request, env, { tenant, identity, manifest, nonce, loadServiceSummary }) {
  const url = new URL(request.url);
  const action = url.pathname === '/actions';
  if (!accountStatusRequest(url, env) || url.origin !== 'https://account.greenput.com'
      || tenant !== TENANT_EXPERIENCES.greenput || url.search
      || !['/', '/api/account', '/actions'].includes(url.pathname)) return json({ error: 'not-found' }, 404);
  if (request.method !== (action ? 'POST' : 'GET')) return json({ error: 'method-not-allowed' }, 405);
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

  const permissions = env.GREENPUT_ACCOUNT_PERMISSIONS_ENABLED === 'true'
    && identity.owner === true && tenant.registration === 'owner-only' && url.pathname !== '/api/account';
  if (action && !permissions) return json({ error: 'forbidden' }, 403);
  const service = permissions && createGovernance({ db, leads: env.LEADS });
  let status = 200, error, invalidPolicy;
  if (action) {
    try {
      return await applyPermission(request, service, consumerId, person);
    } catch (err) {
      status = [400, 403, 404, 413, 415].includes(err.status) ? err.status : 503;
      if (err instanceof TenantRequestError) return json({ error: err.message }, status);
      invalidPolicy = err.policyId;
      error = permissionError(err);
    }
  }

  // A missing store or incomplete F15 evidence cannot disable other account controls.
  const data = await accountRequestSummary(db, consumerId, Date.now, uid => getDsarRequest(env.LEADS, uid))
    .catch(() => ({ requests: [], requestsUnavailable: true, requestsLimited: false }));
  if (url.pathname === '/api/account') return json({ data });
  if (permissions) {
    const token = crypto.randomUUID();
    const extra = { ...privateHeaders, 'referrer-policy': 'same-origin' };
    let parts, serviceSummary;
    try {
      const overview = await service.account({ consumerId, verifiedIdentity: person }).overview();
      serviceSummary = await loadServiceSummary?.(overview.connections).catch(() => undefined);
      parts = accountRelationships(overview, { token, invalidPolicy, serviceSummary });
      extra['set-cookie'] = formCookie + '=' + await formStamp(token, consumerId, person.email_verified_at)
        + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=900';
    } catch {
      // Missing relationship data must not look like an empty permissions list.
      error = 'Sharing permissions are unavailable. Refresh your account to try again.';
      status = 503;
    }
    // Both current terms and request status can cross a service boundary.
    // Do not render either view against an account that changed meanwhile.
    const current = await db.prepare(`SELECT 1 AS ok FROM consumer_accounts
      WHERE id=? AND email=? AND email_verified_at=?`)
      .bind(consumerId, person.email, person.email_verified_at).first();
    if (!current) return json({ error: 'forbidden' }, 403);
    const history = bnEnrollmentParts({ sections: [requestHistory(data, Boolean(serviceSummary))] });
    // The account route has no public icon endpoint on this hostname.
    const body = bnWorkspace({ manifest, nonce, privateApp: true, siteIconMode: 'none', title: 'Your account', context: 'GreenPut',
      links: [{ href: '/', label: 'Refresh status' },
        ...(env.GREENPUT_READER_ENABLED === 'true' ? [{ href: '/reader', label: 'Reading list' }] : [])], content: parts?.content ?? history.content,
      sidebar: parts ? [...history.content, ...parts.sidebar] : [], error });
    return new Response(body, { status, headers: htmlHeaders(nonce, { extra }) });
  }
  const body = bnEnrollment({ manifest, nonce, path: '/', brandHref: '/', title: 'Your account',
    context: 'GreenPut', links: [{ href: '/', label: 'Refresh status' }], sections: [requestHistory(data)] });
  return new Response(body, { headers: htmlHeaders(nonce, { allowScript: true, allowFonts: true, extra: privateHeaders }) });
}
