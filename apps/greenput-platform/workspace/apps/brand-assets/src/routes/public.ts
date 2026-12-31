import {
  faviconLinks,
  GP_BASE_CSS,
  GP_PLATFORM_CSS,
  GP_PLATFORM_ROOT_ATTR,
  GP_TOKENS_CSS,
  greenputFavicon,
  minifyCss,
  renderBnButton,
  renderPageHero,
  SURFACE_CSS,
} from '@greenput/shared/design';

// This page has no workspace context. Its only downloads are the approved
// first-party tab icons that the rest of GreenPut already serves.
const page = `<!doctype html>
<html lang="en" ${GP_PLATFORM_ROOT_ATTR}>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>GreenPut brand assets</title>
  ${faviconLinks}
  <link rel="stylesheet" href="/brand.css">
</head>
<body>
<main data-bn="bn-page">
  ${renderPageHero({
    id: 'brand',
    headingHtml: 'GreenPut brand assets',
    lead: 'Download the GreenPut browser icon as a scalable SVG or a traditional ICO file.',
    visualHtml:
      '<img src="/favicon.svg" width="160" height="160" alt="GreenPut browser icon">',
    actionsHtml: `<a data-bn="bn-button" data-variant="prominent" data-size="large" href="/favicon.svg" download="greenput.svg">Download SVG</a>
      <a data-bn="bn-button" data-variant="bordered" data-size="large" href="/favicon.ico" download="greenput.ico">Download ICO</a>
      ${renderBnButton('Workspace branding', {
        variant: 'borderless',
        href: 'https://app.greenput.com/settings?tab=branding',
      })}`,
  })}
</main>
</body>
</html>`;

let styles: string | undefined;

export function publicBrandAsset(
  request: Request,
  path: string,
): Response | null {
  if (path === '/') {
    return new Response(page, {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      },
    });
  }
  if (path === '/brand.css') {
    styles ??= minifyCss(`
      @layer tokens, reset, base, components, states;
      ${GP_PLATFORM_CSS}
      ${GP_TOKENS_CSS}
      @layer base { ${GP_BASE_CSS} }
      ${SURFACE_CSS}
    `);
    return new Response(styles, {
      headers: {
        'Content-Type': 'text/css; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      },
    });
  }
  return greenputFavicon(request);
}
