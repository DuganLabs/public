import { html, raw } from './escape.js';
import { bnButton, bnSection } from './components.js';
import { iconReference } from './icon-reference.js';
import { marks } from './marks/index.js';
import { inlineMark } from './logo.js';
import { bnIdentityIllustration, IDENTITY_CSS } from './identity-art.js';

// Presentation slots apply to approved media only. Published headings, form,
// consent and the existing section order remain owned by the site manifest.
const mediaPath = /^\/_bn\/media\/[a-z0-9-]+\.webp$/;
export function photo(media, priority = false) {
  if (!mediaPath.test(media?.src)) return '';
  if (media.square && mediaPath.test(media.smallSrc)) {
    return html`<img data-bn="photo" width="1200" height="1200" src="${media.src}" srcset="${media.smallSrc} 640w, ${media.src} 1200w" sizes="(min-width: 80rem) 38rem, (min-width: 56rem) 48vw, (min-width: 44rem) 42rem, 95vw" alt="${media.alt ?? ''}" loading="${priority ? 'eager' : 'lazy'}" fetchpriority="${priority ? 'high' : 'auto'}" decoding="async">`;
  }
  return html`<img data-bn="photo" width="1440" height="960" src="${media.src}" alt="${media.alt ?? ''}" loading="${priority ? 'eager' : 'lazy'}" fetchpriority="${priority ? 'high' : 'auto'}" decoding="async">`;
}
export const kicker = label => label ? html`<span data-bn="kicker">${label}</span>` : '';
export const symbol = name => raw(iconReference(name, 24));

export function featureRow(feature) {
  if (!feature) return '';
  return bnSection({
    variant: 'wrap',
    content: html`<div data-bn="feature-row">${photo(feature)}<div>${kicker(feature.category)}
      <h2>${feature.title}</h2><p class="lede">${feature.text}</p>
      ${bnButton({ label: feature.link.label, href: feature.link.href, iconEnd: raw(iconReference('arrow')), variant: 'ghost' })}</div></div>`,
  });
}

// Trusted marketing composition: mark and destination must share a registered
// identity. Manifest content cannot inject an arbitrary link or artwork.
export function showcaseArt(mark, siteId) {
  if (mark !== siteId || !Object.hasOwn(marks, mark)) return '';
  const art = bnIdentityIllustration(mark);
  return art ? html`<div data-bn="portfolio-art">${art}</div>` : '';
}

const textField = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
function isPublicOrigin(value) {
  if (typeof value !== 'string' || value.length > 253) return false;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && u.username === '' && u.password === ''
      && u.port === '' && u.pathname === '/' && u.search === '' && u.hash === ''
      && u.hostname.includes('.') && !/^(?:private|admin|account|app)\./.test(u.hostname)
      && !/^(?:localhost|(?:\d{1,3}\.){3}\d{1,3})$/.test(u.hostname)
      && !u.hostname.endsWith('.local') && !u.hostname.endsWith('.localhost');
  } catch { return false; }
}
export function validPortfolio(portfolio, allowedOrigins) {
  // This mapping is injected by the trusted host configuration, never by editable content.
  if (!allowedOrigins || typeof allowedOrigins !== 'object' || Array.isArray(allowedOrigins)) return false;
  if (!textField(portfolio?.heading, 80) || !textField(portfolio?.intro, 280)
      || !Array.isArray(portfolio.groups) || portfolio.groups.length < 1 || portfolio.groups.length > 6) return false;
  const registered = new Set();
  return portfolio.groups.every(group => textField(group?.title, 80)
    && Array.isArray(group.items) && group.items.length >= 1 && group.items.length <= 8
    && group.items.every(item => {
      if (typeof item?.mark !== 'string' || !Object.hasOwn(marks, item.mark)
          || registered.has(item.mark) || !Object.hasOwn(allowedOrigins, item.mark)
          || item.publicOrigin !== allowedOrigins[item.mark] || !isPublicOrigin(item.publicOrigin)
          || !textField(item.name, 40) || !textField(item.description, 180)) return false;
      registered.add(item.mark);
      return true;
    }));
}
export function portfolioGrid(portfolio, allowedOrigins) {
  if (!validPortfolio(portfolio, allowedOrigins)) return '';
  return bnSection({ variant: 'wrap', content: html`<section id="portfolio" data-bn="portfolio" aria-labelledby="portfolio-heading">
    ${kicker('Explore the portfolio')}<h2 id="portfolio-heading">${portfolio.heading}</h2>
    <p class="lede">${portfolio.intro}</p>
    ${portfolio.groups.map(group => html`<div data-bn="portfolio-group"><h3>${group.title}</h3><ul data-bn="portfolio-grid">
      ${group.items.map(item => html`<li><a href="${item.publicOrigin}">
        <span data-bn="portfolio-illustration">${bnIdentityIllustration(item.mark) ?? ''}</span>
        <span data-bn="portfolio-mark">${raw(inlineMark({brand:{mark:item.mark}}))}</span>
        <h4>${item.name}</h4><p>${item.description}</p>
        <span data-bn="portfolio-link">Visit public site ${symbol('arrow')}</span>
      </a></li>`)}
    </ul></div>`)}
  </section>` });
}

