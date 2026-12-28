// Documentation-only shared shell extracted from the authored workspace patterns.
import { CATALOG_CSS } from './catalog-styles.js';
import { GLASS_CSS, GLASS_FONTS } from './liquid-glass.js';
import { WORKSPACE_GLASS } from './workspace-glass.js';
import { withIconSprite } from './document-icons.js';
import { html, raw } from './escape.js';
import { DOCUMENT_FIGURE_CSS } from './document-figure.js';
import { bnWorkspaceSection } from './workspace-section.js';
import { bnFooter, bnNavbar, bnGroupedList } from './components.js';
import { hasMark, inlineMark } from './logo.js';
import { emitBrandCss } from './brand.js';
import { PAGE_CSS } from './styles.js';
import { APPEARANCE_CSS, PAGE_APPEARANCE_CSS } from './appearance.js';
const navigationCss = `@layer components {
  .nav-chrome[data-variant="workspace"]{background:var(--color-background-grouped-2)}
  [data-variant="workspace"] .nav{padding-block:min(var(--spacing-3),12px) 0;row-gap:var(--spacing-1)}
  [data-variant="workspace"] :is(.brand,.navlink){min-block-size:44px}
  [data-variant="workspace"] .navlink{border:0;background:transparent;gap:var(--spacing-2);border-radius:var(--size-radius-sm);padding-inline:0;min-inline-size:var(--size-target-min);max-inline-size:100%;overflow-wrap:anywhere;line-height:1.35}
  [data-variant="workspace"] .navlink svg{flex:none}
  [data-variant="workspace"] .nav>.navlink{color:var(--color-text-label-2);margin-inline-start:auto}
  [data-variant="workspace"] .nav-links{flex-basis:100%;gap:var(--spacing-1) clamp(var(--spacing-3),3vw,var(--spacing-7))}
  [data-variant="workspace"] .nav-links>.navlink{min-block-size:48px;border-block-end:3px solid transparent;border-radius:0;color:var(--color-text-label-2)}
  [data-variant="workspace"] .nav-links>[aria-current=page]{border-color:currentColor;color:var(--color-tint-strong);font-weight:var(--font-weight-semibold)}
  [data-variant="workspace"] .nav-more{display:none;margin-inline-start:auto;cursor:pointer}
  [data-variant="workspace"] .nav-destinations{flex-basis:100%;padding:var(--spacing-2);max-inline-size:100%;color:var(--color-text-label);background:var(--color-background-grouped-2)}
  [data-variant="workspace"] .nav-destinations .navlink{display:flex;justify-content:space-between;text-align:start;padding:var(--spacing-2) var(--spacing-3)}
  [data-variant="workspace"] .nav-destinations svg{color:var(--color-text-label-2)}
  @media (max-width:37rem){[data-variant="workspace"] .nav-links>a svg{display:none}}
  @media (max-width:24rem){[data-variant="workspace"] .nav{column-gap:var(--spacing-2)}[data-variant="workspace"] .nav-links{justify-content:space-between;column-gap:var(--spacing-2)}[data-variant="workspace"] .nav-links>.navlink{font-size:var(--font-footnote-size);gap:var(--spacing-1)}}
  @media (hover:hover){[data-variant="workspace"] .navlink:hover{text-decoration:underline;text-underline-offset:.2em}}
  @supports selector(:popover-open){
    [data-variant="workspace"] .nav-more{display:inline-flex;anchor-name:--workspace-tools}
    [data-variant="workspace"] .nav-links:has(:popover-open) .nav-more svg{transform:rotate(180deg)}
    [data-variant="workspace"] .nav-destinations{position:fixed;inset:auto;inset-block-start:min(7rem,25vh);inset-inline-end:max(var(--spacing-4),calc((100vw - 1056px)/2),var(--spacing-safe-right));margin:0;inline-size:min(20rem,90vw);max-block-size:min(15rem,60vh);max-block-size:min(15rem,60dvh);overflow:auto;overscroll-behavior:contain;border:1px solid var(--color-border-separator);border-radius:var(--size-radius-lg);box-shadow:var(--shadow-raised)}
    [data-variant="workspace"] .nav-destinations .navlink{scroll-margin-block:var(--spacing-2)}
    @media (min-width:64rem) and (min-height:30rem){html:has(.nav-destinations:popover-open){scroll-padding-block-start:min(22rem,65vh)}}
    @supports (top:anchor(bottom)){
      [data-variant="workspace"] .nav-destinations{position:absolute;position-anchor:--workspace-tools;inset-block-start:anchor(bottom,7rem);inset-inline-end:max(var(--spacing-4),anchor(right,var(--spacing-4)))}
    }
  }
  /* The workspace masthead has a separate row for primary destinations. */
  @media(width > 64rem) and (height > 30rem){
    .nav-chrome[data-variant="workspace"]+.workspace :is(:focus-visible,:target,[tabindex="-1"]){scroll-margin-block-start:calc(var(--spacing-20) + var(--spacing-12) + var(--spacing-3))}
  }
  @media (forced-colors:active){[data-variant="workspace"] .nav-links>[aria-current=page]{border-color:Highlight}}
}`;

