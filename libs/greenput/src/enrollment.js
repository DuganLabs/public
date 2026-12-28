// The role workflow deliberately excludes issuing invitations or modifying
// account enrollment. Reuse the checked account, assignment and grant stores.
import { htmlHeaders, json } from '@duganlabs/basenative/headers';
import { bnEnrollment } from '@duganlabs/basenative/enrollment';
import { canAccessExperience, tenantExperience } from './experiences.js';
import { resolvePortalIdentity, singleCookie } from './portal-session.js';
import { tenantSessionRoutes } from './handoff.js';
import { adminDestination, currentAssignment } from './delegation.js';
import { ownerAssignments, teamAvailable } from './assignments.js';
import { TenantRequestError, readBoundedText } from './tenant-request.js';

const issuer = 'https://account.greenput.com';
const products = Object.freeze({
  basenative: { name: 'BaseNative', role: 'developer' },
});

// A destination must opt in here as well as in GreenPut's underlying
// assignment policy. Do not list an editor whose host is not served here.
export function roleReviewRequest(url, env) {
  if (env.GREENPUT_TEAM_REVIEW_ENABLED !== 'true') return false;
  const account = url.origin === issuer;
  const admin = Object.keys(products).some(site => url.origin === 'https://admin.' + site + '.com');
  if (!account && !admin) return false;
  if (url.pathname.startsWith('/_bn/fonts/')) return true;
  if (account) return url.pathname === '/join/workspaces'
    || Object.keys(products).some(site => url.pathname === '/join/' + site);
  return url.pathname === '/' || url.pathname === '/team';
}
const formCookie = '__Host-enrollment';
const privateHeaders = {
  'cache-control': 'private, no-store, no-transform', 'referrer-policy': 'same-origin',
  'x-robots-tag': 'noindex, nofollow, noarchive',
};
const missing = () => json({ error: 'not-found' }, 404);
const denied = () => json({ error: 'forbidden' }, 403);
const busy = () => json({ error: 'temporarily-unavailable' }, 503);
function product(tenant) {
  if (!tenant || !Object.hasOwn(products, tenant.siteId)) return null;
  const item = products[tenant.siteId];
  return tenant.domain === tenant.siteId + '.com' && tenant.registration === 'invite-only'
    && tenant.registrationRole === item.role ? item : null;
}
const sameForm = (request, cookie) => {
  const value = singleCookie(request, cookie);
  return /^[a-f0-9]{32}$/.test(value) ? value : null;
};

function render(request, { manifest, nonce, brandHref, cookieName = formCookie }, { title, context, links = [], sections, sidebar,
  error, notice, status = 200, destination }) {
  const existing = sameForm(request, cookieName);
  const csrf = existing ?? crypto.randomUUID().replaceAll('-', '');
  const body = bnEnrollment({ manifest, nonce, brandHref, path: new URL(request.url).pathname,
    title, context, links, error, notice, sections, sidebar, csrf });
  const headers = htmlHeaders(nonce, { allowScript: true, allowFonts: true, extra: privateHeaders });
  if (destination) {
    headers['referrer-policy'] = 'strict-origin';
    headers['content-security-policy'] = headers['content-security-policy'].replace(
      "form-action 'self'", "form-action 'self' https://" + destination);
  }
  if (!existing && status === 200 && !destination) {
    headers['set-cookie'] = cookieName + '=' + csrf + '; Secure; HttpOnly; SameSite=Strict; Path=/';
  }
  return new Response(request.method === 'HEAD' ? null : body, { status, headers });
}

function requireInput(ok, status = 400) {
  if (!ok) throw new TenantRequestError(status, 'invalid-request');
}

async function fields(request, commands, { cookieName = formCookie, maxBytes = 49152 } = {}) {
  requireInput(request.headers.get('origin') === new URL(request.url).origin, 403);
  requireInput(request.headers.get('content-type')?.split(';')[0] === 'application/x-www-form-urlencoded', 415);
  const data = new URLSearchParams(await readBoundedText(request, maxBytes));
  const csrf = sameForm(request, cookieName);
  requireInput(csrf && data.get('csrf') === csrf, 403);
  const command = data.get('command');
  requireInput(Object.hasOwn(commands, command));
  const expected = ['csrf', 'command', ...commands[command]];
  requireInput(data.size === expected.length && expected.every(key => data.getAll(key).length === 1));
  return Object.fromEntries(data);
}

const errorResponse = error => error instanceof TenantRequestError
  ? json({ error: error.message }, error.status) : busy();

// Share the bounded form and BaseNative response path. Each workflow keeps its own cookie.
export { fields as enrollmentFields, render as enrollmentResponse };

