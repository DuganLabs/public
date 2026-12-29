// An archive release attaches a reviewed scan to a live, sourced article.
// The article editor cannot supply a file, its origin, or evidence of rights.
import { baseSecurityHeaders, bnWorkspace, htmlHeaders } from '@duganlabs/basenative';
import { bnEnrollmentParts } from '@duganlabs/basenative/enrollment';
import { archiveWindowOpen, readArchiveCatalog, readArchiveImage } from '@duganlabs/greenput/archive-media';
import { editorialRecord, collectionManifest, COLLECTION_ARTICLE_LIMITS } from '@duganlabs/greenput/editorial-collections';
import { TENANT_EXPERIENCES, canAccessExperience } from '@duganlabs/greenput/experiences';
import { readBoundedText, TenantRequestError } from '@duganlabs/greenput/tenant-request';
import { releasePolicy } from './publication-access.js';

const host = 'warrenmd.com';
const home = 'https://' + host;
const admin = 'https://admin.' + host;
const path = '/archive';
const cookieName = '__Host-archive-form';
const privateHeaders = {
  'cache-control': 'private, no-store, no-transform', 'x-robots-tag': 'noindex, nofollow, noarchive',
  'referrer-policy': 'same-origin',
};
const kinds = new Map([['photograph', 'Photographs'], ['map', 'Maps'], ['document', 'Documents']]);
const categoryPath = kind => path + '/' + kind + 's';
const shelves = new Set([path, ...Array.from(kinds.keys(), categoryPath)]);
const usesArchive = page => page.path === path || page.path.startsWith(path + '/');
const check = (ok, status = 409) => { if (!ok) throw new TenantRequestError(status, 'archive-unavailable'); };
const empty = (status = 404) => new Response(null, { status, headers: { ...baseSecurityHeaders(), ...privateHeaders } });
const digest = async text => Array.from(new Uint8Array(await crypto.subtle.digest(
  'SHA-256', new TextEncoder().encode(text))), value => value.toString(16).padStart(2,'0')).join('');
const filePattern = /^\/archive\/media\/([a-z0-9-]{1,72})\/([a-f0-9]{64})$/;
const editorPattern = /^\/archive\/review\/([a-z0-9-]{1,72})$/;
const articlePath = row => '/articles/' + row.slug;
const previousOnly = row => row.decision?.action === 'release' && !row.approved;
const reviewPath = slug => path + '/review/' + slug;
const mediaPath = row => path + '/media/' + row.slug + '/' + row.stamp;
const decisionStamp = (state, row) => state.generation + '-' + row.stamp;
const read = request => ['GET','HEAD'].includes(request.method);

export function archiveEnabled(env, { registry, tenant, entry }) {
  const release = releasePolicy(env, 'warrenmd');
  return env.WARRENMD_ARCHIVE_ENABLED === 'true' && release.configured
    && release.launch && env.ALLOW_PREVIEW_HOST !== 'true'
    && typeof env.DB?.prepare === 'function'
    && registry === TENANT_EXPERIENCES && tenant === TENANT_EXPERIENCES.warrenmd
    && entry.slug === tenant.siteId && entry.config.manifest?.siteId === tenant.siteId
    && Number.isSafeInteger(entry.tenantId) && entry.tenantId === entry.config.tenantId
    && entry.hostname === host && entry.customDomainActive && entry.canonicalOrigin === home
    && entry.role === 'public_apex' && entry.config.status === 'published';
}

const active = `FROM tenants t
  JOIN tenant_hostnames h ON h.tenant_id=t.id AND h.role='public_apex'
  JOIN tenant_site_configs c ON c.tenant_id=t.id AND c.version=t.marketing_version
  WHERE t.id=? AND t.slug='warrenmd' AND t.coming_soon=0 AND c.version<>t.signup_version
    AND h.hostname='warrenmd.com' AND h.ssl_status='active'
    AND c.status='published' AND c.published_at IS NOT NULL`;

