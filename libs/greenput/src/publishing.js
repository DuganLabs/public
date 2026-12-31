// The caller authenticates the actor and resolves the tenant from the exact
// hostname. Never accept a tenant, policy, manifest or brand object from the form.
import { compileSiteManifest, validateSiteManifest, validateSiteDocument } from '@duganlabs/basenative';
import { DISPLAY_NAME_LIMIT, isHex, validateBrand } from '@duganlabs/basenative/brand';
import { ARTICLE_LIMITS, COLLECTION_ARTICLE_LIMITS, makeEditorialArticle, editorialRecord, articleHeld, isEditorialSite, articleProfiles, profileFrom, validArticleCredits, articleCollections } from './editorial-collections.js';

export { createAccessPublishingAuthorizer } from './publishing-access.js';

export class PublicationError extends Error {
  constructor(message, status = 422, field) {
    super(message);
    this.status = status;
    this.field = field;
  }
}

function check(condition, message, status) {
  if (!condition) throw new PublicationError(message, status);
}

export const COPY_LIMITS = Object.freeze({ headline: 120, summary: 360 });
export const BRAND_LIMITS = Object.freeze({ displayName: DISPLAY_NAME_LIMIT, primary: 7 });
export const PAGE_LIMITS = Object.freeze({
  slug: 64, title: 120, summary: 360,
  title1: 80, body1: 300, title2: 80, body2: 300, title3: 80, body3: 300,
});
const conflict = 'This site changed in another window. Reload the latest revision before continuing.';
export { ARTICLE_LIMITS, COLLECTION_ARTICLE_LIMITS };

function articlePage(fields, siteId) {
  for (const [key,limit] of [['searchTitle',120],['searchDescription',260]]) {
    const value=fields[key];
    if (value!==undefined && value!=='' && (typeof value!=='string'||!value.trim()||value.length>limit||/[<>\x00-\x1f\uFFFE\uFFFF]/.test(value)))
      throw new PublicationError('Use one line of plain text for '+(key==='searchTitle'?'the page title':'the search description')+', or leave it empty.',422,key);
  }
  // Do not silently discard a reviewed date or location when the collection changes.
  if(fields.collection!==undefined) {
    const config=articleCollections(siteId).find(c=>c.value===fields.collection);
    const has=name=>typeof fields[name]==='string'&&fields[name].trim();
    if(fields.collection && !config) throw new PublicationError('Choose an available collection.',422,'collection');
    if(!config?.dated && has('subjectDate')) throw new PublicationError('Clear the source date before changing to this collection.',422,'subjectDate');
    if(!config?.place && has('place')) throw new PublicationError('Clear the venue or service area before changing to this collection.',422,'place');
    if(config?.value!=='event') for(const name of ['endDate','startTime','endTime','timeZone'])
      if(has(name)) throw new PublicationError('Clear event timing before changing to this collection.',422,name);
  }
  const page = makeEditorialArticle(fields, siteId);
  check(page, 'Complete all article fields using plain text. Check the sourced collection date, venue, release and time zone.');
  return page;
}
export function isBlogPost(page) {
  const p = page?.sections?.[0]?.props;
  return page?.meta?.kind === 'post' && /^\/blog\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(page.path)
    && page.template === 'LandingPage' && page.sections.length === 1 && page.sections[0].type === 'article'
    && p?.category === 'Blog' && p.title === page.meta.title && p.summary === page.meta.description
    && Array.isArray(p.paragraphs) && p.paragraphs.every(s => typeof s === 'string' && !!s.trim())
    && Object.keys(p).every(key => ['title','summary','author','category','paragraphs'].includes(key));
}

