// Only the primary platform owner can prepare a tenant. Use the existing
// generator in isolation. No route can attach a hostname or activate leads.
import { baseSecurityHeaders, htmlHeaders, json, validateBrand, withBrand } from '@duganlabs/basenative';
import { bnWorkspaceDirectory, evidencePage } from '@duganlabs/basenative/evidence';
import { enrollmentFields, enrollmentResponse } from './enrollment.js';
import { TENANT_EXPERIENCES, canAccessExperience, createExperienceRegistry, resolveExperience } from './experiences.js';
import { resolveExperiencePrincipal } from './invitations.js';
import { provisionTenantBusiness } from './onboarding.js';
import { memoryTenantConfigStore } from './tenant-config.js';
import { TenantRequestError } from './tenant-request.js';

const form = { cookieName: '__Host-preparation', maxBytes: 8192 };
const root = '/provision';
const browse = root + '?sites=latest';
const pageSize = 8;
const pagePattern = /^\?sites=(?:(older|newer)-([1-9]\d{0,15})|latest)$/;
// Scope the latest revision, never the latest matching revision. A change
// of platform operator must not rediscover a superseded copy of a site.
const operatorScope = 'created_by=? AND (prepared_by IS NULL OR prepared_by=?)';
const currentSite = `p.revision=(SELECT MAX(revision) FROM tenant_site_preparations WHERE slug=p.slug)
  AND ${operatorScope}`;
const privatePreview = 'https://private.greenput.com/preview/provision/';
const slugPattern = /^[a-z0-9][a-z0-9-]{0,22}[a-z0-9]$/;
const reserved = new Set([
  'admin',
  'account',
  'app',
  'www',
  'api',
  'demo',
  'docs',
  'private',
  'brand',
  'play',
  'mail',
  'portal',
  'assets',
  'status',
  'preview',
  'staging',
  'support',
  'auth',
  'billing',
  'login',
  'constructor',
  'prototype',
]);
const inputs = [
  { name: 'name', label: 'Business name', maxlength: 80 },
  { name: 'primary', label: 'Brand color in #rrggbb format', pattern: '#[0-9a-fA-F]{6}', maxlength: 7 },
  { name: 'headline', label: 'Signup headline', maxlength: 120 },
  {
    name: 'summary',
    label: 'Description (20–160 characters)',
    minlength: 20,
    maxlength: 160,
    multiline: true,
    rows: 3,
  },
];
const identifiers = [
  { name: 'slug', label: 'Site key (2–24 lowercase letters, numbers or hyphens)', maxlength: 24 },
  { name: 'domain', label: 'Proposed domain without www', maxlength: 245 },
];
const hidden = (name, value) => ({ name, value, type: 'hidden' });
const missing = () => json({ error: 'not-found' }, 404);
const denied = () => json({ error: 'forbidden' }, 403);

function check(ok, reason, status = 422) {
  if (!ok) throw new TenantRequestError(status, reason);
}

function generate(fields) {
  const { slug, domain, name, primary, headline, summary } = fields;
  check(
    slugPattern.test(slug) &&
      !reserved.has(slug) &&
      !Object.hasOwn(TENANT_EXPERIENCES, slug) &&
      !resolveExperience(slug + '.greenput.com'),
    'Choose a unique site key outside the reserved platform names.',
  );
  check(
    !reserved.has(domain.split('.')[0]) &&
      !Object.values(TENANT_EXPERIENCES).some((t) => domain === t.domain || domain.endsWith('.' + t.domain)),
    'Choose a separate business domain outside the portfolio.',
  );
  let tenant;
  try {
    tenant = createExperienceRegistry([{ siteId: slug, domain, platformAlias: true }])[slug];
  } catch {
    throw new TenantRequestError(422, 'Check the site key and domain. Omit protocols, paths and prefixes.');
  }
  const brand = { primary, mark: slug, description: summary };
  check(validateBrand(brand).length === 0, 'Check the six-digit brand color and description length.');
  const store = memoryTenantConfigStore();
  try {
    const result = provisionTenantBusiness(store, {
      tenantId: 1,
      slug,
      domain,
      name,
      brand,
      headline,
      idea: summary,
      signup: { enabled: true, doubleOptIn: { enabled: true } },
    });
    return { tenant, manifest: result.manifest };
  } catch {
    throw new TenantRequestError(422, 'Review the business information and brand color. Use plain text only.');
  }
}

