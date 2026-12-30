import { allowedOwners, requireOwner, builderCatalog, builderReference, bnWorkspace,
  bnWorkspaceDirectory, documentationStyles } from '@duganlabs/basenative';
import { baseSecurityHeaders, htmlHeaders } from '@duganlabs/basenative/headers';
import { faviconSvg } from '@duganlabs/basenative/logo';
import assets from '../tenants/basenative/brand/assets.generated.js';
import identity from '../tenants/basenative/brand/brand.basenative.json' with { type: 'json' };
import factories from '../../../libs/basenative/src/framework-factories.generated.json' with { type: 'json' };
import { fontResponse } from './font-response.js';

// A separate, opt-in documentation origin. No tenant entry, customer data,
// signup, publication state, provider integrations or private handoff is read.
const origin = 'https://docs.basenative.com';
const manifest = Object.freeze({ siteId: 'basenative', siteName: 'BaseNative', schemaVersion: 1,
  brand: Object.freeze({ mark: identity.brand.mark, primary: identity.brand.primary, secondary: identity.brand.secondary,
    description: 'Develop accessible server-rendered sites with semantic HTML and native controls.' }) });
const cache = 'public, no-cache, no-transform';
const privateCache = 'private, no-store, no-transform';
const noindex = { 'x-robots-tag': 'noindex, nofollow, noarchive' };
const held = (request, status, code) => new Response(
  request.method === 'HEAD' ? null : JSON.stringify({ error: code }), { status,
    headers: { ...baseSecurityHeaders(), ...noindex, 'cache-control': privateCache,
      'content-type': 'application/json; charset=utf-8' } });
const iconFiles = Object.freeze({
  '/favicon.ico': ['faviconIco', 'image/x-icon'],
  '/favicon-light.png': ['faviconLight', 'image/png'],
  '/favicon-dark.png': ['faviconDark', 'image/png'],
  '/apple-touch-icon.png': ['appleTouchIcon', 'image/png'],
});
function readOnly(request, body, headers, status = 200) {
  return new Response(request.method === 'HEAD' ? null : body, { status, headers });
}
const publicHeaders = (type, cacheControl = cache) => ({ ...baseSecurityHeaders(), 'content-type': type, 'cache-control': cacheControl,
  'cross-origin-resource-policy': 'same-origin' });

export async function documentationHost(request, env) {
  const url = new URL(request.url);
  // Disabled by default; activating the new host requires separate approval.
  if (url.origin !== origin || env.GREENPUT_DOCS_ENABLED !== 'true') return null;
  if (!['GET', 'HEAD'].includes(request.method)) return held(request, 405, 'method-not-allowed');
  if (url.search.length > 256) return held(request, 400, 'unexpected-parameter');
  const path = url.pathname;
  if (path.startsWith('/_bn/fonts/')) return fontResponse(request);
  if (path === '/_bn/glass.css' && !url.search) return readOnly(request, documentationStyles, publicHeaders('text/css; charset=utf-8'));
  if (path === '/favicon.svg' && !url.search) return readOnly(request, faviconSvg(manifest), publicHeaders('image/svg+xml', 'public, max-age=86400, no-transform'));
  if (Object.hasOwn(iconFiles, path) && !url.search) {
    const [asset, type] = iconFiles[path];
    return readOnly(request, Uint8Array.from(atob(assets[asset]), c => c.charCodeAt(0)), publicHeaders(type, 'public, max-age=86400, no-transform'));
  }
  if (path === '/llms.txt') {
    if (url.search) return held(request, 400, 'unexpected-parameter');
    return readOnly(request, builderReference(factories), publicHeaders('text/plain; charset=utf-8'));
  }

  const interactive = path === '/playground';
  const guide = /^\/packages(?:\/([a-z-]+))?$/.exec(path);
  const component = /^\/components(?:\/([a-z-]+))?$/.exec(path);
  if (path !== '/' && !interactive && !guide && !component) return held(request, 404, 'not-found');
  const params = url.searchParams;
  const supported = path === '/' ? ['example'] : interactive ? ['example', 'variant'] : [];
  if ([...params.keys()].some(key => !supported.includes(key) || params.getAll(key).length !== 1)
      || [...params.values()].some(value => !/^[a-z-]{1,64}$/.test(value))) {
    return held(request, 400, 'unexpected-parameter');
  }

  const nonce = crypto.randomUUID().replaceAll('-', '');
  if (interactive) {
    // Only the primary passkey owner, scoped to the documentation origin.
    // Do not accept reader, access-JWT, developer, or local-dev principals.
    let who;
    try { who = await requireOwner(request, { OWNER_AUTH_SECRET: env.OWNER_AUTH_SECRET,
      OWNER_EMAILS: env.OWNER_EMAILS }); } catch { /* fail closed */ }
    if (who?.role !== 'owner' || who.method !== 'passkey'
        || who.email?.toLowerCase() !== allowedOwners(env)[0]) {
      const denied = bnWorkspace({ manifest, nonce, title: 'Playground access is restricted',
        context: 'Developer documentation', links: [{ label: 'Documentation', href: '/' }],
        content: bnWorkspaceDirectory({ title: 'Explore the public examples',
          description: 'The interactive playground is currently available only to the primary site owner.',
          items: [{ title: 'Section catalog', href: '/#catalog' }, { title: 'Package guides', href: '/packages' }] }) });
      return readOnly(request, denied, htmlHeaders(nonce, { allowFonts: true,
        extra: { ...noindex, 'cache-control': privateCache } }), 403);
    }
  }
  const document = builderCatalog({ manifest, nonce, interactive, example: params.get('example'),
    variant: params.get('variant'), packageGuide: guide ? guide[1] ?? '' : undefined,
    component: component ? component[1] ?? '' : undefined, factories });
  if (!document && (guide || component)) {
    const directory = guide ? { label: 'Package guides', href: '/packages' } : { label: 'Components', href: '/components' };
    const missing = bnWorkspace({ manifest, nonce, siteIcons: true, documentation: true,
      title: guide ? 'Tutorial not found' : 'Component not found', context: 'Developer documentation',
      links: [directory, { label: 'Site builder', href: '/' }, { label: 'Text reference', href: '/llms.txt' }],
      content: bnWorkspaceDirectory({ title: 'Choose a current example',
        description: 'This bookmark does not match a current example. Browse the directory or try a working example.',
        items: [{ title: directory.label, href: directory.href },
          guide ? { title: 'Run the Button tutorial', href: '/packages/components' }
            : { title: 'Button reference', href: '/components/button' }] }) });
    return readOnly(request, missing, htmlHeaders(nonce, { allowFonts: true,
      extra: { ...noindex, 'cache-control': privateCache } }), 404);
  }
  if (!document) return held(request, 400, 'unknown-example');
  return readOnly(request, document, htmlHeaders(nonce, { allowFonts: true,
    extra: interactive ? { ...noindex, 'cache-control': privateCache } : { 'cache-control': cache } }));
}
