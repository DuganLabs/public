// T361353. Editorial content never selects a recipient or an intake path.
import { allowedOwners, bnWorkspace, htmlHeaders } from '@duganlabs/basenative';
import { bnEnrollmentParts } from '@duganlabs/basenative/enrollment';
import { bnProjectInquiry } from '@duganlabs/basenative/project-inquiry';
import { PROJECT_INQUIRY as policy, publicProject } from '@duganlabs/greenput/project-inquiry';
import { canAccessExperience, TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { readBoundedText, TenantRequestError } from '@duganlabs/greenput/tenant-request';

const site = 'warrendugan';
const apex = 'https://warrendugan.com';
const admin = 'https://admin.warrendugan.com';
const path = '/inquiries';
const cookie = '__Host-project-inquiry';
const headers = {
  'cache-control': 'private, no-store, no-transform',
  'referrer-policy': 'same-origin',
  'x-robots-tag': 'noindex, nofollow, noarchive',
};
const fail = status => Response.json({ error: status === 404 ? 'not-found' : 'inquiry-unavailable' }, { status, headers });
export const inquiriesConfigured = (env, tenant) => env.WARRENDUGAN_INQUIRIES_ENABLED === 'true' && tenant === TENANT_EXPERIENCES[site] && env.TENANT_PUBLICATION_SITE === site && env.TENANT_LAUNCH_SITE === site && typeof env.LEADS?.fetch === 'function';
const allowed = (env, { tenant, entry, manifest }) => env.WARRENDUGAN_INQUIRIES_ENABLED === 'true'
  && env.TENANT_PUBLICATION_SITE === site && env.TENANT_LAUNCH_SITE === site
  && env.ALLOW_PREVIEW_HOST !== 'true' && typeof env.LEADS?.fetch === 'function'
  && env.GREENPUT_OWNER_ID && allowedOwners(env).length && (env.OWNER_AUTH_SECRET || (env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD))
  && tenant === TENANT_EXPERIENCES[site] && tenant.capabilities.includes('inquiries')
  && entry?.role === 'public_apex' && entry.customDomainActive && entry.hostname === tenant.domain
  && entry.canonicalOrigin === apex && (entry.slug ?? site) === site && entry.config?.status === 'published'
  && Number.isSafeInteger(entry.tenantId) && entry.tenantId === entry.config.tenantId
  && entry.config.manifest?.siteId === site && manifest?.siteId === site;
const token = () => crypto.randomUUID().replaceAll('-', '');
const formCookie = value => cookie + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=' + (value ? 1200 : 0);

async function digestOf(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
}

// A form rendered for one project cannot be posted under another project's URL.
const proof = async (csrf, pathname) => (await digestOf(csrf + ':' + pathname)).slice(0, 32);

async function command(request, fields) {
  const matches = (request.headers.get('cookie') || '').split(';').map(s => s.trim())
    .filter(pair => pair.startsWith(cookie + '='));
  const csrf = matches.length === 1 && matches[0].slice(cookie.length + 1);
  if (!csrf || !/^[a-f0-9]{32}$/.test(csrf) || request.headers.get('origin') !== new URL(request.url).origin) {
    throw new TenantRequestError(403, 'forbidden');
  }
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/x-www-form-urlencoded') {
    throw new TenantRequestError(415, 'form-required');
  }
  const data = new URLSearchParams(await readBoundedText(request, 16384));
  if (data.get('csrf') !== await proof(csrf, new URL(request.url).pathname)) throw new TenantRequestError(403, 'forbidden');
  if (data.size !== fields.length || fields.some(name => data.getAll(name).length !== 1)) {
    throw new TenantRequestError(422, 'invalid-request');
  }
  return Object.fromEntries(data);
}

async function call(env, entry, operation, data = {}) {
  const result = await env.LEADS.fetch('https://leads.internal/project-inquiries/' + operation, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...data, tenantId: entry.tenantId, source: site }),
  });
  const body = await result.json();
  if (!result.ok || body?.ok !== true) throw new TenantRequestError(result.ok ? 503 : result.status, 'unavailable');
  return body;
}

function projectSlug(request, env, context, prefix) {
  const url = new URL(request.url);
  if (url.origin !== apex || !url.pathname.startsWith(prefix) || !allowed(env, context)
      || !context.turnstileSiteKey) return null;
  return url.pathname.slice(prefix.length);
}

const pin = ({ entry, turnstileSiteKey }, slug) => ({ slug, siteKey: turnstileSiteKey, version: entry.config.version });