function normalize(data) {
  const safe = {};
  for (const { name, maxlength } of [...inputs, ...identifiers]) {
    const text = data[name]?.trim();
    check(
      text && text.length <= maxlength && !/[<>\u0000-\u001f]/.test(text),
      'Complete every field with plain text within the stated limits.',
    );
    safe[name] = text;
  }
  safe.domain = safe.domain.toLowerCase();
  return safe;
}

function restore(row) {
  const saved = JSON.parse(row.manifest_json);
  const hero = saved.pages[0].sections[0].props;
  const fields = normalize({
    slug: row.slug,
    domain: row.domain,
    name: saved.siteName,
    primary: saved.brand.primary,
    headline: hero.headline,
    summary: hero.subheadline,
  });
  const generated = generate(fields);
  check(JSON.stringify(generated.manifest) === row.manifest_json, 'Site definition needs review.', 409);
  return { ...generated, fields };
}

async function checksum(parts, length) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(parts)));
  return Array.from(new Uint8Array(digest, 0, length), (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

// Keep the admin form's snapshot separate from the reference the owner
// must read in private preview. Neither checksum grants access.
function formSnapshot(row) {
  return checksum([
    'preparation-form-v1', row.slug, row.domain, row.revision, row.created_at, row.manifest_json,
    row.created_by, row.prepared_by, row.prepared_at, row.correction,
  ], 32);
}

function previewReference(row) {
  return checksum([
    'preparation-v1',
    row.slug,
    row.domain,
    row.revision,
    row.created_at,
    row.manifest_json,
  ], 6);
}

// Resolve known dynamic tenants and reserved producer/consumer hostnames
// at the moment of each write. A proposal never proves domain ownership.
function conflicts(tenant) {
  const hosts = tenant.routes.map((r) => r.hostname);
  return {
    where: `NOT EXISTS (SELECT 1 FROM tenants WHERE lower(slug)=? OR lower(domain)=?)
      AND NOT EXISTS (SELECT 1 FROM tenant_hostnames WHERE lower(hostname) IN (${hosts.map(() => '?').join(',')}))
      AND NOT EXISTS (SELECT 1 FROM tenant_site_preparations WHERE domain=? AND slug<>?)`,
    args: [tenant.siteId, tenant.domain, ...hosts, tenant.domain, tenant.siteId],
  };
}

async function change(db, actor, current, data) {
  const conflict =
    'The revision, site key or domain is no longer available. Reload and review the latest site.';
  const revision = current?.revision ?? 0;
  check(data.revision === String(revision), conflict, 409);
  const correcting = data.command === 'correct';
  const confirming = data.command === 'prepare' || data.command === 'confirm-correction';
  check(correcting === (current?.prepared_at != null), conflict, 409);
  if (confirming) {
    check((data.command === 'confirm-correction') === !!current.correction, conflict, 409);
    if (current.correction)
      check(
        data.previewRef.toUpperCase() === (await previewReference(current)),
        'Preview the latest draft and enter its reference before confirming.',
        409,
      );
  }
  const { tenant, manifest } =
    confirming || correcting
      ? restore(current)
      : generate(normalize(current ? { ...data, slug: current.slug, domain: current.domain } : data));
  const { where, args } = conflicts(tenant);
  // Recheck the selected row inside the write, including for ordinary edits.
  // Replacing a row at the same revision must invalidate the old form.
  const latest = current
    ? `EXISTS (SELECT 1 FROM tenant_site_preparations p WHERE p.slug=? AND p.revision=?
        AND p.domain=? AND p.created_at=? AND p.manifest_json=? AND p.prepared_at IS ? AND ${currentSite})`
    : 'NOT EXISTS (SELECT 1 FROM tenant_site_preparations WHERE slug=?)';
  const expected = current
    ? [current.slug, revision, current.domain, current.created_at, current.manifest_json, current.prepared_at, actor, actor]
    : [tenant.siteId];
  let result;
  if (correcting) {
    // Copy the stored bytes only if the same locked row is still latest.
    result = await db
      .prepare(
        `INSERT INTO tenant_site_preparations
          (slug,revision,domain,manifest_json,created_by,created_at)
        SELECT slug,revision+1,domain,manifest_json,?,? FROM tenant_site_preparations
        WHERE slug=? AND revision=? AND ${latest} AND ${where}`,
      )
      .bind(
        actor,
        Date.now(),
        tenant.siteId,
        revision,
        ...expected,
        ...args,
      )
      .run();
  } else if (confirming) {
    result = await db
      .prepare(
        `UPDATE tenant_site_preparations SET prepared_by=?,prepared_at=?
        WHERE slug=? AND revision=? AND prepared_at IS NULL AND ${latest} AND ${where}`,
      )
      .bind(
        actor,
        Date.now(),
        tenant.siteId,
        revision,
        ...expected,
        ...args,
      )
      .run();
  } else {
    result = await db
      .prepare(
        `INSERT INTO tenant_site_preparations
          (slug,revision,domain,manifest_json,created_by,created_at)
        SELECT ?,?,?,?,?,? WHERE ${latest} AND ${where}`,
      )
      .bind(
        tenant.siteId,
        revision + 1,
        tenant.domain,
        JSON.stringify(manifest),
        actor,
        Date.now(),
        ...expected,
        ...args,
      )
      .run();
  }
  check(result.meta.changes === 1, conflict, 409);
  return new Response(null, {
    status: 303,
    headers: {
      ...baseSecurityHeaders(),
      location: root + '/' + tenant.siteId,
      'cache-control': 'private, no-store',
      'x-robots-tag': 'noindex, nofollow',
    },
  });
}

function planning(row, submitted, snapshot) {
  const existing = row && restore(row);
  const slug = row?.slug;
  const action = slug ? root + '/' + slug : root;
  const fields = (row ? inputs : [...identifiers, ...inputs]).map((f) => ({
    ...f,
    value: submitted?.[f.name] ?? existing?.fields[f.name] ?? '',
  }));
  const selection = [hidden('revision', row?.revision ?? 0)];
  if (row) selection.push(hidden('snapshot', snapshot));
  const edit = {
    title: slug ? 'Revise signup copy and brand' : 'New business',
    description: 'Use approved public information only. No services, accounts or permissions are created.',
    forms: [
      {
        action,
        command: 'stage',
        label: 'Stage site',
        button: slug ? 'Save revision' : 'Create private draft',
        fields: [...selection, ...fields],
      },
    ],
  };
  if (!row) return [edit];
  const ready = row.prepared_at !== null;
  const summary = {
    title: existing.fields.name,
    description:
      'Revision ' +
      row.revision +
      ' · ' +
      (ready ? 'Prepared for review' : 'Private draft') +
      '. Domain ownership is unverified. All addresses are inactive.',
    rows: [
      {
        title: ready ? 'Preview prepared revision ' + row.revision : 'Preview the draft',
        href: privatePreview + slug,
      },
      { title: 'Proposed addresses', detail: existing.tenant.routes.map((r) => r.hostname).join(' · ') },
      { title: 'Signup only', detail: 'Email verification required. Registration stays owner only.' },
    ],
  };
  if (ready)
    return [
      summary,
      {
        title: 'Activation pending',
        description:
          'Review domain ownership, routing, disclosures, delivery and customer authorization before activation. Nothing has been published.',
      },
      {
        title: 'Correct this site',
        description:
          'Copy revision ' + row.revision + ' into a new private draft. The prepared revision stays locked.',
        forms: [
          {
            action,
            command: 'correct',
            label: 'Correct prepared site',
            button: 'Start correction',
            fields: selection,
          },
        ],
      },
    ];
  if (row.correction)
    return [
      summary,
      edit,
      {
        title: 'Confirm correction',
        description:
          'Save any changes first. Open the private preview and enter the reference for revision ' +
          row.revision +
          '. Confirmation locks the draft without publishing it.',
        forms: [
          {
            action,
            command: 'confirm-correction',
            label: 'Confirm correction',
            button: 'Prepare revision ' + row.revision,
            fields: [
              ...selection,
              {
                name: 'previewRef',
                label: 'Preview reference',
                maxlength: 12,
                minlength: 12,
                pattern: '[0-9A-Fa-f]{12}',
              },
            ],
          },
        ],
      },
    ];
  return [
    summary,
    {
      title: 'Confirm preparation',
      description:
        'Lock this revision for review. This action does not publish the site or enable lead routing.',
      forms: [
        {
          action,
          command: 'prepare',
          label: 'Confirm preparation',
          button: 'Prepare revision ' + row.revision,
          fields: selection,
        },
      ],
    },
    edit,
  ];
}

// A position is a temporary lookup for a page boundary. Only current rows
// for the signed-in operator can anchor a page. Keep the original sort
// (newest first, ascending site key for ties) in both directions.
async function sitePage(db, actor, cursor) {
  const reverse = cursor?.[1] === 'newer';
  const anchor = cursor?.[2];
  const boundary = anchor
    ? `WHERE (-created_at,slug) ${reverse ? '<' : '>'}
       (SELECT -created_at,slug FROM latest WHERE position=?)`
    : '';
  const { results } = await db
    .prepare(
      `WITH latest AS (
        SELECT p.rowid AS position,p.slug,p.domain,p.revision,p.prepared_at,p.created_at
        FROM tenant_site_preparations p WHERE ${currentSite}
      ) SELECT * FROM latest ${boundary}
        ORDER BY created_at ${reverse ? 'ASC' : 'DESC'},slug ${reverse ? 'DESC' : 'ASC'} LIMIT ?`,
    )
    .bind(actor, actor, ...(anchor ? [Number(anchor)] : []), pageSize + 1)
    .all();
  const items = results.slice(0, pageSize);
  if (reverse) items.reverse();
  const rows = items.map((item) => ({
    title: item.domain,
    href: root + '/' + item.slug,
    detail: 'Revision ' + item.revision + (item.prepared_at === null ? ' · Draft' : ' · Prepared'),
  }));
  if (cursor && rows.length) {
    if (reverse ? results.length > pageSize : anchor)
      rows.unshift({ title: 'Newer sites', href: root + '?sites=newer-' + items[0].position });
    if (reverse || results.length > pageSize)
      rows.push({ title: 'Older sites', href: root + '?sites=older-' + items.at(-1).position });
  }
  return rows;
}

async function preparationPage(request, env, { principal, manifest, preview, nonce, slug, viewing, cursor }) {
  if (!['GET', 'HEAD'].includes(request.method) && (viewing || request.method !== 'POST'))
    return json({ error: 'method-not-allowed' }, 405);
  const db = env.DB;
  if (!db?.prepare) return json({ error: 'preparation-unavailable' }, 503);
  if (slug && !slugPattern.test(slug)) return missing();
  const row =
    slug &&
    (await db
      .prepare(
        `SELECT p.*, EXISTS (
      SELECT 1 FROM tenant_site_preparations prior
      WHERE prior.slug=p.slug AND prior.revision<p.revision AND prior.prepared_at IS NOT NULL
    ) AS correction FROM tenant_site_preparations p WHERE p.slug=? AND ${currentSite}`,
      )
      .bind(slug, principal.subject, principal.subject)
      .first());
  if (slug && !row) return missing();
  if (viewing) {
    const { manifest } = restore(row);
    if (row.correction && row.prepared_at === null) {
      // Keep the private reference in an existing informational preview field.
      // The public-preview renderer deliberately discards arbitrary section types.
      const hero = manifest.pages[0].sections.find(section => section.type === 'hero');
      hero.props.eyebrow = 'Review revision ' + row.revision + ' · Preview reference ' + (await previewReference(row));
    }
    return preview({ draft: true, manifest }, '/', nonce, request.method === 'HEAD');
  }
  const snapshot = row ? await formSnapshot(row) : null;
  let submitted,
    error,
    status = 200;
  if (request.method === 'POST') {
    try {
      const keys = (row ? inputs : [...identifiers, ...inputs]).map((f) => f.name);
      const selection = row ? ['revision', 'snapshot'] : ['revision'];
      submitted = await enrollmentFields(request, {
        stage: [...selection, ...keys],
        ...(row
          ? {
              prepare: selection,
              correct: selection,
              'confirm-correction': [...selection, 'previewRef'],
            }
          : {}),
      }, form);
      check(!row || submitted.snapshot === snapshot, 'The selected site or revision changed. Review it again.', 409);
      return await change(db, principal.subject, row, submitted);
    } catch (cause) {
      if (!(cause instanceof TenantRequestError)) throw cause;
      if (![409, 422].includes(cause.status)) return json({ error: cause.message }, cause.status);
      error = cause.message;
      status = cause.status;
    }
  }
  const rows = await sitePage(db, principal.subject, cursor);
  const links = [
    { href: root, label: 'New site' },
    ...(env.STUDIO_OPERATIONS_ENABLED === 'true' ? [{ href: '/workspaces', label: 'Workspaces' }] : []),
    { href: '/', label: 'Administration' },
  ];
  const context = 'GreenPut administration';
  if (cursor) {
    const stale = Boolean(cursor[2] && !rows.length);
    const brand = withBrand({ brand: manifest.brand, name: manifest.siteName, domain: 'greenput.com' });
    const content = bnWorkspaceDirectory({ title: 'Private drafts and prepared sites',
      description: stale ? 'This page has changed. Return to the latest sites.' : 'Latest revision of each site, newest first. All addresses are inactive.',
      items: stale ? [{ title: 'View latest sites', href: browse }] : rows,
      empty: 'No sites prepared yet.' });
    return new Response(request.method === 'HEAD' ? null : evidencePage(brand, {
      nonce, path: root, title: 'Site preparations', context, links, content,
    }), { status: stale ? 409 : 200, headers: htmlHeaders(nonce, { allowFonts: true, extra: {
      'cache-control': 'private, no-store, no-transform', 'x-robots-tag': 'noindex, nofollow, noarchive',
      'referrer-policy': 'no-referrer',
    } }) });
  }
  if (rows.length) links.splice(1, 0, { href: browse, label: 'Browse sites' });
  return enrollmentResponse(request, { manifest, nonce, brandHref: 'https://private.greenput.com/', cookieName: form.cookieName }, {
    title: 'Site preparation',
    context,
    status,
    error,
    links,
    sections: planning(row, status === 422 ? submitted : null, snapshot),
    sidebar: [
      {
        title: 'Recent sites',
        description: rows.length ? 'Choose Browse sites to see all preparations.' : 'No sites prepared yet.',
        rows,
      },
    ],
  });
}

// Match only the reserved GreenPut routes. Neither a generated manifest
// nor the proposed domain is a source of identity or routing policy.
export async function preparationRoute(request, env, { store, preview, nonce }) {
  const url = new URL(request.url);
  const viewing = url.origin === 'https://private.greenput.com';
  const path = viewing ? /^\/preview\/provision\/([a-z0-9-]+)$/ : /^\/provision(?:\/([a-z0-9-]+))?$/;
  const match = path.exec(url.pathname);
  const cursor = !viewing && url.pathname === root && ['GET', 'HEAD'].includes(request.method) && pagePattern.exec(url.search);
  if (!match || (url.search && (!cursor || (cursor[2] && !Number.isSafeInteger(Number(cursor[2]))))) || (!viewing && url.origin !== 'https://admin.greenput.com') ||
      env.GREENPUT_PROVISIONING_ENABLED !== 'true' || env.ALLOW_PREVIEW_HOST === 'true') return missing();
  const policy = resolveExperience(url.hostname);
  const tenant = TENANT_EXPERIENCES.greenput;
  if (policy?.tenant !== tenant || policy.route.surface !== (viewing ? 'private' : 'admin')) return missing();
  try {
    const principal = await resolveExperiencePrincipal(request, tenant, {
      ownerEnv: env, ownerSubject: env.GREENPUT_OWNER_ID,
    });
    if (!principal?.owner || !canAccessExperience(tenant, url.hostname, principal)) return denied();
    if (!env.DB?.prepare || !store?.getActiveByHostname) return json({ error: 'preparation-unavailable' }, 503);
    const entry = await store.getActiveByHostname(tenant.domain);
    if (entry?.hostname !== tenant.domain || entry.role !== 'public_apex' ||
        entry.canonicalOrigin !== 'https://' + tenant.domain || entry.config?.status !== 'published' ||
        entry.config.manifest?.siteId !== tenant.siteId || (entry.slug ?? tenant.siteId) !== tenant.siteId ||
        (entry.config.slug ?? tenant.siteId) !== tenant.siteId) return missing();
    if (viewing) {
      const host = await store.getActiveByHostname(url.hostname);
      if (host?.hostname !== url.hostname || host.role !== 'private_owner' || host.tenantId !== entry.tenantId ||
          host.config?.status !== 'published' || host.config.manifest?.siteId !== tenant.siteId) return missing();
    }
    return await preparationPage(request, env, {
      principal, viewing, preview, nonce, cursor, slug: match[1], manifest: entry.config.manifest,
    });
  } catch {
    return json({ error: 'preparation-unavailable' }, 503);
  }
}