const workspaceCss = `@layer components {
  .workspace-section .btn.ghost{background:var(--color-tint-fill);color:var(--color-tint-strong);border-radius:var(--size-radius-md)}
  .nav-chrome:not([data-variant=workspace]){background:var(--color-background-grouped-2)}
  .nav-chrome:not([data-variant=workspace]) .nav{row-gap:0}
  .nav-chrome:not([data-variant=workspace]) .navlink{background:transparent;color:var(--color-tint-strong);font:var(--font-subheadline);font-weight:var(--font-weight-medium);min-block-size:44px;min-inline-size:44px;border:0;box-shadow:none;padding-inline:0;border-radius:var(--size-radius-sm)}
  .nav-chrome:not([data-variant=workspace]) .nav-links{gap:0 clamp(var(--spacing-3),3vw,var(--spacing-6))}
  @media(max-width:37rem){
    .nav-chrome:not([data-variant=workspace]) .nav-links{flex-basis:100%;border-block-start:1px solid var(--color-border-separator);margin-block-start:var(--spacing-2)}
    .nav-chrome:not([data-variant=workspace]) .nav{padding-block-end:0}
  }
  @media(hover:hover){.nav-chrome .navlink:hover{text-decoration:underline;text-underline-offset:.25em}}
  .nav-chrome .nav-links{gap:var(--spacing-2);max-inline-size:100%}
  @media(max-width:64rem),(max-height:30rem){.nav-chrome{position:static}}
  .workspace{container-type:inline-size;padding-block:clamp(var(--spacing-5),4vw,var(--spacing-8));overflow-wrap:anywhere}
  .workspace h1{font-family:var(--font-family-hero,var(--font-family-display));letter-spacing:var(--font-hero-tracking,var(--font-large-title-tracking));font-weight:var(--font-hero-weight,var(--font-weight-bold));font-size:clamp(2rem,1.5rem + 2vw,2.75rem);margin-block-end:var(--spacing-6)}
  .workspace p{margin:0;color:var(--color-text-label-2);line-height:1.48}
  .workspace .workspace-kicker{font:var(--font-subheadline);color:var(--color-tint-strong);font-weight:var(--font-weight-semibold);margin-block-end:var(--spacing-1)}
  .workspace-grid,.workspace-stack,.workspace-section,.workspace-section form{display:grid;align-content:start;gap:var(--spacing-5);min-inline-size:0}
  .workspace-section{padding:clamp(var(--spacing-4),3cqi,var(--spacing-7));background:var(--color-background-grouped-2);border:1px solid var(--color-border-separator);border-radius:var(--size-radius-xl)}
  .workspace .stats[data-layout="inline"]{display:flex;flex-wrap:wrap;gap:var(--spacing-4);margin:0;background:none;box-shadow:none}
  .workspace .stats[data-layout="inline"] .stat{flex:1 1 auto;padding:0;background:transparent;box-shadow:none}
  .workspace .stats[data-layout="summary"]{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:var(--spacing-4);margin:0;background:none;box-shadow:none}
  .workspace .stats[data-layout="summary"] .stat{padding:0;background:transparent;font-variant-numeric:tabular-nums}
  .workspace-section h2{font:var(--font-title-2);font-weight:var(--font-weight-bold)}
  .workspace-section p,.workspace-section li{font-size:var(--font-subheadline-size)}
  .workspace-section .lf-row{min-inline-size:0}
  .workspace-section :is(input:not([type=checkbox],[type=radio]),textarea,select){min-block-size:var(--spacing-12);font-size:max(1rem,1em);border:1px solid var(--color-text-label-3);line-height:1.5}
  .workspace-section fieldset{border:0;min-inline-size:0;padding:0;margin:0}
  .workspace-section legend{font-weight:var(--font-weight-semibold);padding:0}
  .workspace-section [data-bn="field-group"]{display:grid;gap:var(--spacing-4);min-inline-size:0}
  .workspace-section [data-bn="field-group"]>legend{inline-size:100%;font:var(--font-headline);font-weight:var(--font-weight-semibold);margin-block-end:var(--spacing-4);padding-block-start:var(--spacing-5);border-block-start:1px solid var(--color-border-separator)}
  .workspace-section [data-bn="field-pair"]{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(15rem,100%),1fr));align-items:start;gap:var(--spacing-4);min-inline-size:0}
  .workspace-section [data-bn="field-pair"]>.lf-row{display:grid;grid-row:span 3;grid-template-rows:subgrid;row-gap:0;align-items:start}
  .workspace-section [data-bn="field-pair"] label{align-self:end}
  .workspace-section [data-bn="field-group"] .field-hint{color:var(--color-text-label-2);line-height:1.45}
  .workspace-section [data-bn="field-group"] :is(input,textarea){min-inline-size:0}
  /* A script-free select controls only its own group. On older browsers
     all fields remain reachable. Never suppress server corrections. */
  @supports selector(:has(option:checked)) and selector(input:user-valid){
    .workspace-conditions:not(:has(option[data-reveals~="dates"]:checked))>[data-when="dates"]:not([data-retained],:has(:invalid,:user-valid,:user-invalid)),
    .workspace-conditions:not(:has(option[data-reveals~="location"]:checked))>[data-when="location"]:not([data-retained],:has(:invalid,:user-valid,:user-invalid)){display:none}
  }
  .workspace-section .consent{align-items:center;margin-block:0}
  .workspace-section .consent-text{padding:0;flex:1}
  .workspace-section .consent label{display:flex;align-items:center;min-block-size:var(--spacing-12);font:var(--font-subheadline)}
  .workspace-section .consent label.choice-detail{display:grid;align-content:center;gap:var(--spacing-1);padding-block:var(--spacing-2);font:var(--font-footnote)}
  .workspace-section .choice-detail strong{color:var(--color-text-label);font:var(--font-subheadline);font-weight:var(--font-weight-semibold);font-variant-numeric:tabular-nums}
  .workspace-section textarea{resize:vertical}
  .workspace :is(a,button){min-block-size:var(--spacing-12);white-space:normal;text-align:center;justify-self:start}
  .workspace-actions{display:flex;align-items:center;flex-wrap:wrap;gap:var(--spacing-3)}
  .workspace-pair{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(23rem,100%),1fr));gap:var(--spacing-5)}
  .workspace-pair figure{margin:0;min-inline-size:0;display:grid;gap:var(--spacing-3);align-content:start}
  .workspace-pair img{display:block;max-inline-size:100%;height:auto;margin-inline:auto;border-radius:var(--size-radius-lg);box-shadow:0 0 0 var(--size-hairline) var(--color-border-separator)}
  .workspace-pair a{display:inline-flex;align-items:center}
  .workspace-section :is(ol,ul){margin:0;padding-inline-start:var(--spacing-5)}
  .workspace-section li+li{margin-block-start:var(--spacing-4)}
  .workspace-section .grouped-list ul{padding:0}
  .workspace-section .grouped-list li{margin:0}
  .workspace-section .grouped-list.inset ul{box-shadow:none;border-radius:0;border-block:1px solid var(--color-border-separator)}
  .workspace-section .grouped-list .grouped-row{padding-inline:0}
  .workspace-section .grouped-row:not(:last-child)::after{inset-inline-start:0}
  .workspace-section .grouped-list li:has(>.grouped-link){padding:0}
  .workspace-section .grouped-row[data-layout=actions]{flex-wrap:wrap;gap:0 var(--spacing-2);padding-block:var(--spacing-2)}
  .workspace-section .grouped-row[data-layout=actions]>.grouped-link{flex:1 1 10rem;min-inline-size:0}
  .workspace-section .grouped-row[data-layout=actions]>.btn{min-block-size:44px;padding-inline:var(--spacing-3);margin-inline-start:auto}
  .workspace-section .grouped-row[data-layout=actions]>.grouped-link b{color:var(--color-tint-strong)}
  .workspace-section .grouped-row[data-layout=actions]>p{font:var(--font-footnote);padding-block-end:var(--spacing-3)}
  .workspace-section :is(h2,h3)+p{margin-block-start:calc(-1 * var(--spacing-3));max-inline-size:72ch}
  .workspace-section .grouped-link .ic:has(.mk){border-radius:var(--size-radius-lg);background:none}
  .workspace-section .grouped-detail{font:var(--font-subheadline);line-height:1.45;margin-block-start:var(--spacing-1)}
  /* Only static facts use a label/value layout. Links keep their destination first. */
  .workspace [data-layout=facts]{container-type:inline-size}
  .workspace [data-layout=facts] .grouped-row>.grouped-copy:has(.grouped-detail){display:grid;gap:var(--spacing-1) var(--spacing-4);align-items:baseline}
  .workspace [data-layout=facts] .grouped-row>.grouped-copy:has(.grouped-detail) b{font:var(--font-subheadline);font-weight:var(--font-weight-medium);color:var(--color-text-label-2)}
  .workspace [data-layout=facts] .grouped-row>.grouped-copy .grouped-detail{margin:0;color:var(--color-text-label);font:var(--font-callout);font-variant-numeric:tabular-nums;line-height:1.45}
  @container (min-width:26rem){
    .workspace [data-layout=facts] .grouped-row>.grouped-copy:has(.grouped-detail){grid-template-columns:minmax(6rem,30%) minmax(0,1fr)}
  }
  .workspace [data-bn=media-review]{display:grid;align-items:start;grid-template-columns:minmax(0,1fr);gap:var(--spacing-5)}
  .workspace [data-bn=media-review] .document-figure{margin:0}
  .workspace [data-bn=media-review] .document-figure details{inline-size:100%;border-block:1px solid var(--color-border-separator)}
  .workspace [data-bn=media-review] summary{color:var(--color-tint-strong);font:var(--font-subheadline);font-weight:var(--font-weight-semibold)}
  @container (min-width:49rem){
    .workspace [data-bn=media-review]{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:var(--spacing-8)}
    .workspace [data-bn=media-review] .grouped-row:first-child{padding-block-start:0;min-block-size:0}
  }
  .workspace-section .grouped-link:focus-visible{border-radius:var(--size-radius-md)}
  .workspace-section .grouped-link{text-align:start;padding:var(--spacing-3) var(--spacing-1);min-block-size:var(--spacing-12)}
  @media(max-width:24rem){
    .workspace-section :is(.grouped-row,.grouped-link){column-gap:var(--spacing-2)}
  }
  .workspace-section .grouped-link>svg[data-bn=icon]{margin-inline-end:calc(-1 * var(--spacing-1))}
  .workspace-section li form{margin-block-start:var(--spacing-2)}
  .workspace-section pre{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font:var(--font-subheadline);font-family:var(--font-family-mono);line-height:1.6}
  .workspace-section summary{min-block-size:var(--spacing-12)}
  .workspace-section details+details{border-block-start:1px solid var(--color-border-separator)}
  .workspace-section details[open]>.workspace-stack{margin-block:var(--spacing-3)}
  .workspace-section details p{padding-block-end:var(--spacing-4)}
  .workspace .workspace-note{margin-block:0 var(--spacing-5);padding:var(--spacing-4);border-radius:var(--size-radius-lg);background:var(--color-background-grouped-2);border-inline-start:var(--spacing-1) solid var(--color-success-strong);color:var(--color-text-label)}
  .workspace .workspace-note[role=alert]{border-color:var(--color-danger-strong)}
  .workspace :is(:focus-visible,:target,[tabindex="-1"]){scroll-margin-block:var(--spacing-20)}
  /* With static navigation there is no bar to clear. At large text sizes
     a desktop offset can push the control following a heading off screen. */
  @media(max-width:64rem),(max-height:30rem){
    .workspace :is(h1,h2,h3)[tabindex="-1"]{scroll-margin-block:var(--spacing-3)}
  }
  /* Keep the workspace context on Skip to content and the disclosure heading
     above a linked list clear of the sticky bar. */
  @media(width > 64rem) and (height > 30rem){
    main.workspace,
    .workspace-section details > summary + .grouped-list[tabindex="-1"]{scroll-margin-block-start:calc(var(--spacing-20) + var(--spacing-12))}
    /* A compact sticky masthead still needs clearance for the full heading,
       including font metrics and its focus outline. */
    .workspace-section h2>span[id][tabindex="-1"]{display:block;scroll-margin-block-start:calc(var(--spacing-20) + var(--spacing-8) + var(--spacing-safe-top))}
  }
  @container (min-width:46rem){.workspace-grid{grid-template-columns:minmax(0,1.65fr) minmax(18rem,1fr);align-items:start}}
}`.replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, '');