export async function projectInquiryLink(request, env, context) {
  const item = publicProject(context.manifest, projectSlug(request, env, context, '/articles/'));
  if (!item || !['GET', 'HEAD'].includes(request.method)) return null;
  try {
    const { digest } = await call(env, context.entry, 'ready', pin(context, item.slug));
    return /^[0-9a-f]{64}$/.test(digest) ? path + '/' + item.slug : null;
  } catch {
    return null;
  }
}

function render(context, data, { status = 200, csrf, challenge = false, head = false } = {}) {
  const { nonce, manifest } = context;
  // Only the interactive form allows scripts. Receipts and recovery stay script-free.
  const html = bnWorkspace({ nonce, manifest, ...data, privateApp: true });
  const extra = { ...headers, ...(csrf !== undefined ? { 'set-cookie': formCookie(csrf) } : {}) };
  return new Response(head ? null : html, { status, headers: htmlHeaders(nonce, { allowTurnstile: challenge, extra }) });
}

function recovery(context, item) {
  return render(context, {
    title: 'Project inquiry', error: 'Your inquiry was not submitted.',
    links: [item ? { href: '/articles/' + item.slug, label: 'Review the current project' } : { href: '/', label: 'Home' }],
    ...bnEnrollmentParts({ sections: [item ? {
      title: 'The publication changed',
      description: 'Check the current project before starting a new inquiry.',
    } : {
      title: 'This project is unavailable',
      description: 'This form is closed. Return to the home page to see what is available.',
    }] }),
  }, { status: item ? 409 : 404 });
}

export async function projectInquiryPage(request, env, context) {
  const slug = projectSlug(request, env, context, path + '/');
  if (!slug || new URL(request.url).search) return fail(404);
  const item = publicProject(context.manifest, slug);
  if (!item && request.method !== 'POST') return fail(404);
  if (!['GET', 'HEAD', 'POST'].includes(request.method)) return fail(405);
  const { entry, turnstileSiteKey, nonce } = context;
  const details = pin(context, slug);
  const common = {
    title: 'Project inquiry', context: 'Professional inquiries',
    links: [{ label: 'Back to project', href: '/articles/' + slug }],
  };
  try {
    if (request.method === 'POST') {
      const form = await command(request, [
        'csrf','version','digest','consent_version','email','question','consent','cf-turnstile-response',
      ]);
      // A valid open form can outlive a published hold, pause or replacement.
      // Keep unknown routes closed and never echo the question or either title.
      if (!item || form.version !== String(details.version)) return recovery(context, item);
      if (form.consent !== 'yes' || form.consent_version !== policy.version) throw new TenantRequestError(422, 'consent');
      await call(env, entry, 'submit', {
        ...details, digest: form.digest, csrf: form.csrf, purpose: policy.purpose,
        consent: true, consentVersion: policy.version, token: form['cf-turnstile-response'],
        ip: request.headers.get('cf-connecting-ip'), email: form.email.trim(), question: form.question.trim(),
      });
      return render(context, { ...common, notice: 'Inquiry submitted for review.',
        ...bnEnrollmentParts({ sections: [{ title: item.title,
          description: 'No email was sent. Submitting an inquiry does not guarantee a reply.' }] }),
      }, { csrf: '', status: 201 });
    }
    const { digest } = await call(env, entry, 'ready', details);
    if (!/^[0-9a-f]{64}$/.test(digest)) return fail(503);
    const csrf = token();
    const action = path + '/' + item.slug;
    return render(context, { ...common, content: bnProjectInquiry({
      action, title: item.title, csrf: await proof(csrf, action), version: details.version, digest, policy,
      siteKey: turnstileSiteKey, nonce,
    }) }, { csrf, challenge: true, head: request.method === 'HEAD' });
  } catch (error) {
    const status = error instanceof TenantRequestError ? error.status : 503;
    if (!item) return fail(404);
    if (status === 404 || request.method !== 'POST') return fail(status);
    // The binding reports the same conflict for a release change during
    // verification, a replay or the rate limit. Do not assume which one.
    if (status === 409) return render(context, {
      title: 'Project inquiry', error: 'The submission could not be confirmed.',
      links: [{ href: '/', label: 'Home' }],
      ...bnEnrollmentParts({ sections: [{ title: 'Check before trying again',
        description: 'If you already saw a confirmation, do not submit again. Otherwise, check back later for the current project.' }] }),
    }, { status });
    const message = status === 422 ? 'Check your email address, question, consent and bot check.'
      : 'The submission could not be confirmed. Reopen the project before trying again.';
    return render(context, { ...common, error: message,
      ...bnEnrollmentParts({ sections: [{ title: item.title, description: 'No automatic email is sent.' }] }),
    }, { status });
  }
}