async function handoff(request, options, tenant) {
  const hostname = 'admin.' + tenant.domain;
  const endpoint = '/api/session/authorize-admin';
  const response = await tenantSessionRoutes(new Request(issuer + endpoint, {
    method: 'POST', headers: { origin: issuer, 'content-type': 'application/json', cookie: request.headers.get('cookie') },
    body: JSON.stringify({ hostname }),
  }), { ...options, tenant: tenantExperience('greenput', options.registry) });
  if (!response?.ok) throw new TenantRequestError(response?.status ?? 503, 'session-unavailable');
  const { action: url, proof } = await response.json();
  requireInput(url === 'https://' + hostname + '/api/session/claim' && /^[a-zA-Z0-9_-]{43}$/.test(proof), 503);
  return render(request, options, {
    title: 'Confirm sign-in', context: product(tenant).name, destination: hostname,
    links: [{ href: '/join/' + tenant.siteId, label: 'Cancel' }],
    sections: [{ title: hostname,
      description: 'Continue within one minute to start a 15-minute session on this site. You can cancel and return to this workspace.',
      forms: [{ action: url, proof, label: 'Confirm destination', button: 'Continue to ' + hostname }] }],
  });
}

// Keep business selection on the existing enrollment issuer. This view only
// projects explicit assignments, without opening GreenPut's owner-only app.
async function assignedSites(request, options) {
  const { portal, store, registry, adminEnabled, sessionKey } = options;
  if (adminEnabled !== true) return missing();
  if (!['GET','HEAD'].includes(request.method)) return json({ error: 'method-not-allowed' }, 405);
  if (!portal || !store || !sessionKey) return busy();
  try {
    const identity = await resolvePortalIdentity(request, portal);
    if (!identity) return render(request, options, {
      title: 'Sign in to continue', context: 'Assigned workspaces', status: 401,
      sections: [{ title: 'Verified GreenPut account required',
        description: 'Sign in through the GreenPut portal and then return to this page.',
        rows: [{ title: 'Check sign-in again', href: '/join/workspaces' }] }],
    });
    const rows = [];
    for (const [site, item] of Object.entries(products)) {
      const tenant = tenantExperience(site, registry);
      if (!product(tenant) || !teamAvailable(tenant, adminEnabled)) continue;
      const principal = await store.principal(tenant, identity);
      if (!await currentAssignment(portal.DB, tenant, principal, 'admin')) continue;
      rows.push({ title: item.name + ' administration', href: '/join/' + site,
        detail: 'Review your assignment' });
    }
    return render(request, options, {
      title: 'Assigned workspaces', context: 'GreenPut account',
      sections: [{ title: 'Site administration', rows,
        description: rows.length ? 'Select a site, then confirm your administrator sign-in there. Publication stays with the owner.'
          : 'You have no active administrator assignments.' }],
    });
  } catch (cause) { return errorResponse(cause); }
}

export async function teamPage(request, options) {
  const { tenant, principal, teamEnabled, adminEnabled } = options;
  const url = new URL(request.url);
  const action = '/team';
  if (!product(tenant) || url.origin !== 'https://admin.' + tenant.domain || url.pathname !== action || url.search
      || !teamAvailable(tenant, teamEnabled)) return missing();
  if (!principal?.owner) return denied();
  if (!['GET','HEAD','POST'].includes(request.method)) return json({ error: 'method-not-allowed' }, 405);
  const name = product(tenant).name;
  const base = { title: 'Administrator access', context: name,
    links: [{ href: '/', label: 'Site administration' }] };
  const role = 'This assignment permits administrator sign-in for ' + name + '.'
    + ' Only the owner can publish or manage administrators.';
  const input = label => ({ type: 'email', label, name: 'email', maxlength: 254, spellcheck: false });
  let notice, error, status = 200;
  try {
    const assignments = ownerAssignments(options);
    try {
      if (request.method === 'POST') {
        const data = await fields(request, { review: ['email'], confirm: ['email','confirmation'] });
        if (data.command === 'review') {
          const review = await assignments.review(data.email);
          const grant = review.decision === 'grant';
          return render(request, options, { ...base, sections: [{
            title: (grant ? 'Grant ' : 'End ') + name + ' administrator access?',
            description: (grant ? role : 'On the next request, this assignment will no longer authorize administration.')
              + ' Other roles are unchanged. Enter the same address to confirm. No message will be sent.',
            rows: [{ title: 'Review expires ' + displayTime(review.expires) },
              { title: 'Cancel and return to access review', href: action }],
            forms: [{ action, command: 'confirm', label: 'Confirm administrator change',
              fields: [input('Confirm email'), { name: 'confirmation', type: 'hidden', value: review.confirmation }],
              variant: grant ? 'primary' : 'destructive', button: grant ? 'Grant administrator access' : 'End administrator access' }],
          }] });
        }
        const result = await assignments.confirm(data.email, data.confirmation);
        notice = result === 'grant' ? 'Administrator access granted.' : 'Administrator access ended.';
      }
    } catch (cause) {
      if (!(cause instanceof TenantRequestError) || ![400,409].includes(cause.status)) throw cause;
      status = cause.status;
      error = 'Check the account address and start a fresh review. No change was made.';
    }
    const decisions = await assignments.activity();
    return render(request, options, { ...base, status, notice, error,
      sections: [{ title: 'Review one account',
        description: adminEnabled ? role + ' Use the verified GreenPut address to review a new or existing assignment.'
          : 'Administrator sign-in is disabled. You can still review and end an existing assignment.',
        forms: [{ action, command: 'review', label: 'Review administrator access',
          fields: [{ ...input('Account email'), invalid: !!error }], button: 'Review access' }] }],
      sidebar: [{ title: 'Recent decisions',
        description: decisions.length ? 'Up to 20 owner decisions for this site.' : 'No owner decisions recorded yet.',
        rows: decisions.map(row => ({ title: row.decision === 'grant' ? 'Access granted' : 'Access ended',
          detail: displayTime(row.occurred_at) })) }],
    });
  } catch (cause) { return errorResponse(cause); }
}