function validate(manifest, siteId) {
  check(manifest.siteId === siteId && validateSiteManifest(manifest).valid,
    'This revision does not match the site or contains unsupported content.');
  check(!manifest.editorial || isEditorialSite(siteId) && typeof manifest.editorial === 'object' && !Array.isArray(manifest.editorial), 'Invalid editorial workspace.');
  for (const page of manifest.pages) {
    if (!page.sections.some(s => s.type === 'article')) continue;
    if (isBlogPost(page)) continue;
    check(editorialRecord(page, siteId, { inspect: true }), 'This revision contains an unsupported or invalid editorial record.');
  }
  const home = manifest.pages.find(page => page.path === '/');
  const hero = home?.sections.find(section => section.type === 'hero');
  check(hero?.props?.headline, 'Choose a home page with a headline.');
  // Validate rendering too. Malformed nested props must never reach the apex.
  try { compileSiteManifest(manifest); } catch {
    throw new PublicationError('The site could not be rendered. Check the draft.');
  }
  return hero.props;
}

function input(value, field, limits = COPY_LIMITS) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > limits[field] || /[<>\p{Cc}\p{Bidi_Control}]/u.test(text))
    throw new PublicationError('Use plain text within the character limit for each field.', 422, field);
  return text;
}

function changeBrand(manifest, fields) {
  const displayName = input(fields.displayName, 'displayName', BRAND_LIMITS);
  if (!isHex(fields.primary)) throw new PublicationError('Use # followed by six hexadecimal digits.', 422, 'primary');
  // Keep existing artwork, dark palette and ring overrides. BaseNative validates
  // the complete combination and derives any missing variants.
  const brand = { ...manifest.brand, displayName, primary: fields.primary.toLowerCase() };
  if (validateBrand(brand).length)
    throw new PublicationError('Choose a primary color with accessible contrast for this brand.', 422, 'primary');
  manifest.brand = brand;
}

// Pages live in their own path namespace. Only the specific information-page
// layout is editable here, even if another template uses the same URL.
const informationPath = path => /^\/pages\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path)
  && path.length <= '/pages/'.length + PAGE_LIMITS.slug;

export function informationPage(page) {
  if (!page || !informationPath(page.path) || page.template !== 'LandingPage' ||
      page.meta.kind !== 'information' || page.sections[0]?.type !== 'hero' ||
      !(page.sections.length === 1 || page.sections.length === 2 && page.sections[1].type === 'points-grid')) return null;
  const { headline, subheadline } = page.sections[0].props ?? {};
  if (typeof headline !== 'string' || typeof subheadline !== 'string') return null;
  const values = { slug: page.path.slice('/pages/'.length), title: headline, summary: subheadline };
  const items = page.sections[1]?.props?.items ?? [];
  if (!Array.isArray(items) || items.length > 3 ||
      items.some(item => typeof item?.title !== 'string' || typeof item?.body !== 'string')) return null;
  items.forEach(({ title, body }, i) => {
    values['title' + (i + 1)] = title;
    values['body' + (i + 1)] = body;
  });
  return values;
}

function buildInformationPage(fields) {
  const path = '/pages/' + fields.slug;
  if (typeof fields.slug !== 'string' || !informationPath(path))
    throw new PublicationError('Use lowercase letters, numbers and single hyphens for the URL ending.', 422, 'slug');
  const title = input(fields.title, 'title', PAGE_LIMITS);
  const summary = input(fields.summary, 'summary', PAGE_LIMITS);
  const sections = [{ id: 'heading', type: 'hero', props: { headline: title, subheadline: summary } }];
  const items = [];
  for (let n = 1; n <= 3; n++) {
    const heading = 'title' + n, body = 'body' + n;
    if (!fields[heading]?.trim() && !fields[body]?.trim()) continue;
    items.push({ title: input(fields[heading], heading, PAGE_LIMITS), body: input(fields[body], body, PAGE_LIMITS) });
  }
  if (items.length) sections.push({ id: 'highlights', type: 'points-grid', props: { items } });
  return { path, template: 'LandingPage', meta: { kind: 'information', title, description: summary }, sections };
}

// Rebuild only the owner form's canonical, plain-text layout. Do not render
// unrecognized metadata, action links, form controls or imported sections.
export function publicInformationPage(page) {
  const values = informationPage(page);
  if (!values) return null;
  try {
    const safe = buildInformationPage(values);
    return JSON.stringify(safe) === JSON.stringify(page) ? safe : null;
  } catch {
    return null;
  }
}

