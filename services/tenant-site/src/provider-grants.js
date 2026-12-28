// A site owner is not implicitly a GreenPut business user. Both the
// deployment mapping and the current workspace authority are required.
import { bnWorkspace, htmlHeaders, json } from '@duganlabs/basenative';
import { bnEnrollmentParts } from '@duganlabs/basenative/enrollment';
import { bnRelationship } from '@duganlabs/basenative/relationship';
import { canAccessExperience, TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { createGovernance } from '@duganlabs/greenput/governance';
import { readBoundedText, TenantRequestError } from '@duganlabs/greenput/tenant-request';

const host = 'admin.hipowerinc.com';
const origin = 'https://' + host;
const action = '/provider-grants';
const cookie = '__Host-provider-form';
const grantPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const opaque = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const labels = { firstName: 'First name', lastName: 'Last name', email: 'Email address', phone: 'Verified phone' };
const purposes = {
  quote: 'Prepare a quote', booking: 'Arrange a booking', service: 'Provide a service',
  transaction: 'Complete a transaction', accounting: 'Manage accounting', warranty: 'Handle a warranty',
};

export function providerGrantsConfigured(env, tenant, registry = TENANT_EXPERIENCES) {
  return env.GREENPUT_PROVIDER_GRANTS_ENABLED === 'true' && providerMapped(env, tenant, registry);
}

// A mapping alone does not grant either feature or establish active membership.
export function providerMapped(env, tenant, registry) {
  const operator = env.GREENPUT_PROVIDER_OPERATOR;
  return env.ALLOW_PREVIEW_HOST !== 'true'
    && registry === TENANT_EXPERIENCES && tenant === registry.hipowerinc
    && tenant.registration === 'owner-only' && tenant.projectMode === 'business'
    && typeof env.GREENPUT_OWNER_ID === 'string' && !!env.GREENPUT_OWNER_ID
    && env.GREENPUT_OWNER_ID === operator?.subject && opaque(operator.actorId) && opaque(operator.workspaceId)
    && operator.workspaceId === env.TENANT_WORKSPACES?.hipowerinc;
}

export function providerGrantsAvailable(env, tenant, registry, principal) {
  return providerGrantsConfigured(env, tenant, registry)
    && canAccessExperience(tenant, host, principal) && principal.owner === true
    && principal.subject === env.GREENPUT_OWNER_ID;
}

const check = (ok, status = 400) => {
  if (!ok) throw new TenantRequestError(status, 'request-declined');
};

// Bind the browser's host-only form cookie to its reviewed action and
// operator. The cookie contains no identifier, purpose or profile value.
async function stamp(token, operator, grantId = '', purpose = '') {
  const data = JSON.stringify([token, operator.subject, operator.actorId, operator.workspaceId, grantId, purpose]);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data))),
    b => b.toString(16).padStart(2, '0')).join('');
}

async function submission(request, operator) {
  check(request.headers.get('origin') === origin, 403);
  check(request.headers.get('content-type')?.split(';')[0].trim() === 'application/x-www-form-urlencoded', 415);
  const data = new URLSearchParams(await readBoundedText(request, 1024));
  const lookup = data.get('command') === 'review';
  const keys = lookup ? ['command','csrf','grantId'] : ['action','token','grantId','purpose'];
  const selected = data.getAll('fields');
  check(data.size === keys.length + (lookup ? 0 : selected.length)
    && keys.every(key => data.getAll(key).length === 1));
  const grantId = data.get('grantId');
  const purpose = data.get('purpose');
  check(lookup || (data.get('action') === 'read' && Object.hasOwn(purposes, purpose)));
  const token = data.get(lookup ? 'csrf' : 'token');
  const values = (request.headers.get('cookie') || '').split(';').map(value => value.trim())
    .filter(value => value.startsWith(cookie + '='));
  check(values.length === 1 && grantPattern.test(token)
    && values[0] === cookie + '=' + await stamp(token, operator, lookup ? '' : grantId, lookup ? '' : purpose), 403);
  check(grantPattern.test(grantId), 422);
  return { lookup, grantId, purpose, fields: selected };
}

const guidance = [{
  title: 'Use only what you need',
  description: 'Each read is logged. Use the selected details only for the approved purpose. Do not copy, export or share them.',
}];