export async function enrollmentPage(request, config) {
  const url = new URL(request.url);
  // The account root is a separate, restricted dashboard. Keep the brand
  // link inside the current enrollment flow, including on confirmation pages.
  if (request.url === issuer + '/join/workspaces')
    return assignedSites(request, { ...config, brandHref: '/join/workspaces' });
  const match = /^\/join\/([a-z0-9-]+)$/.exec(url.pathname);
  if (!match || url.origin !== issuer || url.search) return missing();
  const options = { ...config, brandHref: '/join/' + match[1] };
  const { portal, store, registry } = options;
  const tenant = tenantExperience(match[1], registry);
  if (!product(tenant)) return missing();
  if (!['GET', 'HEAD', 'POST'].includes(request.method)) return json({ error: 'method-not-allowed' }, 405);
  if (!portal || !store) return busy();
  try {
    const identity = await resolvePortalIdentity(request, portal);
    if (!identity) return render(request, options, {
      title: 'Sign in to continue', context: product(tenant).name, status: 401,
      sections: [{ title: 'Verified GreenPut account required',
        description: 'Sign in through your GreenPut portal and verify your email address. Return here and check your sign-in to continue.',
        rows: [{ title: 'Check sign-in again', href: url.pathname }] }],
    });
    const principal = await store.principal(tenant, identity);
    if (!await currentAssignment(portal.DB, tenant, principal, 'admin')) return denied();
    const admin = tenant.routes.find(route => route.surface === 'admin');
    if (!adminDestination(tenant, admin, options.adminEnabled)) return missing();
    if (request.method === 'POST') {
      await fields(request, { admin: [] });
      return await handoff(request, options, tenant);
    }
    const name = product(tenant).name;
    return render(request, options, {
      title: name + ' administration', context: 'GreenPut account',
      links: [{ href: '/join/workspaces', label: 'Assigned workspaces' }],
      sections: [{
        title: 'Confirm workspace',
        description: 'Continue with your administrator assignment. Only the site owner can publish or manage administrators.',
        forms: [{ action: url.pathname, command: 'admin', label: 'Administrator sign-in', button: 'Open ' + name + ' administration' }],
      }],
    });
  } catch (cause) { return errorResponse(cause); }
}

const displayTime = value => new Date(value).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

export function administrationPage(request, options) {
  if (!['GET','HEAD'].includes(request.method)) return json({ error: 'method-not-allowed' }, 405);
  const { tenant, principal, teamEnabled } = options;
  if (!product(tenant) || !teamAvailable(tenant, teamEnabled)) return missing();
  if (!canAccessExperience(tenant, 'admin.' + tenant.domain, principal)) return render(request, options, {
    title: 'Administrator sign-in required', context: 'Site administration', status: 403,
    sections: [{ title: 'This workspace is restricted',
      description: 'Open your assigned workspaces to check access and confirm a new session.',
      rows: [{ title: 'Assigned workspaces', href: issuer + '/join/workspaces' }] }],
  });
  const rows = [];
  if (principal.owner) rows.push({ title: 'Review administrator access', href: '/team' });
  return render(request, options, {
    title: product(tenant).name + ' administration', context: 'Site administration',
    links: principal.owner ? [] : [{ href: issuer + '/join/workspaces', label: 'Assigned workspaces' }],
    sections: [{
      title: principal.owner ? 'Owner access' : 'Administrator assignment active',
      description: principal.owner ? 'Review access for this site only.' : 'Your session lasts up to 15 minutes. Publication and team changes are reserved for the owner.',
      rows, forms: principal.owner ? [] : [{ action: '/api/session/logout', command: 'logout', label: 'End workspace session', button: 'Sign out of this workspace' }],
    }],
  });
}