export const PORTFOLIO_CSS = IDENTITY_CSS + `
[data-bn="portfolio-art"]{display:grid;place-items:center;min-inline-size:0}
[data-bn="portfolio-art"] .identity-illustration{inline-size:min(100%,26rem)}
[data-bn="portfolio"]{margin-block:var(--spacing-6);scroll-margin-top:6rem}
[data-bn="portfolio"] h2{font:400 clamp(2rem,3.2vw,3rem)/1.12 var(--glass-display);letter-spacing:-.04em}
[data-bn="portfolio"] h3{font:600 1.25rem/1.3 var(--glass-sans);margin-block:var(--spacing-6) var(--spacing-3)}
[data-bn="portfolio-grid"]{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:var(--spacing-3);padding:0;list-style:none}
[data-bn="portfolio-grid"]>li{min-inline-size:0;display:grid}
[data-bn="portfolio-grid"] a{display:flex;flex-direction:column;align-items:flex-start;gap:var(--spacing-3);padding:var(--spacing-5);border:1px solid var(--glass-rim);border-radius:var(--radius-lg,1rem);background:var(--glass-grid);color:var(--glass-ink);text-decoration:none;overflow-wrap:anywhere}
[data-bn="portfolio-grid"] a:hover{border-color:var(--glass-primary)}
[data-bn="portfolio-grid"] a:focus-visible{outline:2px solid var(--color-tint-strong,var(--color-tint));outline-offset:3px}
[data-bn="portfolio-grid"] h4{font:650 1.125rem/1.3 var(--glass-sans);margin:0;color:var(--glass-primary)}
[data-bn="portfolio-grid"] p{margin:0;line-height:1.5;color:var(--glass-muted)}
[data-bn="portfolio-illustration"]{display:grid;place-items:center;inline-size:100%;block-size:8rem;overflow:hidden;border-radius:var(--radius-lg,1rem);background:var(--glass-surface)}
[data-bn="portfolio-illustration"] .identity-illustration{inline-size:min(100%,10rem);max-block-size:8rem;order:0}
[data-bn="portfolio-mark"]{inline-size:3rem;block-size:3rem;display:grid;place-items:center;background:var(--glass-surface);border:1px solid var(--glass-rim);border-radius:var(--radius-lg,1rem);color:var(--color-tint-strong,var(--color-tint))}
[data-bn="portfolio-mark"] .mk{inline-size:2rem;block-size:2rem}
[data-bn="portfolio-mark"] .mk-t{fill:none}
[data-bn="portfolio-mark"] .mk-g{color:inherit}
[data-bn="portfolio-link"]{display:flex;gap:var(--spacing-2);align-items:center;margin-block-start:auto;color:var(--glass-primary);font-weight:600}
[data-bn="portfolio-link"] svg{inline-size:1rem;block-size:1rem;flex:none}
`;