function changePage(manifest, fields) {
  const page = buildInformationPage(fields);
  const index = manifest.pages.findIndex(item => item.path === page.path);
  check(index < 0 ? !fields.editing : fields.editing === fields.slug && publicInformationPage(manifest.pages[index]),
    'That address is unavailable. Open the saved page or choose another URL ending.', 409);
  if (index < 0) manifest.pages.push(page);
  else manifest.pages[index] = page;
}

// Compare the released revision, not the working draft.
function readerVisibility(manifest, siteId, now) {
  const entries = new Map();
  const siteNoindex = !!manifest.pages.find(page => page.path === '/')?.meta?.noindex;
  for (const page of manifest.pages) {
    if (!page.sections.some(section => section.type === 'article')) continue;
    const row = editorialRecord(page, siteId, { inspect: true });
    if (!row || entries.has(page.path)) return null;
    const held = articleHeld(page), withheld = !held && !editorialRecord(page,siteId,{inspect:true,manifest}), scheduled = !held && !withheld && Date.parse(row.releaseAt) > now;
    const listed = !row.unlisted && !siteNoindex;
    const status = held ? 'On hold' : withheld ? 'Withheld' : scheduled ? 'Scheduled - ' + row.releaseAt.slice(0,16).replace('T',' ') + ' UTC' + (listed ? '' : ' - Unlisted')
      : listed ? 'Listed' : 'Direct link only';
    const readable = !held && !withheld && !scheduled;
    const detail = held ? undefined : row.collection === 'event' ? 'Event - ' + [row.subjectDate,row.startTime,row.endDate,row.endTime,row.timeZone,row.place].filter(Boolean).join(' ')
      : row.collection === 'business' ? 'Service area - ' + row.place : undefined;
    entries.set(page.path, { title: row.title, status, readable, scheduled, detail });
  }
  return entries;
}

async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
}