// Tenant versions are immutable (0024). A slug alone cannot identify the
// publication a reader saw. Only resolve a current, verified public edition.
// Failure to establish the link must not make a pending question disappear.
async function publishedProjects(db, entry) {
  try {
    const row = await db.prepare(`SELECT c.manifest_json,c.manifest_sha256 FROM tenants t
      JOIN tenant_site_configs c ON c.tenant_id=t.id AND c.version=t.marketing_version
      JOIN tenant_hostnames h ON h.tenant_id=t.id AND h.role='public_apex'
      WHERE t.id=? AND t.slug=? AND t.coming_soon=0 AND c.version<>t.signup_version
        AND h.hostname=? AND h.ssl_status='active'
        AND c.status='published' AND c.published_at IS NOT NULL AND c.version=?`)
      .bind(entry.tenantId, site, entry.hostname, entry.config.version).first();
    if (!row || await digestOf(row.manifest_json) !== row.manifest_sha256) return null;
    const current = JSON.parse(row.manifest_json);
    if (JSON.stringify(current) !== JSON.stringify(entry.config.manifest)) return null;
    return current;
  } catch {
    return null;
  }
}

function publicationRow(view, version, row) {
  if (view && row.version !== version) return { title: 'Different revision published' };
  const item = view && publicProject(view, row.slug);
  return item ? { title: 'View current project', detail: item.title, href: apex + '/articles/' + item.slug, rel: 'noreferrer' }
    : { title: 'Publication unavailable' };
}

export async function reviewProjectInquiries(request, env, context) {
  const { tenant, principal, registry, entry } = context;
  const url = new URL(request.url);
  if (url.origin !== admin || url.pathname !== path || registry !== TENANT_EXPERIENCES
      || !allowed(env, context)) return fail(404);
  if (!canAccessExperience(tenant, url.hostname, principal) || principal?.owner !== true
      || !env.GREENPUT_OWNER_ID || principal.subject !== env.GREENPUT_OWNER_ID) return fail(403);
  if (!['GET', 'HEAD', 'POST'].includes(request.method)) return fail(405);
  if (url.search && (request.method === 'POST' || !/^\?after=[1-9]\d{0,14}$/.test(url.search))) return fail(400);
  try {
    if (request.method === 'POST') {
      const input = await command(request, ['csrf','command','id']);
      if (input.command !== 'review' || !/^[1-9]\d{0,14}$/.test(input.id)) return fail(400);
      await call(env, entry, 'review', { id: Number(input.id) });
      return new Response(null, { status: 303, headers: { ...headers, location: path } });
    }
    const after = Number(url.searchParams.get('after') ?? 0);
    const { rows, next } = await call(env, entry, 'queue', { after });
    const csrf = token();
    const projects = rows.length ? await publishedProjects(env.DB, entry) : null;
    const sections = rows.map(row => ({
      title: row.slug + ' · Revision ' + row.version,
      description: 'Received ' + row.at.slice(0, 16).replace('T', ' ') + ' UTC',
      rows: [publicationRow(projects, entry.config.version, row),
        { title: 'Unverified email address', detail: row.email }, { title: 'Question', detail: row.question }],
      forms: [{ action: path, command: 'review', label: 'Review inquiry ' + row.id, button: 'Mark reviewed',
        fields: [{ name: 'id', type: 'hidden', value: row.id }] }],
    }));
    if (!sections.length) sections.push({ title: 'No pending inquiries on this page' });
    return render(context, {
      title: 'Project inquiries', context: 'Owner review',
      links: [{ href: '/', label: 'Site publishing' },
        ...(next ? [{ href: path + '?after=' + next, label: 'Next inquiries' }] : []),
        ...(after ? [{ href: path, label: 'First inquiries' }] : []),
        { href: '/logout', label: 'Sign out' }],
      ...bnEnrollmentParts({ csrf: await proof(csrf, path), sections, sidebar: [{ title: 'Private review',
        description: 'Marking a question reviewed removes it from this queue. It sends no email and grants no marketing consent.',
      }] }),
    }, { csrf, head: request.method === 'HEAD' });
  } catch (error) {
    return fail(error instanceof TenantRequestError ? error.status : 503);
  }
}