// Render the example and its code from the same values. Without :has(), the
// controls stay hidden and each sample remains usable, including without JS.
const finishes = ['primary', 'ghost', 'glass'];
export function buttonPreview(source) {
  const label = 'Get updates';
  const href = '#lead';
  return bnSection({
    variant: 'wrap',
    content: html`<div id="preview" data-bn="feature-row">
      <div>${kicker('Component preview')}
        <h2>One button, three finishes.</h2>
        <p class="lede">Choose a finish to change the live button and its code. Use the footer to try each style in light or dark mode.</p>
        ${bnButton({ label: 'View button source', href: source, iconEnd: symbol('arrow'), variant: 'ghost' })}
      </div>
      <div data-bn="samples">
        <fieldset><legend class="sr-only">Button style</legend><div data-glass-lens data-bn="segmented">
          ${finishes.map((variant, index) => html`<label><input type="radio" name="finish" value="${variant}"${index === 0 ? raw(' checked') : ''}><span>${variant[0].toUpperCase() + variant.slice(1)}</span></label>`)}
        </div></fieldset>
        ${finishes.map(variant => html`<div data-sample="${variant}">
          <div>${bnButton({ variant, label, href })}</div>
          <pre><code>bnButton({
  variant: <strong>'${variant}'</strong>,
  label: '${label}',
  href: '${href}'
})</code></pre></div>`)}
      </div>
    </div>`,
  });
}

export const PREVIEW_CSS = `
.hero [data-bn="photo"][width="1200"]{aspect-ratio:1}
@media(max-width:30rem){
  .hero-ctas .btn{padding-inline:.95rem;font-size:.9375rem}
}
@media(max-width:22rem){.hero-ctas .btn{width:100%}}
#preview{scroll-margin-top:7.5rem}
[data-bn="samples"]{border:1px solid var(--glass-rim);border-radius:1.5rem;background:var(--glass-grid);box-shadow:var(--glass-shadow)}
[data-bn="samples"] fieldset{display:none;min-inline-size:0;border:0;margin:1.35rem auto 0;padding-inline:.75rem;max-width:22rem}
[data-bn="samples"] [data-glass-lens] label{min-width:0;padding:0;cursor:pointer}
[data-bn="samples"] [data-glass-lens]::before{box-shadow:inset 0 0 0 1px var(--glass-outline)}
[data-sample]>div{display:grid;place-items:center;min-height:9rem}
[data-bn="feature-row"] [data-sample] .btn{margin:0}
[data-sample] pre{padding:1.2rem 1.65rem;border-block-start:1px solid var(--glass-rim);background:var(--glass-surface);color:var(--glass-muted);margin:0;border-radius:0 0 1.5rem 1.5rem;white-space:pre-wrap;overflow-wrap:anywhere}
[data-sample] code{font:450 .9rem/1.6 var(--glass-mono)}
[data-sample] strong{color:var(--glass-primary)}
@supports selector(:has(input:checked)){
  [data-bn="samples"] fieldset{display:block}
  [data-bn="samples"]:has(input:checked) [data-sample]{display:none}
  ${finishes.map(v => `[data-bn="samples"]:has(input[value="${v}"]:checked) [data-sample="${v}"]{display:block}`).join('\n')}
}
`;

