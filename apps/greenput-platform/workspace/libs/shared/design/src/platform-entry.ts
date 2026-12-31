import { faviconLinks } from './favicon.generated.js';
import { greenputFavicon } from './favicon.js';
import {
  GP_PLATFORM_CSS,
  GP_PLATFORM_ROOT_ATTR,
  renderBnButton,
} from './platform.js';
import { GP_BASE_CSS, GP_TOKENS_CSS } from './tokens.js';
import { renderPageHero, SURFACE_CSS } from './surface/surface.js';

const entries = {
  account: {
    title: 'GreenPut accounts',
    lead: 'Customers can view jobs, estimates and invoices. Business owners and team members can open their workspace. Use the passkey for the account you choose.',
    actions:
      renderBnButton('Customer portal', {
        href: 'https://app.greenput.com/portal/login',
      }) +
      renderBnButton('Business sign-in', {
        variant: 'bordered',
        href: 'https://app.greenput.com/login',
      }),
  },
  admin: {
    title: 'GreenPut administration',
    lead: 'Open Settings in the Business portal. Site management requires a linked workspace. Platform records require an administrator passkey.',
    actions:
      renderBnButton('Sites and domains', {
        href: 'https://app.greenput.com/settings?tab=sites',
      }) +
      renderBnButton('Platform administration', {
        variant: 'bordered',
        href: 'https://app.greenput.com/settings?tab=platform',
      }),
  },
  brand: {
    title: 'GreenPut brand assets',
    lead: 'Download the GreenPut browser icon as a scalable SVG or a traditional ICO file.',
    actions: `<a data-bn="bn-button" data-variant="prominent" data-size="large" href="/favicon.svg" download="greenput.svg">Download SVG</a>
      <a data-bn="bn-button" data-variant="bordered" data-size="large" href="/favicon.ico" download="greenput.ico">Download ICO</a>
      ${renderBnButton('Workspace branding', { variant: 'borderless', href: 'https://app.greenput.com/settings?tab=branding' })}`,
  },
};

// Static first-party destinations share one shell. No incoming origin, query,
// cookie or tenant input is used to construct a link or determine access.
export function platformEntry(
  request: Request,
  id: keyof typeof entries,
): Response | null {
  const path = new URL(request.url).pathname;
  if (path !== '/' && path !== '/brand.css') return greenputFavicon(request);
  if (!['GET', 'HEAD'].includes(request.method))
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
  const css = path === '/brand.css';
  const { title, lead, actions } = entries[id];
  const body = css
    ? `@layer tokens, reset, base, components, states;
      ${GP_PLATFORM_CSS}
      ${GP_TOKENS_CSS}
      @layer base { ${GP_BASE_CSS} }
      ${SURFACE_CSS}`
    : `<!doctype html>
<html lang="en" ${GP_PLATFORM_ROOT_ATTR}>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  ${faviconLinks}
  <link rel="stylesheet" href="/brand.css">
</head>
<body>
<main data-bn="bn-page">
  ${renderPageHero({
    id,
    headingHtml: title,
    lead,
    actionsHtml: actions,
    visualHtml:
      '<img src="/favicon.svg" width="160" height="160" alt="GreenPut browser icon">',
  })}
</main>
</body>
</html>`;
  return new Response(request.method === 'HEAD' ? null : body, {
    headers: {
      'Content-Type': (css ? 'text/css' : 'text/html') + '; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'self'; img-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
