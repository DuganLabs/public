// Private editorial commands resolve authority again on every request.
import { renderPublicPreview } from '@duganlabs/basenative';
import { baseSecurityHeaders, htmlHeaders, json } from '@duganlabs/basenative/headers';
import { mountPaths, OWNER_PATHS } from '@duganlabs/basenative/render';
import { revisionEditor } from '@duganlabs/basenative/revision-editor';
import {
  BRAND_LIMITS, COLLECTION_ARTICLE_LIMITS, COPY_LIMITS, PAGE_LIMITS,
  informationPage, PublicationError, tenantPublisher,
} from '@duganlabs/greenput/publishing';
import { readBoundedText, TenantRequestError } from '@duganlabs/greenput/tenant-request';
import { articleCollections, isEditorialSite, collectionManifest, articleHeld, articleProfiles, articleView, AUTHOR_BIO_LIMIT } from '@duganlabs/greenput/editorial-collections';
import { draftReturn, libraryView } from './draft-library.js';
import { OWNER_MOUNTS } from './private-hosts.js';
import { publicationTarget, releasePolicy } from './publication-access.js';

const privateHeaders = {
  'cache-control': 'private, no-store, no-transform',
  'x-robots-tag': 'noindex, nofollow, noarchive',
  // Native POSTs must retain their Origin for same-site validation.
  'referrer-policy': 'same-origin',
};
const cookieName = '__Host-site-form';
const fail = (status, error) => json({ error }, status);
const editorBytes = 8192;
// URL-encoded UTF-8 may require nine bytes per UTF-16 code unit.
const articleBytes = 9 * Object.values(COLLECTION_ARTICLE_LIMITS).reduce((sum,n)=>sum+n,0) + 2048;
const pageBytes = 9 * Object.values(PAGE_LIMITS).reduce((sum,n)=>sum+n,0) + 2048;

function formCookies(request) {
  return (request.headers.get('cookie') ?? '').split(';').map(s => s.trim())
    .filter(s => s.startsWith(cookieName + '='));
}

async function command(request, articleEditor, limits, pageEditor) {
  const origin = new URL(request.url).origin;
  const tokens = formCookies(request);
  if (request.headers.get('origin') !== origin || tokens.length !== 1)
    throw new PublicationError('Reload the editor to verify this request.', 403);
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded')
    throw new PublicationError('Submit the editor form.', 415);
  const body = await readBoundedText(request, articleEditor ? articleBytes : pageEditor ? pageBytes : editorBytes);
  const params = new URLSearchParams(body);
  const token = params.get('token');
  if (!/^[a-f0-9]{32}$/.test(token) || tokens[0] !== cookieName + '=' + token)
    throw new PublicationError('Reload the editor to verify this request.', 403);
  const action = params.get('action');
  const fields = pageEditor ? action === 'page' && ['editing', ...Object.keys(PAGE_LIMITS)] : articleEditor
    ? ['article','author','category'].includes(action) ? ['editing', 'returnList', ...Object.keys(limits)] : ['hold', 'resume'].includes(action) && ['slug','returnList']
    : action === 'brand' ? Object.keys(BRAND_LIMITS)
    : action === 'save' ? ['headline', 'summary']
      : ['approve', 'publish', 'rollback'].includes(action) ? ['version']
        : ['launch', 'pause'].includes(action) && [];
  const generation = params.get('generation');
  if (!fields || !/^(0|[1-9]\d*)$/.test(generation)
    || (fields.includes('version') && !/^[1-9]\d*$/.test(params.get('version')))
    || [...params.keys()].some(key => !['action', 'token', 'generation', ...fields].includes(key)
      || params.getAll(key).length !== 1)) throw new PublicationError('Invalid form.', 400);
  return { ...Object.fromEntries(params), generation: Number(generation), version: Number(params.get('version')) };
}

export function preview(state, path, nonce, head, registry) {
  if (!state.draft || !state.manifest) return fail(404, 'no-draft');
  const source = path.startsWith('/articles/') ? articleView(state.manifest,path,{preview:true})
    : ['/events','/directory','/timeline','/projects','/articles'].includes(path) || /^\/(authors|categories)\//.test(path)
    ? collectionManifest(state.manifest,path,{registry,preview:true}) : state.manifest;
  const rendered = source && renderPublicPreview(source, path, { draft: true });
  if (!rendered) return fail(404, 'not-found');
  const headers = htmlHeaders(nonce, { extra: {
    ...privateHeaders, 'referrer-policy': 'no-referrer',
    'content-security-policy': "default-src 'none'; style-src 'nonce-" + nonce +
      "'; img-src data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; sandbox",
  } });
  return new Response(head ? null : rendered.html.replace('<style>', '<style nonce="' + nonce + '">'), { headers });
}