// This shell never mounts page scripts or action handlers.
export const documentationStyles = workspaceCss + APPEARANCE_CSS + PAGE_APPEARANCE_CSS +
  GLASS_FONTS + GLASS_CSS + WORKSPACE_GLASS + CATALOG_CSS;

export function bnWorkspace({ manifest, nonce, title, context, links, content, sidebar, publicDescription, privateApp = false, notice, error, documentFigure = false }) {
  const { siteId, brand, siteName = siteId } = manifest;
  const brandMark = hasMark(manifest)
    ? html`<span class="mark mark-svg" aria-hidden="true">${raw(inlineMark(manifest))}</span>` : '';
  const navbar = bnNavbar({ brandName: siteName, brandMark, links });
  return withIconSprite(html`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
${publicDescription ? html`<meta name="description" content="${publicDescription}">` : html`<meta name="robots" content="noindex,nofollow">`}<title>${title} - ${siteName}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-light.png" type="image/png" media="(prefers-color-scheme: light)">
<link rel="icon" href="/favicon-dark.png" type="image/png" media="(prefers-color-scheme: dark)">
<link rel="alternate icon" href="/favicon.ico" sizes="any">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style nonce="${nonce}">${raw(emitBrandCss(brand, siteId, { pageAppearance: true }))}${raw(PAGE_CSS)}</style>
${privateApp ? html`<style nonce="${nonce}">${raw(workspaceCss + APPEARANCE_CSS + PAGE_APPEARANCE_CSS + GLASS_CSS + WORKSPACE_GLASS + (documentFigure ? DOCUMENT_FIGURE_CSS : ''))}</style>` : html`<link rel="stylesheet" nonce="${nonce}" href="/_bn/glass.css">`}</head>
<body data-bn-docs><a class="skip" href="#main">Skip to content</a>${navbar}
<main class="wrap workspace" id="main" tabindex="-1" data-bn="workspace" data-template="AdminConsolePage">
${context ? html`<p class="workspace-kicker">${context}</p>` : ''}<h1>${title}</h1>
${error ? html`<div class="workspace-note" id="workspace-note" role="alert">${error}</div>` : notice ? html`<div class="workspace-note" role="status">${notice}</div>` : ''}
<div class="${sidebar ? 'workspace-grid' : 'workspace-stack'}"><div class="workspace-stack">${content}</div>
${sidebar ? html`<aside class="workspace-stack">${sidebar}</aside>` : ''}</div>
</main>${bnFooter({ appearance: 'page', copyright: siteName + ' - Theme for this page' })}</body></html>`.s);
}

export { bnWorkspaceSection } from './workspace-section.js';


export function bnWorkspaceDirectory({ items, title, description, empty }) {
  const destinations = items.map(item => {
    const identity = { brand: { mark: item.mark } };
    return hasMark(identity) ? { ...item, icon: raw(inlineMark(identity)) } : item;
  });
  return bnWorkspaceSection(title, html`<p>${description}</p>
    ${items.length ? bnGroupedList({ items: destinations, ariaLabel: title }) : html`<p>${empty}</p>`}`);
}