// Never consult a draft, a signer-supplied article, or a truncated ETag.
// Catalog withdrawal and expiry apply independently of the site revision.
async function reviewState(env, entry, { compareSources = false, publicRead = false } = {}) {
  const { DB: db, ARCHIVE_OBJECTS: bucket } = env;
  const tenantId = entry.tenantId;
  // Owners can still withdraw a release when storage is unavailable.
  const loadCatalog = () => readArchiveCatalog(bucket, tenantId).catch(() => null);
  let catalog = publicRead ? null : await loadCatalog();
  const release = await db.prepare(`SELECT t.site_generation,c.version,c.manifest_json,c.manifest_sha256 ${active}`)
    .bind(tenantId).first();
  if (!release || release.version !== entry.config.version) return { rows: new Map(), mismatches:[] };
  check(release.manifest_sha256 === await digest(release.manifest_json));
  const source = JSON.parse(release.manifest_json);
  check(source.siteId === 'warrenmd' && JSON.stringify(entry.config.manifest) === JSON.stringify(source));
  const manifest = source;
  const listed = !source.pages.find(page=>page.path==='/')?.meta?.noindex;
  const { results } = await db.prepare(`SELECT id,slug,version,record_sha256,manifest_sha256,action,recorded_at
    FROM tenant_archive_decisions WHERE tenant_id=? AND id IN (
      SELECT max(id) FROM tenant_archive_decisions WHERE tenant_id=? GROUP BY slug)`)
    .bind(tenantId, tenantId).all();
  // Public reads check for a release before opening the private catalog.
  // Confirm the same decisions again after storage returns.
  if (publicRead) {
    if (!results.some(row => row.action === 'release' && row.version === release.version
        && row.manifest_sha256 === release.manifest_sha256)) return { rows:new Map() };
    catalog = await loadCatalog();
  }
  const latest = new Map(results.map(row => [row.slug, row]));
  const rows = new Map();
  const mismatches = [];
  const collision = source.pages.some(usesArchive);
  if (catalog && listed && !collision) {
    for (const page of manifest.pages) {
      const slug = /^\/articles\/([a-z0-9-]{1,72})$/.exec(page.path)?.[1];
      const item = slug && catalog.get(slug);
      const article = page.sections[0];
      if (!archiveWindowOpen(item) || !editorialRecord(page,'warrenmd',{listed:true,manifest}) || article?.type !== 'article') continue;
      if (article.props.source !== item.source) {
        // Owner queue only. A discrepancy is never a candidate for review or delivery.
        if (compareSources) mismatches.push({ slug, title:article.props.title, published:article.props.source, catalog:item.source });
        continue;
      }
      const decision = latest.get(slug);
      // A sourced article can stand alone. The scan needs a record citation
      // in this published edition, never one supplied by a draft or catalog.
      if (typeof article.props.citation !== 'string' || !article.props.citation.trim() || article.props.citation.length > COLLECTION_ARTICLE_LIMITS.citation) {
        rows.set(slug, { slug, title:article.props.title, needsCitation:true, decision, approved:false });
        continue;
      }
      const approved = decision?.action === 'release' && decision.version === release.version
        && decision.manifest_sha256 === release.manifest_sha256 && decision.record_sha256 === item.fingerprint;
      rows.set(slug, { slug, item, title: article.props.title, date: article.props.subjectDate,
        citation: article.props.citation, decision, approved });
    }
  }
  for (const decision of results) {
    if (decision.action === 'release' && !rows.has(decision.slug)) {
      rows.set(decision.slug, { slug: decision.slug, approved:false, decision });
    }
  }
  await Promise.all([...rows.values()].map(async row => {
    row.stamp = await digest(JSON.stringify([tenantId, release.version, release.manifest_sha256, row.slug,
      row.item?.fingerprint, row.decision?.id]));
  }));
  return { rows, generation: release.site_generation, version: release.version, sha: release.manifest_sha256, unavailable: !catalog, collision,
    mismatches:mismatches.filter(({ slug }) => archiveWindowOpen(catalog.get(slug))) };
}

function figure(row) {
  const { kind, title, alt, width, height, caption, credit, rights, transcript } = row.item;
  return { kind, title, alt, width, height, caption, credit, rights, transcript, src: mediaPath(row) };
}