function lookupForm(csrf, invalid) {
  return bnEnrollmentParts({ csrf, sidebar: guidance, sections: [{
    title: 'Review a grant', description: 'Enter the reference for one ordinary grant. Grant & Keep records are excluded.',
    forms: [{ command: 'review', action, label: 'Review a grant', button: 'Review grant', fields: [{
      name: 'grantId', label: 'Grant reference', type: 'text', maxlength: 36, pattern: grantPattern.source, invalid,
    }] }],
  }] });
}

function choices(token, grantId, review, invalid) {
  return bnRelationship({ action, token, sidebar: guidance, sections: [{
    title: purposes[review.purpose],
    description: 'Access ends ' + new Date(review.expiresAt).toISOString().slice(0,16).replace('T',' ') + ' UTC.',
    forms: [{
      title: 'Select the details needed', description: 'Choose at least one item for this purpose.',
      command: 'read', button: 'View selected details', name: 'fields', multiple: true, invalid,
      values: { grantId, purpose: review.purpose },
      choices: review.fields.map(value => ({ value, label: labels[value] })),
    }],
  }] });
}

export async function providerGrantsPage(request, env, { tenant, registry, principal, manifest, nonce }) {
  const url = new URL(request.url);
  if (url.origin !== origin || url.pathname !== action || url.search || manifest?.siteId !== 'hipowerinc'
    || !providerGrantsAvailable(env, tenant, registry, principal)) return json({ error: 'not-found' }, 404);
  if (!['GET','HEAD','POST'].includes(request.method)) return json({ error: 'method-not-allowed' }, 405);
  const operator = env.GREENPUT_PROVIDER_OPERATOR;
  const token = crypto.randomUUID();
  async function render(view, { status = 200, error, grantId, purpose, clear = false } = {}) {
    const body = bnWorkspace({ manifest, nonce, privateApp: true, title: 'Provider grants', context: 'HiPowerInc · Business access',
      links: [{ href: action, label: 'Start over' }, { href: '/', label: 'Administration' }, { href: '/logout', label: 'Sign out' }],
      ...view, error });
    const headers = htmlHeaders(nonce, { extra: {
      'cache-control': 'private, no-store, no-transform', 'referrer-policy': 'same-origin',
      'x-robots-tag': 'noindex, nofollow, noarchive',
    } });
    headers['set-cookie'] = cookie + '=' + (clear ? '' : await stamp(token, operator, grantId, purpose))
      + '; Secure; HttpOnly; Path=/; SameSite=Strict; Max-Age=' + (clear ? 0 : 300);
    return new Response(request.method === 'HEAD' ? null : body, { status, headers });
  }
  try {
    const db = env.GREENPUT_DB;
    check(db?.prepare && db?.batch && db !== env.DB && env.LEADS?.fetch, 503);
    const reader = createGovernance({ db, leads: env.LEADS }).provider({
      actorId: operator.actorId, workspaceId: operator.workspaceId, source: tenant.siteId,
    });
    if (request.method !== 'POST') {
      await reader.authorize();
      return render(lookupForm(token));
    }
    const { lookup, grantId, purpose, fields } = await submission(request, operator);
    if (lookup || !fields.length) {
      const review = await reader.review(grantId);
      return render(choices(token, grantId, review, !lookup), {
        grantId, purpose: review.purpose, status: lookup ? 200 : 422,
        error: lookup ? undefined : 'Choose at least one detail for this purpose.',
      });
    }
    const details = await reader.read({ grantId, purpose, fields });
    return render(bnRelationship({ sidebar: guidance, sections: [{
      title: purposes[purpose], description: 'Access recorded. Close this page when you finish.',
      items: fields.map(name => ({ title: labels[name], detail: details[name] || 'Unavailable' })),
    }] }), { clear: true });
  } catch (error) {
    const status = error instanceof TenantRequestError ? error.status
      : [403,429].includes(error?.status) ? error.status : 503;
    if (status === 422) return render(lookupForm(token, true), { status, error: 'Enter a valid grant reference.' });
    const message = status === 429 ? 'The workspace read limit was reached. Try again later.'
      : status === 503 ? 'Business access could not be verified. Try again later.'
      : 'This request could not be authorized. Start over with a current grant.';
    return render(bnRelationship({ sections: [{ title: 'Details unavailable', description: message }] }), { status, clear: true });
  }
}