export function tenantPublisher(db, { tenantId, siteId, authority }) {
  check(Number.isSafeInteger(tenantId) && tenantId > 0 && siteId, 'Unknown site.', 404);
  check(authority?.owner === true && authority.siteId === siteId, 'Forbidden.', 403);
  const query = (sql, ...params) => db.prepare(sql).bind(tenantId, siteId, ...params);
  async function read() {
    const approvalColumn = authority.approvalRequired ? 't.approved_draft_generation,' : '';
    const row = await query(`SELECT ${approvalColumn} t.site_generation, t.coming_soon, t.marketing_version,
        t.draft_version, t.signup_version, c.manifest_json, c.version, c.manifest_sha256
      FROM tenants t JOIN tenant_site_configs c ON c.tenant_id=t.id
      WHERE t.id=? AND t.slug=? AND
        (c.version=t.draft_version OR (t.draft_version IS NULL AND c.status='published'))
      ORDER BY c.version DESC LIMIT 1`).first();
    check(row, 'Unknown site.', 404);
    const state = {
      siteId, generation: row.site_generation, comingSoon: !!row.coming_soon,
      draft: row.draft_version, published: row.marketing_version,
      approved: row.approved_draft_generation === row.site_generation,
    };
    // Maintain a way to pause or recover an independently verified release.
    // Never expose or use an inconsistent source to construct another draft.
    if (await sha256(row.manifest_json) !== row.manifest_sha256) return { ...state, invalidDraft: true };
    const manifest = JSON.parse(row.manifest_json);
    const props = validate(manifest, siteId);
    return {
      ...state, headline: props.headline, summary: props.subheadline ?? '', manifest,
    };
  }

  async function checkedRevision(state, version, publishing = false, launching = false) {
    check(Number.isSafeInteger(version) && version > 0, 'Select a revision.');
    const target = await query(`SELECT c.manifest_json, c.manifest_sha256, c.published_at
      FROM tenants t JOIN tenant_site_configs c ON c.tenant_id=t.id
      WHERE t.id=? AND t.slug=? AND c.version=? AND c.version<>t.signup_version`, version).first();
    check(target && (publishing ? version === state.draft : !!target.published_at)
      && (launching ? version === state.published : version !== state.published), 'Select a different eligible revision.');
    check(await sha256(target.manifest_json) === target.manifest_sha256, 'Revision integrity check failed.');
    const manifest = JSON.parse(target.manifest_json);
    const props = validate(manifest, siteId);
    if (authority.workspaceEditor) {
      check(authority.blog || !manifest.pages.some(isBlogPost), 'Blog publication needs review.', 403);
      check(authority.intake || !manifest.pages.some(page => page.sections.some(s => s.type === 'lead-capture-form')),
        'Intake needs review.', 403);
    }
    check(validArticleCredits(manifest), 'Fix missing or ambiguous linked credits before publication.');
    return { manifest, props, publishedAt: target.published_at };
  }

  async function visibilityChanges(state, target) {
    if (!isEditorialSite(siteId)) return undefined;
    const current = await query(`SELECT c.manifest_json, c.manifest_sha256
      FROM tenants t JOIN tenant_site_configs c ON c.tenant_id=t.id AND c.version=t.marketing_version
      WHERE t.id=? AND t.slug=? AND t.site_generation=? AND c.version=?
        AND c.status=CASE WHEN t.coming_soon=1 THEN 'archived' ELSE 'published' END
        AND c.published_at IS NOT NULL AND c.version<>t.signup_version`, state.generation, state.published).first();
    if (!current || await sha256(current.manifest_json) !== current.manifest_sha256) return null;
    let manifest;
    try { manifest = JSON.parse(current.manifest_json); } catch { return null; }
    if (manifest?.siteId !== siteId || !validateSiteManifest(manifest).valid) return null;
    const now = Date.now();
    const before = readerVisibility(manifest, siteId, now), after = readerVisibility(target, siteId, now);
    if (!before || !after) return null;
    const changes = [];
    let gained = 0, lost = 0;
    const describe = entry => entry?.detail ?? (entry?.readable || entry?.scheduled ? 'Article - ' + entry.title : undefined);
    for (const path of new Set([...after.keys(), ...before.keys()])) {
      const from = before.get(path), to = after.get(path);
      const changedDetails = from?.detail !== to?.detail;
      if (from?.status === to?.status && !changedDetails) continue;
      if (!from?.readable && to?.readable) gained++;
      if (from?.readable && !to?.readable) lost++;
      changes.push({ path, title:(to ?? from).title, before:from?.status ?? 'Not in revision',
        after:to?.status ?? 'Not in revision', ...(changedDetails ? {beforeDetail:describe(from),afterDetail:describe(to)} : {}) });
    }
    return { changes, gained, lost };
  }

  // Keyset paging uses immutable tenant revision numbers. Omit the launch
  // signup, never-published drafts and the current marketing revision.
  async function history(state, cursor, version) {
    const boundary = cursor == null ? null : /^(older|newer)-([1-9]\d*)$/.exec(cursor);
    const anchor = boundary && Number(boundary[2]);
    check(cursor == null || Number.isSafeInteger(anchor), 'Invalid history page.', 400);
    const newer = boundary?.[1] === 'newer';
    const eligible = `FROM tenants t JOIN tenant_site_configs c ON c.tenant_id=t.id
      WHERE t.id=? AND t.slug=? AND t.site_generation=? AND c.version<>t.signup_version
      AND c.version<>t.marketing_version AND c.published_at IS NOT NULL`;
    if (anchor) check(await query('SELECT 1 ' + eligible + ' AND c.version=?', state.generation, anchor).first(),
      'The history has changed. Start again from Site publishing.', 409);
    const size = 8;
    const { results } = await query(`SELECT c.version, c.published_at ${eligible}
        ${anchor ? newer ? 'AND c.version>?' : 'AND c.version<?' : ''}
        ORDER BY c.version ${newer ? 'ASC' : 'DESC'} LIMIT ?`, state.generation, ...(anchor ? [anchor] : []), size + 1).all();
    check(!anchor || results.length, 'No more revisions on this page.', 404);
    const rows = results.slice(0, size);
    if (newer) rows.reverse();
    const page = {
      history: rows, cursor,
      older: (newer || results.length > size) ? rows.at(-1).version : null,
      newer: (newer ? results.length > size : anchor) ? rows[0].version : null,
    };
    if (version != null) {
      check(rows.some(row => row.version === version), 'That revision is unavailable on this page.', 404);
      const { manifest, props, publishedAt } = await checkedRevision(state, version);
      const articles = manifest.pages.filter(p => p.sections[0]?.type === 'article');
      page.review = {
        version, publishedAt, headline: props.headline, summary: props.subheadline ?? '',
        displayName: manifest.brand.displayName ?? manifest.siteName, primary: manifest.brand.primary,
        information: manifest.pages.filter(informationPage).map(page => ({ title: page.meta.title, detail: page.path })),
        visibility: await visibilityChanges(state, manifest),
        pages: manifest.pages.length,
        holds: articles.filter(articleHeld).length,
        articles: articles.length,
        titles: articles.slice(-5).reverse().map(p => ({
          title: p.sections[0].props.title,
          detail: p.path,
        })),
      };
    }
    return page;
  }

  async function change(fields) {
    const { action, generation, headline, summary, version } = fields;
    const state = await read();
    check(generation === state.generation, conflict, 409);
    check(!state.invalidDraft || action === 'rollback' || action === 'pause',
      'Revision integrity check failed. Editing and publishing are unavailable.');
    let result;
    if (['save', 'brand', 'page', 'import', 'post', 'article', 'author', 'category', 'hold', 'resume'].includes(action)) {
      const manifest = state.manifest;
      const props = validate(manifest, siteId);
      if (action === 'import') {
        check(authority.workspaceEditor, 'Import is disabled.', 403);
        const doc = fields.document;
        const result = validateSiteDocument(doc);
        check(result.valid, result.errors.slice(0, 4).join('. '));
        const home = manifest.pages.find(page => page.path === '/');
        const sections = doc.sections.map(({ type, props }, i) => {
          if (type === 'lead-capture-form') {
            check(authority.intake, 'Intake is not approved for this site.', 403);
            return { id:'signup-1', type, props:{ mode:'email-signup', doubleOptIn:true, submitLabel:props.submitLabel } };
          }
          return { id:'section-' + (i + 1), type, props };
        });
        // Changing a page must not silently change registration or data delivery.
        const intake = list => list.find(s => s.type === 'lead-capture-form');
        const prior = intake(home.sections);
        check(!!prior === !!intake(sections) && (!prior || (prior.props.mode === 'email-signup' && prior.props.doubleOptIn === true)),
          'Keep the existing signup policy. Module changes require separate review.');
        manifest.lang = doc.lang;
        home.template = doc.template;
        home.meta = { ...home.meta, title:doc.title, description:doc.description };
        home.sections = sections;
      } else if (action === 'post') {
        check(authority.workspaceEditor && authority.blog, 'Blog publication is disabled.', 403);
        check(typeof fields.slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(fields.slug) && fields.slug.length <= 64, 'Choose a blog URL.');
        const path = '/blog/' + fields.slug;
        const title = input(fields.title, 'title', ARTICLE_LIMITS);
        const summary = input(fields.summary, 'summary', ARTICLE_LIMITS);
        const body = fields.body;
        check(typeof body === 'string' && body.trim() && body.length <= ARTICLE_LIMITS.body &&
          !/[<>\x00-\x09\x0b-\x1f\p{Bidi_Control}]/u.test(body), 'Write a plain text blog post.');
        const page = { path, template:'LandingPage', meta:{ title, description:summary, kind:'post' },
          sections:[{ id:'post', type:'article', props:{ title, summary, category:'Blog',
            author:manifest.brand.displayName ?? manifest.siteName, paragraphs:body.trim().split(/\n+/) } }] };
        const index = manifest.pages.findIndex(item => item.path === path);
        check(index < 0 ? !fields.editing : fields.editing === fields.slug && manifest.pages[index].meta.kind === 'post',
          'Open the saved post or choose another URL.', 409);
        if (index < 0) manifest.pages.push(page);
        else manifest.pages[index] = page;
      } else if (action === 'brand') {
        changeBrand(manifest, fields);
      } else if (action === 'page') {
        changePage(manifest, fields);
      } else if (action === 'hold' || action === 'resume') {
        check(isEditorialSite(siteId), 'Articles are unavailable.', 403);
        check(typeof fields.slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(fields.slug), 'Choose an article.', 400);
        const page = manifest.pages.find(item => item.path === '/articles/' + fields.slug);
        check(page?.sections[0]?.type === 'article', 'Article unavailable.', 404);
        check(articleHeld(page) === (action === 'resume'), conflict, 409);
        if (action === 'hold') page.meta.editorialHold = true;
        else delete page.meta.editorialHold;
      } else if (action === 'author' || action === 'category') {
        check(isEditorialSite(siteId), 'Profiles are unavailable.', 403);
        const group = action === 'author' ? 'authors' : 'categories';
        const profile = profileFrom(action,fields);
        check(profile,'Complete the profile with plain text and a source for a biography.');
        manifest.editorial ??= {};
        const profiles = manifest.editorial[group] ??= [];
        check(Array.isArray(profiles), 'Stored profiles require review.');
        const matches = profiles.flatMap((item,index) => item.slug === fields.slug ? [index] : []);
        check(matches.length <= 1 && (matches.length ? fields.editing === fields.slug : !fields.editing), 'Profile URL conflict.',409);
        check(!manifest.pages.some(page => page.path === '/' + group + '/' + fields.slug),'Profile URL conflict.',409);
        if (matches.length) profiles[matches[0]] = profile;
        else profiles.push(profile);
      } else if (action === 'article') {
        check(isEditorialSite(siteId), 'Articles are unavailable.', 403);
        const edit = { ...fields };
        const saved = fields.editing === fields.slug
          ? manifest.pages.find(page => page.path === '/articles/' + fields.slug) : null;
        if (saved?.sections[0]?.type === 'article') {
          const props = saved.sections[0].props;
          for (const key of Object.keys(COLLECTION_ARTICLE_LIMITS)) {
            if (!Object.hasOwn(edit, key) && Object.hasOwn(props, key)) edit[key] = props[key];
          }
          if (!Object.hasOwn(edit, 'searchTitle') && saved.meta.title !== props.title) edit.searchTitle = saved.meta.title;
          if (!Object.hasOwn(edit, 'searchDescription') && saved.meta.description !== props.summary) edit.searchDescription = saved.meta.description;
          if (saved.meta.releaseAt && !Object.hasOwn(edit, 'release')) edit.release = saved.meta.releaseAt.slice(0,16);
          if (saved.meta.noindex && !Object.hasOwn(edit, 'listing')) edit.listing = 'unlisted';
        }
        const profiles = articleProfiles(manifest);
        for (const [kind,group] of [['author','authors'],['category','categories']]) {
          const key = kind + 'Slug';
          if (edit[key]) {
            const profile = profiles[group].find(item => item.slug === edit[key]);
            check(profile, 'Choose an available linked ' + kind + '.');
            edit[kind] = profile.title;
          }
        }
        const page = articlePage(edit, siteId);
        if (saved && articleHeld(saved)) page.meta.editorialHold = true;
        const index = manifest.pages.findIndex(item => item.path === page.path);
        if (index === -1) {
          check(!fields.editing, 'This article has changed.', 409);
          manifest.pages.push(page);
        } else {
          check(fields.editing === fields.slug && manifest.pages[index].sections[0]?.type === 'article',
            'That URL is already in use. Edit the existing article or choose another URL.', 409);
          manifest.pages[index] = page;
        }
      } else {
        props.headline = input(headline, 'headline');
        props.subheadline = input(summary, 'summary');
        const home = manifest.pages.find(page => page.path === '/');
        home.meta.description = props.subheadline;
        home.meta.title = props.headline + ' — ' + manifest.siteName;
      }
      if (authority.workspaceEditor && ['page','post'].includes(action)) {
        const saved = manifest.pages.find(p => p.path === (action === 'post' ? '/blog/' : '/pages/') + fields.slug);
        const links = manifest.header?.links ?? manifest.navigation?.header ?? [];
        check(Array.isArray(links), 'Navigation needs review.');
        const remaining = links.filter(link => link.href !== saved.path);
        if (fields.inNavigation !== false) remaining.push({ href:saved.path, label:saved.meta.title });
        check(remaining.length <= 8, 'Choose up to eight navigation links.');
        manifest.header = { ...manifest.header, links:remaining };
      }
      validate(manifest, siteId);
      const serialized = JSON.stringify(manifest);
      check(new TextEncoder().encode(serialized).byteLength <= 512 * 1024, 'This revision is too large to publish.', 413);
      const digest = await sha256(serialized);
      result = await db.prepare(`INSERT INTO tenant_site_configs
        (tenant_id, version, status, manifest_json, manifest_sha256)
        SELECT id, (SELECT 1+MAX(version) FROM tenant_site_configs WHERE tenant_id=t.id),
          'draft', ?, ? FROM tenants t WHERE id=? AND slug=? AND site_generation=?`)
        .bind(serialized, digest, tenantId, siteId, generation).run();
    } else if (action === 'visibility') {
      check(authority.workspaceEditor && authority.launch, 'Visibility changes are disabled.', 403);
      check(['public','private','coming-soon'].includes(fields.visibility), 'Choose a visibility.');
      const live = fields.visibility === 'public';
      if (live) {
        check(version && version === state.published, 'Review the selected publication.', 409);
        await checkedRevision(state, version, false, true);
      }
      const changePointer = state.published && fields.visibility !== 'private';
      result = await db.prepare(`UPDATE tenants SET site_private=?,site_managed=1,
        ${changePointer ? 'coming_soon=?,' : ''} site_generation=site_generation+1
        WHERE id=? AND slug=? AND site_generation=?`)
        .bind(Number(fields.visibility === 'private'), ...(changePointer ? [Number(!live)] : []), tenantId, siteId, generation).run();
    } else if (action === 'approve') {
      check(authority.approvalRequired === true, 'Approval is unavailable.', 403);
      check(state.comingSoon || authority.launch === true, 'Live changes are disabled.', 403);
      check(!state.approved, 'This draft is already approved.', 409);
      await checkedRevision(state, version, true);
      result = await db.prepare(`UPDATE tenants SET approved_draft_generation=site_generation+1,
        site_generation=site_generation+1 WHERE id=? AND slug=? AND site_generation=?`)
        .bind(tenantId, siteId, generation).run();
    } else if (action === 'publish' || action === 'rollback') {
      check(state.comingSoon || authority.launch === true, 'Live changes are disabled.', 403);
      check(action !== 'publish' || !authority.approvalRequired || state.approved,
        'Approve the current draft before publishing.', 409);
      await checkedRevision(state, version, action === 'publish');
      // Restore the editing baseline too. Later saves cannot resurrect withdrawn pages.
      const restore = authority.workspaceEditor && action==='rollback';
      result = await db.prepare(`UPDATE tenants SET ${restore?'draft_version=?,':''} marketing_version=?, site_generation=site_generation+1
        WHERE id=? AND slug=? AND site_generation=?`).bind(...(restore ? [version] : []),version, tenantId, siteId, generation).run();
    } else {
      check(action === 'launch' || action === 'pause', 'Unknown action.');
      check(state.published && (action === 'launch') === state.comingSoon,
        'Publish a marketing revision before changing visibility.');
      if (action === 'launch') {
        check(authority.launch === true, 'Launch is disabled.', 403);
        await checkedRevision(state, state.published, false, true);
      } else check(authority.pause !== false, 'Visibility changes are disabled.', 403);
      result = await db.prepare(`UPDATE tenants SET coming_soon=?, site_generation=site_generation+1
        WHERE id=? AND slug=? AND site_generation=?`).bind(action === 'pause' ? 1 : 0, tenantId, siteId, generation).run();
    }
    check(result.meta.changes === 1, conflict, 409);
  }
  return { read, history, change };
}