async function checkedImage(env, entry, row, requireRelease) {
  const bytes = await readArchiveImage(env.ARCHIVE_OBJECTS, entry.tenantId, row.item);
  // The operator can revoke approval while a large file is being read.
  const catalog = await readArchiveCatalog(env.ARCHIVE_OBJECTS, entry.tenantId);
  check(catalog.get(row.slug)?.fingerprint === row.item.fingerprint);
  if (requireRelease) {
    check(row.approved);
    const latest = await env.DB.prepare(`SELECT 1 AS current_release ${active}
      AND c.version=? AND c.manifest_sha256=?
      AND (SELECT max(id) FROM tenant_archive_decisions
        WHERE tenant_id=t.id AND slug=?)=?`)
      .bind(entry.tenantId,row.decision.version,row.decision.manifest_sha256,row.slug,row.decision.id).first();
    check(latest);
  }
  check(archiveWindowOpen(row.item));
  return bytes;
}

// Check every directory entry in one query. An owner can withdraw or
// replace a release while the catalog is being read, even on a cache hit.
async function currentListings(env, entry, state, approved) {
  if (!approved.length) return [];
  const { results } = await env.DB.prepare(`SELECT slug,max(id) AS decision_id
    FROM tenant_archive_decisions WHERE tenant_id=?
    AND EXISTS (SELECT 1 ${active} AND c.version=? AND c.manifest_sha256=?)
    GROUP BY slug`).bind(entry.tenantId, entry.tenantId, state.version, state.sha).all();
  const latest = new Map(results.map(row => [row.slug, row.decision_id]));
  const catalog = await readArchiveCatalog(env.ARCHIVE_OBJECTS,entry.tenantId);
  const again = await env.DB.prepare(`SELECT slug,max(id) AS decision_id FROM tenant_archive_decisions WHERE tenant_id=? AND EXISTS (SELECT 1 ${active} AND c.version=? AND c.manifest_sha256=?) GROUP BY slug`).bind(entry.tenantId,entry.tenantId,state.version,state.sha).all();
  const final = new Map(again.results.map(row=>[row.slug,row.decision_id]));
  return approved.filter(row => latest.get(row.slug) === row.decision.id && final.get(row.slug) === row.decision.id && catalog.get(row.slug)?.fingerprint === row.item.fingerprint && archiveWindowOpen(row.item));
}

async function imageResponse(request, env, entry, row, stamp) {
  if (!row?.item || previousOnly(row) || row.stamp !== stamp) return empty();
  try {
    const bytes = await checkedImage(env, entry, row, new URL(request.url).origin === home);
    return new Response(request.method === 'HEAD' ? null : bytes, { headers: {
      ...baseSecurityHeaders(), ...privateHeaders,
      'content-type': row.item.contentType, 'content-length': String(bytes.byteLength),
      'content-security-policy': "default-src 'none'; sandbox", 'cross-origin-resource-policy': 'same-origin',
      'x-content-type-options': 'nosniff',
    } });
  } catch { return empty(); }
}

// Index and category views are synthesized from the same released entries
// that may render in the articles. Existing authored routes take precedence.
function addIndex(manifest, entries, requestedPath) {
  const groups = [...kinds].map(([kind,label]) => ({
    kind, label, href: categoryPath(kind), items: entries.filter(row => row.item.kind === kind),
  })).filter(group => group.items.length);
  // Two editions can have identical scan titles, article titles and dates.
  // Disambiguate within the visible shelf, using only public article fields.
  const key = value => value.normalize().trim().replace(/\s+/g, ' ').toLowerCase();
  function summary(row, items) {
    const same = items.filter(other => other.date === row.date && key(other.title) === key(row.title)
      && key(other.item.title) === key(row.item.title));
    if (same.length === 1) return row.title;
    const duplicate = same.some(other => other !== row && key(other.citation) === key(row.citation));
    return row.title + ' · ' + (duplicate ? articlePath(row) : row.citation);
  }
  const list = (group, heading) => ({ id: group.kind, type:'article-list', props:{
    grouped:true, heading,
    items:group.items.map(row => ({ title:row.item.title, summary:summary(row, group.items), subjectDate:row.date,
      href:articlePath(row) })),
  } });
  for (const current of [null,...groups]) {
    const title = current ? current.label : 'Archive';
    const choices = current ? [{ title:'All materials', summary:'Browse the complete archive.', href:path }] :
      groups.map(group => ({ title:group.label, summary:group.items.length === 1 ? '1 item' : group.items.length + ' items', href:group.href }));
    manifest.pages.push({
      path:current ? current.href : path, template:'LandingPage',
      meta:{title:title + ' — ' + manifest.siteName, description:'Explore the sources and stories in the archive.'},
      sections:[{ id:'archive-index', type:'article-list', props:{
        pageTitle:title, heading:current ? 'Archive' : 'Browse by type', grouped:true, items:choices,
      } }, ...(current ? [list(current, 'Available items')] : groups.map(group => list(group, group.label)))],
    });
  }
  manifest.header = {...manifest.header,links:[...(manifest.header?.links ?? []),{ label:'Archive', href:path }]};
  return requestedPath === path || groups.some(group => group.href === requestedPath);
}