export async function publicationRoute(request, env, entry, branded, nonce, { registry, authorize, scoped } = {}) {
  const siteId = entry.config.manifest.siteId;
  if (!scoped && !releasePolicy(env, siteId).configured) return null;
  const mount = OWNER_MOUNTS[siteId] ?? '';
  const editorPath = mount + '/publish';
  const previewHref = mount + '/preview';
  const articles = editorPath + '/articles';
  const url = new URL(request.url);
  const action = url.pathname;
  const pagesPath = editorPath + '/pages';
  const pageEditor = action === pagesPath;
  const pagePreview = action.startsWith(previewHref + '/pages/');
  const profileKind = action === articles+'/authors' ? 'author' : action === articles+'/categories' ? 'category' : null;
  const articleEditor = action === articles || !!profileKind;
  const editorial = isEditorialSite(siteId);
  const choices = articleCollections(siteId, registry);
  const limits = profileKind ? {slug:72,title:profileKind==='author'?80:60,summary:260,...(profileKind==='author'?{biography:AUTHOR_BIO_LIMIT,source:512,citation:260}:{})} : articleEditor ? COLLECTION_ARTICLE_LIMITS : COPY_LIMITS;
  const isPreview = pagePreview || action === previewHref || action.startsWith(previewHref + '/articles/') || editorial && /^\/(authors|categories)\/[a-z0-9-]+$/.test(action.slice(previewHref.length)) || (editorial && ['/articles', ...choices.map(choice => choice.path)].some(path => action === previewHref + path));
  if (action !== editorPath && !pageEditor && !articleEditor && !isPreview) return null;
  const target = publicationTarget(entry);
  if (!target || url.origin !== 'https://' + target.ownerHost || (articleEditor && !editorial))
    return fail(404, 'not-found');
  const head = request.method === 'HEAD';
  if (!head && request.method !== 'GET' && (request.method !== 'POST' || isPreview)) return fail(405, 'read-only');
  if (!env.DB?.prepare) return fail(503, 'unavailable');
  try {
    const authority = await authorize(entry);
    if (!authority) return fail(403, 'publishing-forbidden');
    const launchEnabled = authority.launch;
    const publisher = tenantPublisher(env.DB, { tenantId: entry.tenantId, siteId, authority });
    if (isPreview) {
      const state = await publisher.read();
      const path = action.slice(previewHref.length) || '/';
      if ((scoped || pagePreview) && url.search && url.search !== '?revision=' + state.draft) return fail(409, 'stale-preview');
      if (pagePreview && !informationPage(state.manifest?.pages.find(page => page.path === path))) return fail(404, 'not-found');
      return preview(state, path, nonce, head, registry);
    }

    let submitted, error, invalidField, returnContext, status = 200;
    let editing = url.searchParams.get('edit');
    if (request.method === 'POST') {
      submitted = await command(request, articleEditor, limits, pageEditor);
      editing = submitted.editing;
      if (profileKind ? submitted.action !== profileKind : ['author','category'].includes(submitted.action)) return fail(400,'invalid-command');
      try {
        if(articleEditor && submitted.returnList) {
          returnContext=draftReturn(submitted.returnList,profileKind,choices,submitted.slug,await publisher.read(),submitted.generation);
        }
        await publisher.change(submitted);
        const latest=returnContext?await publisher.read():null;
        const list=returnContext&&latest?.manifest?libraryView(latest,profileKind,choices,new URLSearchParams(returnContext),action,{retry:true}):null;
        const location = list&&!list.status?list.current+'&result='+submitted.action: action + '?result=' + submitted.action + (articleEditor || pageEditor ? '&edit=' + submitted.slug : '');
        return new Response(null, { status: 303, headers: { ...baseSecurityHeaders(), ...privateHeaders, location } });
      } catch (err) {
        if (!(err instanceof PublicationError) || ![409, 422].includes(err.status)) throw err;
        status = err.status;
        error = err.message;
        invalidField = err.field;
      }
    }
    const state = await publisher.read();
    if (submitted && submitted.generation !== state.generation) {
      status = 409;
      invalidField = undefined;
      error = 'This site changed in another window. Review the latest draft before continuing.';
    }
    const retry = status === 422 && !state.invalidDraft;
    let article, savedArticle, library, pageFields;
    const pages = state.manifest?.pages.flatMap(page => {
      const info = informationPage(page);
      return info ? [{ title: info.title, detail: page.path, href: pagesPath + '?edit=' + info.slug }] : [];
    });
    if (pageEditor) {
      if (state.invalidDraft) return fail(409, 'draft-unavailable');
      pageFields = {};
      if (editing) {
        const path = '/pages/' + editing;
        const saved = informationPage(state.manifest.pages.find(page => page.path === path));
        if (!saved) return fail(404, 'not-found');
        pageFields = { ...saved, editing };
      }
      if (retry) pageFields = submitted;
    } else if (articleEditor) {
      if (state.invalidDraft) return fail(409, 'draft-unavailable');
      article = {};
      const params=submitted?new URLSearchParams(retry&&returnContext?{...returnContext,edit:editing}:editing?{edit:editing}:{}):url.searchParams;
      library=libraryView(state,profileKind,choices,params,action,{retry});
      if(library.status){status=library.status;error=library.error;editing=null;}
      if (editing && profileKind) {
        const profile = articleProfiles(state.manifest)[profileKind==='author'?'authors':'categories'].find(item=>item.slug===editing);
        if (!profile) return fail(404,'not-found');
        article = {...profile,editing};
      } else if (editing) {
        const page = state.manifest.pages.find(p => p.path === '/articles/' + editing && p.sections[0]?.type === 'article');
        if (!page) return fail(404, 'not-found');
        const props = page.sections[0].props;
        article = { ...props, editing, body: props.paragraphs.join('\n'),
          searchTitle: page.meta.title !== props.title ? page.meta.title : '',
          searchDescription: page.meta.description !== props.summary ? page.meta.description : '',
          release: page.meta.releaseAt?.slice(0,16), listing: page.meta.noindex ? 'unlisted' : 'listed', held: articleHeld(page) };
      }
      savedArticle = article;
      if (retry) article = submitted;
    } else {
      if (retry && submitted.action === 'save') Object.assign(state, { headline: submitted.headline, summary: submitted.summary });
      const revision = !submitted && url.searchParams.get('revision');
      Object.assign(state, await publisher.history(state, submitted ? null : url.searchParams.get('history'),
        revision ? Number(revision) : null));
    }

    const cookies = formCookies(request);
    const saved = cookies.length === 1 ? cookies[0].slice(cookieName.length + 1) : '';
    const token = /^[a-f0-9]{32}$/.test(saved) ? saved : crypto.randomUUID().replaceAll('-', '');
    const notices = { save: 'Private draft saved.', article: 'Article saved to the private draft.', author:'Author saved to the private draft.', category:'Category saved to the private draft.',
      brand: 'Brand saved to the private draft.', page: 'Page saved to the private draft.',
      hold: 'Article held in the draft. Publish to withdraw it.', resume: 'Hold lifted in the draft.',
      approve: 'Draft approved for publication.', publish: 'Revision published.', rollback: 'Revision restored.', launch: 'Revision is visible.', pause: 'Coming-soon page restored.' };
    const result = url.searchParams.get('result');
    const previewPath = path => previewHref + path + ((scoped || pageEditor) && state.draft ? '?revision=' + state.draft : '');
    const page = revisionEditor(branded, {
      nonce, email: authority.email, context: scoped ? 'Private site workspace' : undefined, paths: mount ? mountPaths(mount) : OWNER_PATHS,
      action, previewPath, token, state, article, savedArticle, error, invalidField, launchEnabled,
      pagesPath, pages, pageFields, pageLimits: PAGE_LIMITS, brandLimits: BRAND_LIMITS,
      directoryHref: scoped && env.SITE_GRANTS ? 'https://app.greenput.com/settings?tab=sites&site=' + encodeURIComponent(siteId) : null,
      brandFields: retry && submitted.action === 'brand' ? submitted : state.manifest?.brand,
      editorPath,
      approvalRequired: authority.approvalRequired, pauseEnabled: authority.pause !== false,
      profileKind, profiles: state.manifest ? articleProfiles(state.manifest) : {}, articlesPath: articles, library,
      articlesHref: !pageEditor && editorial && !state.invalidDraft ? articleEditor ? editorPath : articles : null,
      notice: Object.hasOwn(notices, result) ? notices[result] : null, limits, collectionChoices: choices,
      publicOrigin: 'https://' + branded.domain, sourceRequired: siteId === 'warrenmd',
    });
    const headers = htmlHeaders(nonce, { allowScript: true, allowFonts: true, extra: {
      ...privateHeaders, 'set-cookie': cookieName + '=' + token + '; Path=/; Secure; HttpOnly; SameSite=Strict',
    } });
    return new Response(head ? null : String(page), { status, headers });
  } catch (err) {
    if (err instanceof PublicationError || err instanceof TenantRequestError) return fail(err.status, 'request-rejected');
    return fail(503, 'publishing-unavailable');
  }
}
