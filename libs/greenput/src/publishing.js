// The caller authenticates the actor and resolves the tenant from the exact
// hostname. Never accept a tenant, policy, manifest or brand from the form.
import { compileSiteManifest, validateSiteManifest } from '@duganlabs/basenative';
import { EVENT_LIMITS, eventDetails } from './visitnorthwood-events.js';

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
const conflict = 'This site changed in another window. Reload the latest revision before continuing.';
export const ARTICLE_LIMITS = Object.freeze({ slug: 72, title: 120, author: 80, category: 60, summary: 260, body: 6000 });

export const EVENT_ARTICLE_LIMITS = Object.freeze({ ...ARTICLE_LIMITS, ...EVENT_LIMITS });

// The scoped VisitNorthwood event editor and the plain BoxSized article editor
// share validation without reinterpreting other collections or held records.
function articlePage(fields, siteId) {
  const data = {};
  for (const [key, limit] of Object.entries(ARTICLE_LIMITS)) {
    const text = fields[key]?.replace(/\r\n/g, '\n').trim();
    check(text && text.length <= limit && !/[<>\x00-\x09\x0b-\x1f\uFFFE\uFFFF]/.test(text)
      && (key === 'body' || !text.includes('\n')), 'Complete all article fields using plain text.');
    data[key] = text;
  }
  const { slug, title, author, category, summary, body } = data;
  const event = siteId === 'visitnorthwood' ? eventDetails(fields) : {};
  check(event, 'Enter a sourced event date and venue. Review date ranges, times and the organizer zone.');
  check(/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug), 'Use lowercase letters, numbers and single hyphens for the URL.');
  return {
    path: '/articles/' + slug, template: 'LandingPage', meta: { title, description: summary },
    sections: [{ id: 'article', type: 'article', props: {
      title, author, category, summary, source: '', paragraphs: body.split(/\n+/).filter(Boolean), ...event,
    } }],
  };
}

function validate(manifest, siteId) {
  check(manifest.siteId === siteId && validateSiteManifest(manifest).valid,
    'This revision does not match the site or contains unsupported content.');
  check(!manifest.editorial, 'This revision requires the full editorial workspace.');
  for (const page of manifest.pages) {
    if (!page.sections.some(s => s.type === 'article')) continue;
    const article = page.sections[0]?.props;
    check(['boxsized', 'visitnorthwood'].includes(siteId) && Array.isArray(article?.paragraphs)
      && JSON.stringify(page) === JSON.stringify(articlePage({
        ...article, slug: page.path.slice('/articles/'.length), body: article.paragraphs.join('\n'),
      }, siteId)), 'This revision requires the full editorial workspace.');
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

function input(value, field) {
  const text = typeof value === 'string' ? value.trim() : '';
  check(text && text.length <= COPY_LIMITS[field] && !/[<>\u0000-\u001f]/.test(text),
    'Use plain text within the character limits for both fields.');
  return text;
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
    const row = await query(`SELECT t.site_generation, t.coming_soon, t.marketing_version,
        t.draft_version, t.signup_version, c.manifest_json, c.version, c.manifest_sha256
      FROM tenants t JOIN tenant_site_configs c ON c.tenant_id=t.id
      WHERE t.id=? AND t.slug=? AND
        (c.version=t.draft_version OR (t.draft_version IS NULL AND c.status='published'))
      ORDER BY c.version DESC LIMIT 1`).first();
    check(row, 'Unknown site.', 404);
    const state = {
      siteId, generation: row.site_generation, comingSoon: !!row.coming_soon,
      draft: row.draft_version, published: row.marketing_version,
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
    return { manifest, props, publishedAt: target.published_at };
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
        pages: manifest.pages.length,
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
    if (action === 'save' || action === 'article') {
      const manifest = state.manifest;
      const props = validate(manifest, siteId);
      if (action === 'article') {
        check(['boxsized', 'visitnorthwood'].includes(siteId), 'Articles are unavailable.', 403);
        const edit = { ...fields };
        if (siteId === 'visitnorthwood' && fields.editing === fields.slug) {
          const saved = manifest.pages.find(p => p.path === '/articles/' + fields.slug)?.sections[0]?.props;
          if (saved?.collection === 'event') for (const key of Object.keys(EVENT_LIMITS)) {
            if (Object.hasOwn(saved, key) && !Object.hasOwn(edit, key)) edit[key] = saved[key];
          }
        }
        const page = articlePage(edit, siteId);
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
      validate(manifest, siteId);
      const serialized = JSON.stringify(manifest);
      check(new TextEncoder().encode(serialized).byteLength <= 512 * 1024, 'This revision is too large to publish.', 413);
      const digest = await sha256(serialized);
      result = await db.prepare(`INSERT INTO tenant_site_configs
        (tenant_id, version, status, manifest_json, manifest_sha256)
        SELECT id, (SELECT 1+MAX(version) FROM tenant_site_configs WHERE tenant_id=t.id),
          'draft', ?, ? FROM tenants t WHERE id=? AND slug=? AND site_generation=?`)
        .bind(serialized, digest, tenantId, siteId, generation).run();
    } else if (action === 'publish' || action === 'rollback') {
      check(state.comingSoon || authority.launch === true, 'Live changes are disabled.', 403);
      await checkedRevision(state, version, action === 'publish');
      result = await db.prepare(`UPDATE tenants SET marketing_version=?, site_generation=site_generation+1
        WHERE id=? AND slug=? AND site_generation=?`).bind(version, tenantId, siteId, generation).run();
    } else {
      check(action === 'launch' || action === 'pause', 'Unknown action.');
      check(state.published && (action === 'launch') === state.comingSoon,
        'Publish a marketing revision before changing visibility.');
      if (action === 'launch') {
        check(authority.launch === true, 'Launch is disabled.', 403);
        await checkedRevision(state, state.published, false, true);
      }
      result = await db.prepare(`UPDATE tenants SET coming_soon=?, site_generation=site_generation+1
        WHERE id=? AND slug=? AND site_generation=?`).bind(action === 'pause' ? 1 : 0, tenantId, siteId, generation).run();
    }
    check(result.meta.changes === 1, conflict, 409);
  }
  return { read, history, change };
}