// Resolve approved media only in the actual released canonical edition. A
// caller can render the exact selected shelf or document figure, but never
// invent approval from generated manifest props or reader-supplied data.
export async function publicArchive(request, env, context, manifest) {
  const url = new URL(request.url), file = filePattern.exec(url.pathname);
  const media = url.pathname === path + '/media' || url.pathname.startsWith(path + '/media/');
  if (url.origin !== home || !archiveEnabled(env, context)) return media ? { response:empty() } : null;
  if (media && (!file || url.search || !read(request))) return { response:empty(read(request) ? 404 : 405) };
  if (!read(request) || (!media && !shelves.has(url.pathname) && url.pathname!=='/timeline' && !/^\/articles\//.test(url.pathname))) return null;
  let recovery;
  if (shelves.has(url.pathname) && !manifest.pages.some(usesArchive)) {
    const timeline=collectionManifest(manifest,'/timeline',{registry:context.registry});
    const articles=collectionManifest(manifest,'/articles',{registry:context.registry});
    if(timeline||articles) recovery={title:'Archive page unavailable',message:'Explore published articles and their sources.',recovery:timeline?{href:'/timeline',label:'Browse the timeline'}:{href:'/articles',label:'Browse all articles'}};
  }
  try {
    const state=await reviewState(env,context.entry,{publicRead:true});
    if(file){ const row=state.rows.get(file[1]);return {response:row?.approved?await imageResponse(request,env,context.entry,row,file[2]):empty()}; }
    const approved=[...state.rows.values()].filter(row=>row.approved);
    const visible=await currentListings(env,context.entry,state,approved);
    if(!visible.length)return {recovery};
    const selected=visible.find(row=>articlePath(row)===url.pathname);
    let documentFigure;
    if(selected){await checkedImage(env,context.entry,selected,true);documentFigure=figure(selected);}
    const view={...manifest,pages:[...manifest.pages],header:{...manifest.header}};
    const shelf=addIndex(view,visible,url.pathname)?view:null;
    return {shelf,documentFigure,hasApproved:true,recovery};
  } catch {return media?{response:empty()}:{recovery};}
}

async function decision(request, env, entry, state, row, csrf) {
  check(csrf && request.headers.get('origin') === admin, 403);
  check(request.headers.get('content-type')?.split(';')[0].trim() === 'application/x-www-form-urlencoded', 415);
  const form = new URLSearchParams(await readBoundedText(request, 1024));
  check(form.size === 3 && form.has('csrf') && form.has('command') && form.has('stamp'), 400);
  check(form.get('csrf') === csrf, 403);
  check(row && form.get('stamp') === decisionStamp(state, row));
  const release = form.get('command') === 'release';
  check(release || form.get('command') === 'withdraw', 400);
  const last = row.decision;
  if (release) {
    check(row.item && last?.action !== 'release');
    // Validate the actual file before committing even if images were
    // disabled in the browser or the source changed during review.
    await checkedImage(env, entry, row, false);
  } else check(last?.action === 'release');
  const result = await env.DB.prepare(`INSERT INTO tenant_archive_decisions
    (slug,record_sha256,action,actor,tenant_id,version,manifest_sha256)
    SELECT ?,?,?,'primary_owner',t.id,c.version,c.manifest_sha256 ${active}
      AND c.version=? AND c.manifest_sha256=? AND t.site_generation=?
      AND COALESCE((SELECT max(d.id) FROM tenant_archive_decisions d
        WHERE d.tenant_id=t.id AND d.slug=?),0)=?`)
    .bind(row.slug, release ? row.item.fingerprint : last.record_sha256,
      release ? 'release' : 'withdraw', entry.tenantId, state.version, state.sha, state.generation, row.slug, last?.id ?? 0).run();
  check(result.meta.changes === 1);
  return new Response(null, { status:303, headers:{ ...privateHeaders, location:path } });
}

async function reviewForm(env, entry, row, state) {
  const current = row.decision?.action === 'release';
  const previous = previousOnly(row);
  const revision = current ? row.decision.version : state.version;
  const button = current ? 'Withdraw scan' : 'Publish scan';
  const details = row.item ? [
    { title:'Article path', detail:articlePath(row) },
    { title:'Article', detail:row.title },
    ...(row.date ? [{ title:'Subject date', detail:row.date }] : []),
    { title:'Citation', detail:row.citation },
    { title:'Source', detail:row.item.source },
    { title:'Material', detail:kinds.get(row.item.kind).slice(0,-1) },
    { title:'Alternative text', detail:row.item.alt },
  ] : [];
  const message = previous
    ? 'The previous approval no longer matches. Withdraw it before reviewing a replacement.'
    : current ? 'Withdrawal closes the public image link. The article and source remain published.'
    : 'Check the image, accessible text, citation and reproduction rights against the source before publishing.';
  let available = false;
  // Keep the replacement fingerprint in the decision stamp, but never
  // present the replacement as evidence of the earlier approval.
  if (row.item && !previous) {
    try {
      await checkedImage(env, entry, row, false);
      available = true;
    } catch { /* Preserve withdrawal even when the scan cannot be displayed. */ }
  }
  const citation = {
    title:'Citation needed',
    description:'The article has a source link. Add a citation naming the record or collection, publish the revised article, then review the scan.',
    rows:[{ title:'Add citation', detail:row.title, href:'https://private.warrenmd.com/publish/articles?edit=' + row.slug + '#citation' }],
  };
  const scan = previous ? {
    title:'Previous approval',
    description:'This scan is no longer available to readers.',
    rows:[
      { title:'Article path', detail:articlePath(row) },
      { title:'Approved revision', detail:String(revision) },
      { title:'Approved on', detail:row.decision.recorded_at.slice(0,19).replace('T',' ') + ' UTC' },
    ],
  } : row.needsCitation ? citation : {
    title: available ? 'Scan and attribution' : 'Material unavailable',
    description: available ? 'Published revision ' + state.version : row.item
      ? 'The scan could not be verified. Check the file and reload the page.'
      : 'The current article or rights record no longer matches this decision.',
    figure: available ? figure(row) : undefined, rows:details,
  };
  if (!available && !current) return [scan];
  return [scan,...(previous && row.needsCitation ? [citation] : []),{
    title:previous ? 'Withdraw the earlier approval?' : current ? 'Withdraw this scan?' : 'Release this scan?',
    description:message,
    forms:[{ action:reviewPath(row.slug), command:current ? 'withdraw' : 'release',
      button, buttonLabel:button + ' · ' + articlePath(row) + ' · revision ' + revision, label:'Archive decision',
      fields:[{ type:'hidden',name:'stamp',value:decisionStamp(state, row) }] }],
  }];
}

function reviewQueue(state) {
  const sections = state.mismatches.map(({ title, published, catalog, slug }) => ({
    title:'Source mismatch · ' + title, target:'source-' + slug,
    description:'Check the original record. If the article is wrong, correct the draft and publish the revision. If the catalog is wrong, have the corrected entry reviewed. Then return for a separate scan review.',
    rows:[
      { title:'Published source', detail:published },
      { title:'Catalog source', detail:catalog },
      { title:'Check source link', detail:'/articles/' + slug, href:'https://private.warrenmd.com/publish/articles?edit=' + slug + '#source' },
    ],
  }));
  const entries = [...state.rows.values()];
  if (sections.length && !entries.length) return sections;
  const description = !state.version ? 'Launch a published edition before reviewing its scans.'
    : state.unavailable ? 'The media catalog is unavailable. You can still withdraw existing approvals.'
    : state.collision ? 'An existing archive page uses this address. No scans are available here.'
    : entries.length ? 'Select an item to check the source, attribution and publication rights.'
    : 'No reviewed materials match a released article and its source.';
  sections.unshift({
    title:'Source review', description,
    rows:entries.map(row => {
      const previous = previousOnly(row);
      const status = row.approved ? 'Approved' : previous ? 'Approval no longer matches'
        : row.needsCitation ? 'Citation needed' : 'Ready for review';
      return {
        title:previous ? 'Previous approval · revision ' + row.decision.version : row.item?.title || row.title,
        href:reviewPath(row.slug), detail:status + ' · ' + articlePath(row),
      };
    }),
  });
  return sections;
}

export async function archiveAdmin(request, env, context) {
  const { tenant, registry, entry, principal, manifest, nonce } = context;
  const url = new URL(request.url);
  if (!archiveEnabled(env, context) || url.origin !== admin || registry.warrenmd !== tenant
      || !canAccessExperience(tenant, url.hostname, principal) || !principal.owner
      || principal.subject !== env.GREENPUT_OWNER_ID) return empty(403);
  const review = editorPattern.exec(url.pathname);
  const file = filePattern.exec(url.pathname);
  if (url.search || (url.pathname !== path && !review && !file)) return empty();
  if (!read(request) && (!review || request.method !== 'POST')) return empty(405);
  const headers = new Headers(htmlHeaders(nonce,{ extra:privateHeaders }));
  const materials = { href:path, label:'All materials' };
  const html = (data, status = 200) => new Response(request.method === 'HEAD' ? null : bnWorkspace({
    manifest, nonce, privateApp:true, documentFigure: Boolean(review), context:'Archive administration', title:review ? 'Review scan' : 'Archive materials',
    links:[...(review ? [materials] : []), { href:'https://private.warrenmd.com/publish/articles', label:'Articles' },
      { href:'https://private.warrenmd.com/publish', label:'Site publishing' }, { href:'/logout', label:'Sign out' }], ...data,
  }),{ status,headers });
  try {
    const tokens = (request.headers.get('cookie') ?? '').split(';').map(value => value.trim())
      .filter(value => value.startsWith(cookieName + '='));
    const csrf = tokens.length === 1 && /^[a-f0-9]{32}$/.test(tokens[0].slice(cookieName.length+1))
      ? tokens[0].slice(cookieName.length+1) : null;
    const state = await reviewState(env, entry, { compareSources:url.pathname === path && request.method === 'GET' });
    if (file) return imageResponse(request, env, entry, state.rows.get(file[1]), file[2]);
    const row = review && state.rows.get(review[1]);
    if (request.method === 'POST') return await decision(request,env,entry,state,row,csrf);
    if (review && !row) return html({
      title:'Review unavailable', error:'Choose a current item from All materials.',
      links:[materials], content:'', documentFigure:false,
    }, 404);
    const token = csrf || crypto.randomUUID().replaceAll('-', '');
    if (!csrf && review) headers.append('set-cookie',cookieName+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Strict');
    const sections = row ? await reviewForm(env,entry,row,state) : reviewQueue(state);
    return html(bnEnrollmentParts({ csrf:token, sections, sidebar:[{
      title:'Publication rules',
      description:'Publishing a new edition, pausing the site or restoring an older edition ends the current approvals. Review each scan again before publishing it.',
    }] }));
  } catch (error) {
    const status = error instanceof TenantRequestError ? error.status : 503;
    if (file) return empty();
    return html({ content:'', error:status === 409 ? 'The review changed. Check the latest materials before deciding.'
      : 'This review could not be completed. Check the file and reload the page.' }, status);
  }
}
