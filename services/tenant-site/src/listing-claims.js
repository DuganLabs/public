// Claim decisions are private owner records. They grant no role and never
// modify the directory, publish a badge or start a business relationship.
import { bnGroupedList, bnWorkspace, bnWorkspaceSection, htmlHeaders, json, validateSiteManifest } from '@duganlabs/basenative';
import { bnEnrollmentParts } from '@duganlabs/basenative/enrollment';
import { canAccessExperience, TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { ARTICLE_LIMITS, collectionManifest } from '@duganlabs/greenput/editorial-collections';
import { readBoundedText, TenantRequestError } from '@duganlabs/greenput/tenant-request';

const site = 'visitnorthwood';
const apex = 'https://visitnorthwood.com';
const origin = 'https://admin.visitnorthwood.com';
const action = '/claims';
const cookieName = '__Host-listing-form';
const fail = (status, error) => json({ error }, status);
const headers = {
  'cache-control': 'private, no-store, no-transform',
  'referrer-policy': 'same-origin',
  'x-robots-tag': 'noindex, nofollow, noarchive',
};

const reference = /^review_[0-9a-f]{16,64}$/;
const claimant = /^claimant_[0-9a-f]{16,64}$/;
const token = /^[0-9a-f]{32}$/;
// Use the exact live public collection projection, never a draft or a second filter.
function directoryListings(manifest, now = Date.now()) {
  const collection = collectionManifest(manifest, '/directory', {registry:TENANT_EXPERIENCES,now});
  const items = collection?.pages.find(page=>page.path==='/directory')?.sections[0]?.props?.items ?? [];
  return new Map(items.filter(item=>item.href?.startsWith('/articles/')).map(item=> {
    const slug=item.href.slice('/articles/'.length);
    return [slug,{...item,slug}];
  }));
}
const requireClaim = (ok, status = 409, code = 'review-changed') => {
  if (!ok) throw new TenantRequestError(status, code);
};
const fields = ['review_id','site_id','tenant_id','listing_slug','release_version',
  'manifest_sha256','claimant_ref','approved_at','expires_at'];
const scope = row => fields.map(field => row[field]);
const digest = async text => Array.from(new Uint8Array(await crypto.subtle.digest(
  'SHA-256', new TextEncoder().encode(text))), value => value.toString(16).padStart(2,'0')).join('');
// Any decision for this listing since the form opened requires fresh
// review, even if a competing claim was recorded and then withdrawn.
const decisions = `(SELECT count(*) FROM listing_claims h WHERE h.site_id=r.site_id
  AND h.tenant_id=r.tenant_id AND h.listing_slug=r.listing_slug)`;
// A pause or rollback can return to the same version and manifest hash.
// Pin open forms to the publishing generation as well as the evidence.
const fingerprint = (row, generation) => digest(JSON.stringify([...scope(row), row.decisions, generation]));
const date = value => new Date(value).toISOString().slice(0,16).replace('T',' ') + ' UTC';

const activeRelease = `FROM tenants t
    JOIN tenant_hostnames h ON h.tenant_id=t.id AND h.role='public_apex'
    JOIN tenant_site_configs c ON c.tenant_id=t.id AND c.version=t.marketing_version
    WHERE t.slug=? AND t.id=? AND t.coming_soon=0 AND c.version<>t.signup_version
      AND h.hostname='visitnorthwood.com' AND h.ssl_status='active'
      AND c.status='published' AND c.published_at IS NOT NULL`;

// Re-read the active public revision. The editor may point at a newer draft,
// and the pinned signup page is also a published page while the site is paused.
async function activeDirectory(db, entry) {
  const row = await db.prepare(`SELECT t.site_generation,c.version,c.manifest_json,c.manifest_sha256 ${activeRelease}`)
    .bind(site, entry.tenantId).first();
  if (!row || row.version !== entry.config.version || !Number.isSafeInteger(row.site_generation)) return null;
  requireClaim(row.manifest_sha256 === await digest(row.manifest_json));
  const source = JSON.parse(row.manifest_json);
  requireClaim(source.siteId === site && JSON.stringify(source) === JSON.stringify(entry.config.manifest));
  const listings = directoryListings(source);
  return {
    generation: row.site_generation, hash: row.manifest_sha256, slugs: [...listings.keys()],
    find: review => review.release_version === row.version && review.manifest_sha256 === row.manifest_sha256
      ? listings.get(review.listing_slug) : null,
  };
}

const currentEvidence = (row, at = Date.now()) => row && reference.test(row.review_id) && claimant.test(row.claimant_ref)
  && Number.isSafeInteger(row.approved_at) && Number.isSafeInteger(row.expires_at)
  && row.revoked_at === null && row.approved_at <= at && row.expires_at > at
  && Number.isFinite(new Date(row.expires_at).getTime());

// Display only. A former place cannot qualify a claim or link to a replacement.
// Read at most one page of archived revisions, never the current draft.
async function recordedPlaces(db, entry, claims, directory) {
  const places = new Map();
  const historical = claims.filter(c => c.present && currentEvidence(c) && !directory?.find(c)
    && Number.isSafeInteger(c.recorded_at) && currentEvidence(c, c.recorded_at));
  if (!historical.length) return places;
  const versions = [...new Set(historical.map(c => c.release_version))];
  let rows;
  try {
    const result = await db.prepare(`SELECT c.version,c.manifest_json,c.manifest_sha256,c.published_at
      FROM tenants t JOIN tenant_site_configs c ON c.tenant_id=t.id
      WHERE t.id=? AND t.slug=? AND c.version<>t.signup_version AND c.status='archived'
        AND c.published_at IS NOT NULL AND c.version IN (SELECT value FROM json_each(?))`)
      .bind(entry.tenantId, site, JSON.stringify(versions)).all();
    if (!Array.isArray(result.results)) return places;
    rows = result.results;
  } catch {
    return places; // Withdrawing an old decision never requires its former publication.
  }
  for (const row of rows) {
    try {
      if (row.manifest_sha256 !== await digest(row.manifest_json)) continue;
      const source = JSON.parse(row.manifest_json);
      const publishedAt = Date.parse(row.published_at);
      if (!Number.isFinite(publishedAt) || source.siteId !== site || !validateSiteManifest(source).valid) continue;
      for (const claim of historical) {
        if (claim.release_version !== row.version || claim.manifest_sha256 !== row.manifest_sha256
          || publishedAt > claim.recorded_at) continue;
        const listing = directoryListings(source, claim.recorded_at).get(claim.listing_slug);
        if (listing) places.set(claim, listing.place);
      }
    } catch {
      // A malformed revision must not hide unrelated decisions on the same page.
    }
  }
  return places;
}

async function decide(input, env, entry, owner) {
  const db = env.GREENPUT_DB;
  const id = input.id;
  if (input.command === 'withdraw') {
    // Withdrawal remains available after a listing or its evidence expires.
    requireClaim(token.test(id), 400, 'invalid-request');
    const result = await db.prepare(`UPDATE listing_claims SET withdrawn_at=?,withdrawn_by=?
      WHERE site_id=? AND tenant_id=? AND claim_id=? AND withdrawn_at IS NULL`)
      .bind(Date.now(), owner, site, entry.tenantId, id).run();
    requireClaim(result.meta.changes === 1);
    return;
  }
  requireClaim(reference.test(id), 400, 'invalid-request');
  const review = await db.prepare(`SELECT r.*,${decisions} AS decisions FROM listing_claim_reviews r
    WHERE site_id=? AND tenant_id=? AND review_id=?`).bind(site, entry.tenantId, id).first();
  requireClaim(currentEvidence(review));
  const directory = await activeDirectory(env.DB, entry);
  requireClaim(directory?.find(review) && input.revision === await fingerprint(review, directory.generation));
  const at = Date.now();
  // Copy only the exact evidence shown for review. A concurrent withdrawal
  // of evidence, conflicting claim or repeated POST cannot create a record.
  const result = await db.prepare(`INSERT INTO listing_claims
      (claim_id,${fields.join(',')},recorded_at,recorded_by)
    SELECT ?,${fields.join(',')},?,? FROM listing_claim_reviews r
      WHERE ${fields.map(field => field + '=?').join(' AND ')}
      AND revoked_at IS NULL AND approved_at<=? AND expires_at>? AND ${decisions}=?
    ON CONFLICT DO NOTHING`).bind(crypto.randomUUID().replaceAll('-',''), at, owner, ...scope(review), at, at, review.decisions).run();
  requireClaim(result.meta.changes === 1);
}

const hidden = (name,value) => ({ name, value, type: 'hidden' });
const pageSize = 8;
const queues = ['claims', 'reviews'];

function pageCursors(url) {
  if (url.search.length > 64) return null;
  const params = url.searchParams;
  if (url.search !== (params.size ? '?' + params : '') || params.size > queues.length) return null;
  for (const [key, cursor] of params) {
    if (!queues.includes(key) || params.getAll(key).length !== 1
      || !/^(older|newer)-[1-9]\d{0,15}$/.test(cursor)
      || !Number.isSafeInteger(Number(cursor.split('-')[1]))) return null;
  }
  return params;
}

// Numeric row positions break timestamp ties without putting evidence,
// claimant or decision references in URLs. Resolve the boundary inside the
// same scoped set on each read. A missing boundary produces no page.
async function queuePage(db, query, args, key, params) {
  const [direction, position] = (params.get(key) ?? '').split('-');
  const reverse = direction === 'newer';
  const order = reverse ? 'ASC' : 'DESC';
  const boundary = position ? `WHERE (stamp,position) ${reverse ? '>' : '<'}
    (SELECT stamp,position FROM eligible WHERE position=?)` : '';
  const { results } = await db.prepare(`WITH eligible AS (${query})
    SELECT * FROM eligible ${boundary} ORDER BY stamp ${order},position ${order} LIMIT ?`)
    .bind(...args, ...(position ? [Number(position)] : []), pageSize + 1).all();
  const rows = results.slice(0, pageSize);
  if (reverse) rows.reverse();
  const links = [];
  function link(label, row) {
    const next = new URLSearchParams(params);
    next.set(key, label.toLowerCase() + '-' + row.position);
    links.push({ title: label + ' ' + key, href: action + '?' + next + '#' + key });
  }
  if (rows.length) {
    if (reverse ? results.length > pageSize : position) link('Newer', rows[0]);
    if (reverse || results.length > pageSize) link('Older', rows.at(-1));
  }
  return { rows, links };
}

async function sectionsFor(env, entry, params, csrf) {
  const directory = await activeDirectory(env.DB, entry);
  const db = env.GREENPUT_DB;
  const at = Date.now();
  const claims = await queuePage(db, `SELECT c.*,c.rowid AS position,c.recorded_at AS stamp,
    r.review_id AS present,r.revoked_at
    FROM listing_claims c LEFT JOIN listing_claim_reviews r
    ON ${fields.map(field => 'r.' + field + '=c.' + field).join(' AND ')}
    WHERE c.site_id=? AND c.tenant_id=? AND c.withdrawn_at IS NULL`,
    [site, entry.tenantId], 'claims', params);
  const reviews = directory?.slugs.length ? await queuePage(db,
    `SELECT r.*,r.rowid AS position,r.approved_at AS stamp,${decisions} AS decisions
      FROM listing_claim_reviews r
      WHERE r.site_id=? AND r.tenant_id=? AND r.release_version=? AND r.manifest_sha256=?
        AND r.listing_slug IN (SELECT value FROM json_each(?))
        AND r.revoked_at IS NULL AND r.approved_at<=? AND r.expires_at>?
        AND typeof(r.approved_at)='integer' AND r.approved_at>=-9007199254740991
        AND typeof(r.expires_at)='integer' AND r.expires_at<=8640000000000000
        AND NOT EXISTS (SELECT 1 FROM listing_claims c WHERE c.review_id=r.review_id)
        AND NOT EXISTS (SELECT 1 FROM listing_claims c WHERE c.site_id=r.site_id AND c.tenant_id=r.tenant_id
          AND c.listing_slug=r.listing_slug AND c.withdrawn_at IS NULL)`,
    [site, entry.tenantId, entry.config.version, directory.hash, JSON.stringify(directory.slugs), at, at],
    'reviews', params) : { rows: [], links: [] };
  // Neither queue may present an approval that lapsed during a database
  // read or while preparing another form. Withdrawal remains available.
  const revisions = await Promise.all(reviews.rows.map(row => fingerprint(row, directory.generation)));
  const places = await recordedPlaces(env.DB, entry, claims.rows, directory);
  // The queues and publication live in separate stores. A pause, replacement
  // or rollback during these reads invalidates the pending review page, even
  // if it restores the same version. Keep the independent withdrawal cursor.
  const changed = directory && !await env.DB.prepare(`SELECT 1 ${activeRelease}
    AND t.site_generation=? AND c.version=? AND c.manifest_sha256=?`)
    .bind(site, entry.tenantId, directory.generation, entry.config.version, directory.hash).first();
  const renderedAt = Date.now();
  // Expiry can empty this page while other pages still have reviews. Keep
  // each surviving form paired with the fingerprint of its own evidence.
  const eligible = reviews.rows.map((review, index) => ({
    review, revision: revisions[index], listing: currentEvidence(review, renderedAt) && directory.find(review),
  })).filter(item => item.listing);
  const restart = new URLSearchParams(params);
  if (!claims.rows.length) restart.delete('claims');
  if (changed || !eligible.length) restart.delete('reviews');
  if (changed || restart.size !== params.size || (!eligible.length && reviews.links.length)) return { stale: true, content: bnWorkspaceSection('Page unavailable',
    bnGroupedList({ items: [{ title: 'Refresh listing claims', href: action + (restart.size ? '?' + restart : '') }] })) };

  const sections = [];
  for (const claim of claims.rows) {
    const valid = claim.present && currentEvidence(claim, renderedAt);
    const listing = valid && directory?.find(claim);
    // A newer release can change the place or remove this branch. Identify
    // the original decision without linking to a different or held listing.
    const path = typeof claim.listing_slug === 'string' && claim.listing_slug.length <= ARTICLE_LIMITS.slug
      && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(claim.listing_slug) ? '/articles/' + claim.listing_slug : null;
    const revision = Number.isSafeInteger(claim.release_version) && claim.release_version > 0 ? claim.release_version : null;
    const label = path && revision ? 'Withdraw claim for ' + path + ', revision ' + revision : 'Withdraw claim ' + claim.position;
    sections.push({
      title: listing ? listing.title + ' · Claim verified' : 'Inactive claim',
      description: listing ? listing.place + ' · Recorded at ' + date(claim.recorded_at) + '.'
        : 'This listing or evidence is no longer current. Withdraw this record before considering a replacement.',
      rows: [
        { title: 'Recorded listing' + (revision ? ' · Revision ' + revision : ''), detail: path || 'Unavailable' },
        ...(listing ? [] : [{ title: 'Recorded place', detail: (valid && places.get(claim)) || 'Unavailable' }]),
        { title: 'Claimant reference', detail: claimant.test(claim.claimant_ref) ? claim.claimant_ref : 'Unavailable' },
        { title: 'Review reference', detail: reference.test(claim.review_id) ? claim.review_id : 'Unavailable' },
      ],
      forms: [{ action, command: 'withdraw', label, button: 'Withdraw claim', buttonLabel: label,
        variant: 'ghost', fields: [hidden('id', claim.claim_id)] }],
    });
  }
  for (const { review, revision, listing } of eligible) {
    // The same listing can have several reviews. Use its queue position,
    // not a claimant or evidence reference, for direct button navigation.
    const label = 'Record verified claim for /articles/' + listing.slug + ', review ' + review.position;
    sections.push({
      title: listing.title, description: listing.place + ' · Published revision ' + review.release_version,
      rows: [{ title: 'Public listing', detail: '/articles/' + listing.slug },
        { title: 'Claimant reference', detail: review.claimant_ref },
        { title: 'Evidence valid until ' + date(review.expires_at), detail: review.review_id }],
      forms: [{ action, command: 'record', label, button: 'Record verified claim', buttonLabel: label,
        fields: [hidden('id', review.review_id), hidden('revision', revision)] }],
    });
  }
  if (!sections.length) sections.push({
    title: 'No claims to review',
    description: directory ? 'No current listing has approved evidence awaiting your decision.'
      : 'An active public directory is required before a claim can be recorded.',
  });
  const { content } = bnEnrollmentParts({ csrf, sections });
  if (eligible.length !== reviews.rows.length && reviews.links.length) {
    restart.delete('reviews');
    reviews.links = [{ title: 'Refresh listing claims', href: action + (restart.size ? '?' + restart : '') }];
  }
  if (claims.rows.length && eligible.length) {
    claims.links.push({ title: 'Jump to reviews', href: '#reviews' });
    reviews.links.push({ title: 'Back to claims', href: '#claims' });
  }
  if (reviews.links.length) content.splice(claims.rows.length, 0,
    bnWorkspaceSection('Pending reviews', bnGroupedList({ items: reviews.links, inset: false }), { target: 'reviews' }));
  if (claims.links.length) content.unshift(
    bnWorkspaceSection('Open claims', bnGroupedList({ items: claims.links, inset: false }), { target: 'claims' }));
  return { content };
}

function formToken(request) {
  const cookies = (request.headers.get('cookie') || '').split(';').map(v => v.trim())
    .filter(v => v.startsWith(cookieName + '='));
  const value = cookies.length === 1 && cookies[0].slice(cookieName.length + 1);
  return token.test(value) ? value : null;
}

async function command(request, csrf) {
  requireClaim(csrf && request.headers.get('origin') === origin, 403, 'forbidden');
  requireClaim(request.headers.get('content-type')?.split(';')[0].trim() === 'application/x-www-form-urlencoded',
    415, 'form-required');
  const data = new URLSearchParams(await readBoundedText(request, 1024));
  requireClaim(data.get('csrf') === csrf, 403, 'forbidden');
  const operation = data.get('command');
  requireClaim(['record','withdraw'].includes(operation), 400, 'invalid-request');
  const keys = ['csrf','command','id', ...(operation === 'record' ? ['revision'] : [])];
  requireClaim(data.size === keys.length && keys.every(key => data.getAll(key).length === 1), 400, 'invalid-request');
  return Object.fromEntries(data);
}

export async function listingClaimsPage(request, env, { tenant, principal, registry, entry, manifest, nonce }) {
  const url = new URL(request.url);
  if (url.origin !== origin || url.pathname !== action || (request.method === 'POST' && url.search) || env.ALLOW_PREVIEW_HOST === 'true'
    || env.VISITNORTHWOOD_CLAIMS_ENABLED !== 'true' || registry !== TENANT_EXPERIENCES
    || tenant !== registry[site] || tenant.registration !== 'owner-only'
    || !tenant.capabilities.includes('directory')) return fail(404, 'not-found');
  if (!canAccessExperience(tenant, url.hostname, principal) || principal.owner !== true
    || principal.subject !== env.GREENPUT_OWNER_ID) return fail(403, 'forbidden');
  if (!['GET','HEAD','POST'].includes(request.method)) return fail(405, 'method-not-allowed');
  if (!env.DB?.prepare || !env.GREENPUT_DB?.prepare || env.DB === env.GREENPUT_DB || env.GREENPUT_DB === env.HOUSEHOLD_DB || env.GREENPUT_DB === env.GAME_DB) {
    return fail(503, 'claims-unavailable');
  }
  if (entry?.canonicalOrigin !== apex || entry.hostname !== tenant.domain || entry.role !== 'public_apex'
    || !entry.customDomainActive || entry.slug !== site || entry.config?.status !== 'published'
    || !Number.isSafeInteger(entry.tenantId) || entry.config.tenantId !== entry.tenantId
    || manifest?.siteId !== site || entry.config.manifest?.siteId !== site) return fail(404, 'not-found');
  try {
    const existing = formToken(request);
    if (request.method === 'POST') {
      await decide(await command(request, existing), env, entry, principal.subject);
      return new Response(null, { status: 303, headers: { ...headers, location: action } });
    }
    const params = pageCursors(url);
    if (!params) return fail(404, 'not-found');
    const csrf = existing || crypto.randomUUID().replaceAll('-', '');
    const { stale, content } = await sectionsFor(env, entry, params, csrf);
    const body = bnWorkspace({
      manifest, nonce, privateApp: true, title: 'Listing claims', context: 'VisitNorthwood · Owner only',
      links: [{ href: '/', label: 'Site publishing' }, { href: '/logout', label: 'Sign out' }],
      content, error: stale ? 'The queue changed. Refresh to see the current records.' : undefined,
      sidebar: bnEnrollmentParts({ sections: [], sidebar: [{
        title: 'Owner review',
        description: 'Check the listing, claimant and approved evidence before recording a decision. Claims stay private. No one receives access, an account or a message. No reader information is shared.',
      }] }).sidebar,
    });
    const outgoing = htmlHeaders(nonce, { extra: headers });
    if (!existing) outgoing['set-cookie'] = cookieName + '=' + csrf + '; Secure; HttpOnly; SameSite=Strict; Path=/';
    return new Response(request.method === 'HEAD' ? null : body, { headers: outgoing, status: stale ? 409 : 200 });
  } catch (error) {
    if (error instanceof TenantRequestError && error.status === 409 && request.method === 'POST') {
      const body = bnWorkspace({
        manifest, nonce, privateApp: true, title: 'Review changed', context: 'VisitNorthwood · Owner only',
        links: [{ href: action, label: 'Review listing claims' }, { href: '/logout', label: 'Sign out' }],
        error: 'Your decision was not saved. Review the latest listing and evidence before trying again.',
        ...bnEnrollmentParts({ sections: [{ title: 'Listing claims',
          description: 'The listing, its evidence or another owner decision changed.' }] }),
      });
      return new Response(body, { status: 409, headers: htmlHeaders(nonce, { extra: headers }) });
    }
    if (error instanceof TenantRequestError) return fail(error.status, error.message);
    return fail(503, 'claims-unavailable');
  }
}