export const SHOWCASE_CSS = `
.wrap{max-width:80rem}
.nav{min-height:76px}
.nav .brand{font-size:1.35rem;letter-spacing:-.04em}
.nav-links .navlink{background:transparent;color:var(--glass-ink);font-weight:600}
.nav-links .navlink:hover{text-decoration:underline;text-underline-offset:4px}
.nav-links .navlink:last-child{background:var(--glass-ink);color:var(--glass-surface);padding-inline:1.25rem}
[data-bn="kicker"]{display:flex;align-items:center;gap:.65rem;font:500 .78rem/1.4 var(--glass-mono);text-transform:uppercase;letter-spacing:.09em;color:var(--glass-muted);margin-bottom:1.35rem}
[data-bn="kicker"]::before{content:"";width:1.8rem;height:2px;background:var(--color-tint-strong,var(--color-tint))}
.hero,[data-bn="feature-row"]{display:grid;align-items:center;gap:clamp(1.75rem,4.5vw,4.75rem);padding-block:clamp(2rem,5vw,5rem)}
.hero h1{font-size:clamp(2.6rem,5.1vw,4.5rem);line-height:1.04;letter-spacing:-.047em;color:var(--glass-primary)}
.lede{line-height:1.55;max-width:44ch;margin-top:1.35rem}
.hero-ctas{margin:1.8rem 0 0}
main .btn{min-height:50px;border-radius:999px;padding-inline:1.55rem;font:650 1rem/1.2 var(--glass-sans)}
main .btn[data-variant="primary"]{color:var(--glass-surface);background:var(--glass-primary);box-shadow:var(--glass-shadow)}
main .btn[data-variant="ghost"]{color:var(--glass-ink);border:1px solid var(--glass-outline);background:var(--glass-pane)}
[data-bn="photo"]{width:100%;height:auto;display:block;aspect-ratio:3/2;object-fit:cover;border-radius:clamp(1.25rem,2.3vw,2rem)}
.points{gap:clamp(1.75rem,5vw,5rem);border-block:1px solid var(--glass-rim);padding-block:clamp(2rem,3.5vw,3.5rem)}
.points .point{padding:0;border:0;border-radius:0;background:transparent;box-shadow:none}
.point svg{color:var(--color-tint-strong,var(--color-tint));margin-bottom:1rem}
.point h2{font:400 1.4rem/1.2 var(--glass-display);letter-spacing:-.025em}
.point p{font:400 1.025rem/1.55 var(--glass-sans);text-wrap:pretty}
[data-bn="feature-row"] h2,.wrap>.signup h2{font:400 clamp(2rem,3.2vw,3rem)/1.12 var(--glass-display);letter-spacing:-.04em;text-wrap:balance}
[data-bn="feature-row"]>*{min-inline-size:0}
[data-bn="feature-row"] .btn{margin-top:1.5rem;white-space:normal;max-inline-size:100%;text-align:center}
.wrap>.signup{max-width:none;margin:0 auto 3rem;padding:clamp(1.25rem,4.5vw,4rem);background:var(--glass-grid);border-radius:1.75rem;border:1px solid var(--glass-rim);text-align:center}
.wrap>.signup .lede{margin:1rem auto 1.75rem}
.wrap:has(>.points)+.wrap>.signup{margin-block-start:clamp(2rem,5vw,4rem)}
/* Signup replaces the form with a status alert and a confirmation form. */
.wrap>.signup>:is(form,[data-bn="alert"]){max-inline-size:34rem;margin-inline:auto;text-align:start}
.wrap>.signup>form{scroll-margin-top:8rem}
.wrap>.signup>form>.status{margin-inline:0}
.wrap>.signup .consent{align-items:start;padding-inline:.5rem;color:var(--glass-muted);font:400 .9375rem/1.45 var(--glass-sans)}
.wrap>.signup .field input::placeholder{color:var(--glass-muted);opacity:1}
.wrap>.signup .consent-text a{color:inherit}
.hero-ctas svg{width:1.2rem;height:1.2rem}
@media(min-width:56rem){
  .hero{grid-template-columns:minmax(0,1fr) minmax(0,1.05fr)}
  [data-bn="feature-row"]{grid-template-columns:minmax(0,1.05fr) minmax(0,1fr)}
  .points{grid-template-columns:repeat(3,minmax(0,1fr))}
  @supports(grid-template-rows:subgrid){
    .points:has(>.point:nth-child(3):last-child){row-gap:0}
    .points>.point:has(>svg+h2+p){display:grid;grid-row:span 3;grid-template-rows:subgrid}
  }
}
@media(max-width:55.99rem){
  .points{grid-template-columns:1fr}
  .point{display:grid;grid-template-columns:2rem minmax(0,1fr);column-gap:.75rem}
  .point svg{grid-row:span 2;margin:0}
  .point p{grid-column:2}
  .wrap{max-width:44rem}
}
@media(max-width:34rem){
  .nav{gap:.375rem}
  .nav .brand{font-size:1.1rem;gap:.375rem}
  .nav-links{gap:.25rem}
  .nav-links .navlink,.nav-links .navlink:last-child{font-size:.8125rem;padding-inline:.5rem}
  .hero h1{font-size:clamp(2.3rem,10vw,3rem)}
  .hero-ctas{margin-top:1.25rem}
  .wrap>.signup{padding-inline:.85rem}
}
@media(max-width:22rem){
  .nav{justify-content:center}
  .nav-links{justify-content:center;width:100%}
  .point{display:block}
  .point svg{margin-block-end:.5rem}
  .wrap>.signup{padding-inline:min(.85rem,3vw)}
  .wrap>.signup .consent{padding-inline:0}
  .wrap>.signup .field .btn{padding-inline:min(.75rem,3vw)}
}
`;
