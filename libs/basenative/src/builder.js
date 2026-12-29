// BaseNative declarative site and page builder (ADR 0008, ADR 0011, ADR 0012).
// Pure schema-driven composition over Tier-3 Composites and Tier-4 Page Templates
// using canonical unprefixed BaseNative CSS custom properties (--color-*, --spacing-*, --size-*).
// Zero GreenPut imports, zero Node-only builtins (runs identically in Node and Workers).
import { html, raw, esc } from './escape.js';
import { bnDocumentFigure, DOCUMENT_FIGURE_CSS } from './document-figure.js';
import { validateBrand, emitBrandCss } from './brand.js';
import { signupEnhancement, iconLinksFor, operatorByline, orgJsonLd } from './render.js';
import { CSS, PAGE_CSS } from './styles.js';
import { GLASS_FONTS, GLASS_CSS } from './liquid-glass.js';
import { APPEARANCE_CSS, PAGE_APPEARANCE_CSS, bnAppearance } from './appearance.js';
import { withIconSprite } from './document-icons.js';
import { bnAccordion } from './accordion.js';
import { bnFilterableList, LIST_FILTER_CSS, listFilterCategories } from './list-filter.js';
import { bnPickerSource, PICKER_CSS } from './picker.js';
import { iconSprite, pickerIcons } from './icons.js';
import { photo, kicker, symbol, featureRow, buttonPreview, showcaseArt, portfolioGrid, SHOWCASE_CSS, PREVIEW_CSS, PORTFOLIO_CSS } from './showcase.js';
import { marks } from './marks/index.js';
import { glyphSvg } from './logo.js';
import { bnIdentityIllustration, IDENTITY_CSS } from './identity-art.js';
import {
  bnNavbar,
  bnHero,
  bnCard,
  bnGroupedList,
  bnButton,
  bnBadge,
  bnField,
  bnAlert,
  bnFooter,
  bnSection,
} from './components.js';

export const PAGE_TEMPLATES = Object.freeze([
  'LandingPage',
  'LegalProsePage',
  'PasskeyAuthPage',
  'AdminConsolePage',
  'InteractiveAppPage',
]);

const SITE_ID_RE = /^[a-z0-9][a-z0-9-]{1,62}$/;
const SAFE_HREF_RE = /^(?:\/(?!\/)|#|https:\/\/|http:\/\/|mailto:|tel:)/i;

const FORBIDDEN_KEYS = new Set([
  'style',
  'css',
  'className',
  'rawHtml',
  'innerHTML',
  'script',
  'color',
  'background',
  'backgroundColor',
  'borderColor',
  'fontFamily',
  'fontSize',
]);

const FORBIDDEN_STRING_RULES = [
  { re: /<\s*script\b/i, reason: 'forbidden <script> payload' },
  { re: /<\s*style\b/i, reason: 'forbidden <style> payload' },
  { re: /javascript\s*:/i, reason: 'forbidden javascript: URI' },
  { re: /#[0-9a-fA-F]{3,8}\b/, reason: 'forbidden raw hex colour' },
  { re: /\b(?:rgba?|hsla?|oklch)\s*\(/i, reason: 'forbidden raw colour function' },
  { re: /\bstyle\s*=/i, reason: 'forbidden inline style= attribute' },
];

const isPlainObject = (v) => {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

const resolveBrandMarkHtml = (ctx, props) => {
  const siteName = props.siteName ?? ctx.siteName ?? ctx.siteId ?? 'Site';
  const markKey = props.mark ?? ctx.brand?.mark ?? ctx.siteId;
  if (typeof markKey === 'string' && Object.prototype.hasOwnProperty.call(marks, markKey)) {
    const safeName = esc(String(siteName));
    return html`<span class="mark" aria-hidden="true">${raw(glyphSvg({ name: safeName, brand: { mark: markKey } }, { color: 'currentColor', size: 18 }))}</span>`;
  }
  const markLabel = String(props.markLabel ?? siteName.slice(0, 1).toUpperCase()).slice(0, 2);
  return html`<span class="mark" aria-hidden="true">${markLabel}</span>`;
};

const safeHref = (href, fallback = '#') => {
  if (typeof href !== 'string') return fallback;
  const trimmed = href.trim();
  return SAFE_HREF_RE.test(trimmed) ? trimmed : fallback;
};

const asArray = (v) => (Array.isArray(v) ? v : []);

// Pure-JS FIPS 180-4 SHA-256 (sync, deterministic, zero Node deps).
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const rotr = (n, x) => (x >>> n) | (x << (32 - n));

function sha256Hex(str) {
  const bytes = new TextEncoder().encode(str);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  view.setUint32(paddedLen - 8, hi, false);
  view.setUint32(paddedLen - 4, lo, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t++) w[t] = view.getUint32(i + t * 4, false);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(7, w[t - 15]) ^ rotr(18, w[t - 15]) ^ (w[t - 15] >>> 3);
      const s1 = rotr(17, w[t - 2]) ^ rotr(19, w[t - 2]) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let a = h0; let b = h1; let c = h2; let d = h3;
    let e = h4; let f = h5; let g = h6; let h = h7;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(6, e) ^ rotr(11, e) ^ rotr(25, e);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[t] + w[t]) >>> 0;
      const S0 = rotr(2, a) ^ rotr(13, a) ^ rotr(22, a);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

const makeEtag = (payload) => `"${sha256Hex(payload).slice(0, 16)}"`;

const composite = (id, description, render) => Object.freeze({ id, description, render });

// Display source-local date and clock text without inventing an offset,
// duration or time. These are semantic, BaseNative grouped-list details.
// Source precision is the literal YYYY[-MM[-DD]], never a timezone-converted
// browser date. Only the historical timeline uses a more readable caption.
function sourceDateLabel(value) {
  const match=/^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value);
  const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
  if(!match || !match[2] || !months[Number(match[2])-1])return value;
  return months[Number(match[2])-1] + (match[3] ? ' '+Number(match[3])+', ' : ' ') + match[1];
}
function eventWhen(item, historical = false) {
  const date = html`<time datetime="${item.subjectDate}">${historical ? sourceDateLabel(item.subjectDate) : item.subjectDate}</time>`;
  const range = item.endDate && item.endDate !== item.subjectDate
    ? html` through <time datetime="${item.endDate}">${item.endDate}</time>` : '';
  const time = item.startTime ? html` · ${item.startTime}${item.endTime ? '–' + item.endTime : ''} (${item.timeZone})` : '';
  return html`${date}${range}${time}${item.place ? ' · ' + item.place : ''}`;
}

// Preserve published date, time, venue and summary in the accessible link.
// If every visible field is identical, expose the public path for just the
// tied destinations (never an author-supplied private or external link).
function articleListRows(items, historical = false) {
  const normalize=value=>String(value??'').normalize().trim().replace(/\s+/g,' ').toLowerCase();
  const key=item=>JSON.stringify([item.title,item.subjectDate,item.endDate,item.startTime,item.endTime,item.timeZone,
    item.place,item.category,item.detail,item.summary].map(normalize));
  const counts=new Map();
  for(const item of items) counts.set(key(item),(counts.get(key(item))??0)+1);
  return items.map(item=>({title:item.title,href:item.href,detail:html`
    ${item.subjectDate?html`${eventWhen(item,historical)} · `:item.place||item.detail?html`${item.category??''} · ${item.detail??item.place} · `:''}${item.summary}
    ${counts.get(key(item))>1 && /^\/articles\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.href)?html` · ${item.href}`:''}` }));
}

// This index consumes the existing released, source-checked timeline items.
// Only the trusted public/preview projection enables it; no stored manifest
// fields create anchors, groups, extra routes or discovery scope.
const TIMELINE_INDEX_CSS = `@layer components {
  .timeline-index :is(h2,a){scroll-margin-block-start:calc(var(--spacing-safe-top) + var(--spacing-20))}
  .timeline-index h2{margin-block:var(--spacing-6) var(--spacing-3)}
  .timeline-index h2:focus{outline:2px solid var(--color-focus-ring);outline-offset:4px}
  .timeline-index .grouped-link{color:var(--color-text-label)}
  .timeline-index>.quiet{display:flex;width:fit-content;margin-inline-start:auto;min-block-size:var(--size-target-min)}
  @media(max-width:48rem){.timeline-index :is(h2,a){scroll-margin-block-start:calc(var(--spacing-safe-top) + 2 * var(--spacing-20) + var(--spacing-7))}}
}`;
function timelineIndex(props) {
  const items=Array.isArray(props.items)?props.items:[];
  const groups=new Map();
  for(const item of items) {
    if(!/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(item.subjectDate))return bnGroupedList({heading:props.heading,ariaLabel:props.heading,items:articleListRows(items)});
    const decade=item.subjectDate.slice(0,3)+'0';
    if(!groups.has(decade))groups.set(decade,[]);
    groups.get(decade).push(item);
  }
  if(groups.size<=1)return bnGroupedList({heading:props.heading,ariaLabel:props.heading,items:articleListRows(items,true)});
  const keys=[...groups.keys()].sort();
  const heading=(id,label)=>html`<h2 id="${id}" tabindex="-1">${label}</h2>`;
  return html`<div class="timeline-index">${heading('decades','Browse by decade')}
    <nav class="nav-links" aria-labelledby="decades">${keys.map(key=>bnButton({href:'#decade-'+key,label:key+'s',variant:'ghost'}))}</nav>
    ${keys.map(key=>html`${heading('decade-'+key,key+'s')}${bnGroupedList({ariaLabel:key+'s',items:articleListRows(groups.get(key),true)})}${bnButton({href:'#decades',label:'Back to decades',variant:'quiet'})}`)}
  </div>`;
}

export const COMPOSITE_REGISTRY = Object.freeze({
  'article-list': composite('article-list', 'Linked editorial summaries in reading order', (props = {}, ctx = {}) => html`
    ${props.pageTitle ? bnSection({ heading: props.pageTitle, headingLevel: 1, content: html`<p>${props.description}</p>` }) : ''}
    ${props.authorBio ? bnSection({heading:'Biography',content:html`${props.authorBio.paragraphs.map(text=>html`<p>${text}</p>`)}<p>${props.authorBio.sourcePreview ? props.authorBio.source : html`<a href="${safeHref(props.authorBio.source)}" rel="noreferrer noopener">${props.authorBio.citation||'View source'}</a>`}${props.authorBio.sourcePreview&&props.authorBio.citation?html` - ${props.authorBio.citation}`:''}</p>`}) : ''}
    ${ctx.runtimeHooks?.directoryFilter && ((ctx.pagePath === '/directory' && ctx.siteId === 'visitnorthwood') || (ctx.pagePath==='/articles' && ctx.siteId==='boxsized'))
      ? bnFilterableList(props, {
        section: ctx.pagePath==='/articles'?'articles':'listings', label: ctx.pagePath==='/articles'?'Find an article':'Find a business', placeholder: ctx.pagePath==='/articles'?'Title, summary or credit':'Name, service or area',
        nonce: 'BN_DIRECTORY_NONCE', introduction: false,
        empty: 'Try a different name or area, or clear the filters to see all listings.',
      })
      : ctx.runtimeHooks?.timelineIndex && ctx.siteId==='warrenmd' && ctx.pagePath==='/timeline' ? timelineIndex(props)
      : bnGroupedList({ heading: props.heading, ariaLabel: props.heading, items: articleListRows(props.items ?? []) })}`),
  article: composite('article', 'Article with byline, category, summary and plain-text body', (props = {}, ctx = {}) =>
    bnSection({ variant: 'prose', heading: props.title || 'Article', headingLevel: 1,
      content: html`<p>${props.categoryHref?html`<a href="${safeHref(props.categoryHref)}">${props.category}</a>`:props.category} · By ${props.authorHref?html`<a href="${safeHref(props.authorHref)}">${props.author}</a>`:props.author}</p>
        <p class="lede">${props.summary}</p>${bnDocumentFigure(ctx.runtimeHooks?.documentFigure)}
        ${props.subjectDate || props.place ? html`<p>${props.subjectDate ? eventWhen(props,ctx.siteId==='warrenmd'&&props.collection==='timeline') : props.place}</p>` : ''}
        ${(props.paragraphs ?? []).map(text => html`<p>${text}</p>`)}
        ${props.source && props.citation ? html`<p><cite>${props.citation}</cite></p>` : ''}
        ${props.source ? props.previewSource
          ? html`<p>${props.collection === 'event' ? 'Organizer source' : 'Source preview'}: ${props.source}</p>`
          : html`<p><a href="${safeHref(props.source)}" rel="noreferrer noopener">View source</a></p>` : ''}`,
    })),
  hero: composite('hero', 'Primary page hero with optional eyebrow, CTAs, and feature panel', (props = {}, ctx = {}) => {
    const showcase = ctx.runtimeHooks?.showcase;
    const picture = photo(showcase?.hero, true) || showcaseArt(showcase?.identityMark, ctx.siteId);
    if (picture) {
      props = {
        ...props,
        primaryCta: props.primaryCta ?? showcase.action ?? (ctx.signupLabel && { href: '#lead', label: ctx.signupLabel }),
        secondaryCta: props.secondaryCta ?? showcase.secondary,
      };
    }
    const heading = props.headline ?? props.heading ?? ctx.siteName ?? '';
    const lede = props.subheadline ?? props.description ?? '';
    const primaryCta = props.primaryCta && typeof props.primaryCta === 'object'
      ? bnButton({ href: safeHref(props.primaryCta.href), label: props.primaryCta.label ?? 'Get started', variant: 'primary',
          ...(picture ? { iconEnd: symbol('arrow'), attrs: { 'data-glass-action': 'true' } } : {}) })
      : '';
    const secondaryCta = props.secondaryCta && typeof props.secondaryCta === 'object'
      ? bnButton({ href: safeHref(props.secondaryCta.href), label: props.secondaryCta.label ?? 'Learn more', variant: 'ghost' })
      : '';
    const ctas = (primaryCta || secondaryCta) ? html`<div class="signup hero-ctas">${primaryCta}${secondaryCta ? html` ${secondaryCta}` : ''}</div>` : '';
    const visualItems = asArray(props.visualItems);
    const visual = visualItems.length > 0
      ? bnSection({
          variant: 'visual',
          as: 'aside',
          ariaLabel: props.visualLabel ?? 'Highlights',
          content: bnCard({
            variant: 'panel',
            content: html`<div class="panel-head"><i aria-hidden="true"></i><i aria-hidden="true"></i><i aria-hidden="true"></i><small>${props.visualTitle ?? ctx.siteName ?? 'Overview'}</small></div>${bnGroupedList({
              inset: false,
              items: visualItems.map((item) => ({
                icon: item.badge,
                title: item.title ?? '',
                subtitle: item.subtitle ?? '',
              })),
            })}`,
          }),
        })
      : '';
    return bnSection({
      variant: 'wrap',
      content: bnHero({
        eyebrow: props.eyebrow ?? (picture ? kicker(showcase.category) : undefined),
        title: heading,
        subtitle: lede,
        content: ctas,
        visual: picture || visual || undefined,
        solo: !picture && (props.solo || visualItems.length === 0),
      }),
    });
  }),

  'lead-capture-form': composite('lead-capture-form', 'Lead capture form with optional fields, consent checkbox, and Turnstile mount', (props = {}, ctx = {}) => {
    const hooks = ctx.runtimeHooks ?? {};
    const action = safeHref(hooks.leadFormAction ?? props.action ?? '/api/lead', '/api/lead');
    const heading = props.heading ?? hooks.showcase?.signup?.title ?? '';
    const description = props.description ?? hooks.showcase?.signup?.text ?? '';
    const submitLabel = props.submitLabel ?? 'Request info';
    const emailPlaceholder = props.emailPlaceholder ?? 'you@example.com';
    const fields = asArray(props.fields);
    const consentText = props.consentText ?? 'I agree to receive follow-up messages about this request.';
    const privacyHref = safeHref(hooks.privacyHref ?? props.privacyHref ?? '/privacy', '/privacy');
    const tsKey = typeof hooks.turnstileSiteKey === 'string' && hooks.turnstileSiteKey.trim()
      ? hooks.turnstileSiteKey.trim()
      : '';
    const statusId = hooks.joinedNote ? 'status' : undefined;
    const fieldId = `lead-${String(props.formId ?? 'default').replace(/[^a-z0-9_-]/gi, '')}`;
    const extraFields = fields.map((f, idx) => {
      const fid = `${fieldId}-f${idx}`;
      const name = String(f.name ?? `field_${idx}`);
      const type = ['text', 'email', 'tel', 'url'].includes(f.type) ? f.type : 'text';
      return bnField({
        id: fid,
        name,
        label: f.label ?? name,
        type,
        required: Boolean(f.required),
        placeholder: f.placeholder ?? '',
      });
    });
    const emailField = bnField({
      id: `${fieldId}-email`,
      name: 'email',
      type: 'email',
      label: 'Email address',
      srOnlyLabel: true,
      autocomplete: 'email',
      placeholder: emailPlaceholder,
      ariaDescribedBy: statusId,
      required: true,
      actionButton: bnButton({ type: 'submit', label: submitLabel, variant: 'primary' }),
    });
    const consentField = bnField({
      id: `${fieldId}-consent`,
      name: 'consent',
      type: 'checkbox',
      value: '1',
      required: true,
      ariaDescribedBy: statusId,
      labelContent: html`<label for="${fieldId}-consent">${consentText}</label> ${hooks.privacyLinkPrefix ?? ''}<a href="${privacyHref}">Privacy policy</a>.`,
    });
    const consentVersion = String(hooks.consentVersion ?? 'v2');
    const tsMount = tsKey ? html`<div id="ts" class="cf-turnstile" data-sitekey="${tsKey}" data-turnstile-sitekey="${tsKey}"></div>` : '';
    const signinLink = props.signin?.label && props.signin?.href
      ? html`<p class="signin"><a href="${safeHref(props.signin.href)}">${props.signin.label}</a></p>`
      : '';
    return bnSection({
      variant: 'wrap',
      content: html`<div class="signup">${heading ? html`<h2>${heading}</h2>` : ''}${description ? html`<p class="lede">${description}</p>` : ''}<form id="lead" class="lf" method="post" action="${action}"${tsKey ? html` data-sitekey="${tsKey}"` : ''}>${extraFields}${emailField}${consentField}<input type="hidden" name="consent_version" value="${consentVersion}">${tsMount}<p${statusId ? raw(' id="status"') : ''} class="${hooks.leadError ? 'status err' : 'status'}" role="status" aria-live="polite">${hooks.leadError ?? ''}</p></form>${signinLink}</div>`,
    });
  }),

  'legal-document': composite('legal-document', 'Structured legal document with dated header and prose sections', (props = {}, ctx = {}) => {
    const title = props.title ?? 'Legal Notice';
    const updated = props.updatedDate ?? '';
    const intro = props.intro ?? '';
    let sections = asArray(props.sections);
    const resolved = !intro && !sections.length && ctx.template === 'LegalProsePage'
      && ctx.pagePath === '/' + props.docKey && ['privacy', 'terms'].includes(props.docKey)
      ? ctx.runtimeHooks?.legalBody?.(props.docKey) : '';
    if (resolved) sections = asArray(ctx.runtimeHooks?.legalSections?.(props.docKey));
    return bnSection({
      variant: 'prose',
      heading: title,
      headingLevel: 1,
      content: html`${updated ? html`<p class="nil">Last updated: ${updated}</p>` : ''}${intro ? html`<p class="lede">${intro}</p>` : ''}${resolved}${sections.map((sec) => bnSection({
        heading: sec.heading || undefined,
        headingLevel: 2,
        content: html`${asArray(sec.paragraphs).map((p) => html`<p>${p}</p>`)}${asArray(sec.items).length > 0 ? html`<ul>${asArray(sec.items).map((li) => html`<li>${li}</li>`)}</ul>` : ''}`,
      }))}`,
    });
  }),

  'site-header': composite('site-header', 'Top navigation bar with brand mark and links', (props = {}, ctx = {}) => {
    const hooks = ctx.runtimeHooks ?? {};
    const siteName = props.siteName ?? ctx.siteName ?? ctx.siteId ?? 'Site';
    const homeHref = safeHref(props.homeHref ?? '/', '/');
    const markLabel = String(props.markLabel ?? siteName.slice(0, 1).toUpperCase()).slice(0, 2);
    const links = asArray(props.links ?? hooks.headerLinks ?? ctx.navigation?.header).map((l) => ({
      href: safeHref(l.href),
      label: l.label ?? l.href ?? '',
      variant: 'navlink',
    }));
    const ownerHref = hooks.ownerLoginHref ?? props.ownerLoginHref;
    if (ownerHref) links.push({ href: safeHref(ownerHref), label: 'Owner sign in', variant: 'navlink' });
    return bnNavbar({
      brandHref: homeHref,
      brandMark: resolveBrandMarkHtml(ctx, props),
      brandName: siteName,
      links,
      variant: 'glass',
      ariaLabel: 'Primary',
    });
  }),

  'site-footer': composite('site-footer', 'Site footer with copyright, legal links, and privacy settings link', (props = {}, ctx = {}) => {
    const hooks = ctx.runtimeHooks ?? {};
    const siteName = props.siteName ?? ctx.siteName ?? ctx.siteId ?? 'Site';
    const byline = hooks.operator ? operatorByline(hooks.operator) : '';
    const copyright = byline ? `© ${siteName}. ${byline}.` : props.copyright ?? `© ${siteName}`;
    const legalDocs = asArray(hooks.legalDocs ?? props.links ?? ctx.navigation?.footer).map((l) => ({
      href: safeHref(l.href),
      label: l.label ?? l.href ?? '',
    }));
    const privacySettingsHref = hooks.onPrivacySettingsHref ?? props.privacySettingsHref;
    if (privacySettingsHref) legalDocs.push({ href: safeHref(privacySettingsHref), label: 'Privacy settings' });
    const ownerFooterHref = hooks.ownerFooterHref ?? props.ownerFooterHref;
    if (ownerFooterHref) {
      legalDocs.push({ href: safeHref(ownerFooterHref), label: props.ownerFooterLabel ?? 'Owner sign in' });
    }
    const attribution = props.attributionText ? bnBadge({ text: props.attributionText, variant: 'attrib' }) : '';
    if (hooks.pageAppearance === true) {
      const links = legalDocs.map(({ href, label }) => html`<a href="${safeHref(href)}">${label}</a>`);
      const nav = links.length ? html`<nav aria-label="Footer">${links}</nav>` : '';
      return bnFooter({ content: html`<span>${copyright}${attribution}</span>${bnAppearance(true)}${nav}` });
    }
    return bnFooter({ copyright, links: legalDocs, attribution, ariaLabel: 'Footer' });
  }),

  'consent-banner': composite('consent-banner', 'Accessible privacy consent banner with accept/decline/manage actions', (props = {}, ctx = {}) => {
    const hooks = ctx.runtimeHooks ?? {};
    const title = props.title ?? 'Privacy choices';
    const description = props.description ?? 'We use essential cookies to keep this site working.';
    const acceptLabel = props.acceptLabel ?? 'Accept';
    const declineLabel = props.declineLabel ?? 'Decline';
    const settingsHref = safeHref(hooks.onPrivacySettingsHref ?? props.settingsHref ?? '/privacy', '/privacy');
    const manageLabel = props.manageLabel ?? 'Manage settings';
    return bnSection({
      variant: 'wrap',
      as: 'aside',
      ariaLabel: title,
      className: 'consent-banner',
      content: bnCard({
        variant: 'panel',
        title,
        titleLevel: 2,
        body: description,
        content: html`<div class="signup">${bnButton({ label: acceptLabel, variant: 'primary', attrs: { 'data-consent': 'accept' } })} ${bnButton({ label: declineLabel, variant: 'ghost', attrs: { 'data-consent': 'decline' } })} ${bnButton({ href: settingsHref, label: manageLabel, variant: 'navlink' })}</div>`,
      }),
    });
  }),

  'passkey-auth-card': composite('passkey-auth-card', 'Centered passkey authentication card', (props = {}, ctx = {}) => {
    const title = props.title ?? 'Owner sign in';
    const description = props.description ?? 'Use your passkey to continue.';
    const buttonLabel = props.buttonLabel ?? 'Sign in with passkey';
    const markLabel = String(props.markLabel ?? (ctx.siteName ?? 'S').slice(0, 1).toUpperCase()).slice(0, 2);
    const metaText = props.metaText ?? 'Protected with WebAuthn passkeys';
    const backLabel = props.backLabel ?? 'Back to site';
    const backHref = safeHref(props.backHref ?? '/', '/');
    const actionHref = props.actionHref ? safeHref(props.actionHref) : null;
    return bnSection({
      variant: 'center',
      content: bnCard({
        variant: 'auth',
        mark: resolveBrandMarkHtml(ctx, props),
        title,
        titleLevel: 1,
        subtitle: description,
        content: actionHref
          ? bnButton({ href: actionHref, label: buttonLabel, variant: 'primary' })
          : bnButton({ label: buttonLabel, variant: 'primary', attrs: { 'data-passkey-action': 'signin' } }),
        meta: metaText,
        back: bnButton({ href: backHref, label: backLabel, variant: 'back' }),
      }),
    });
  }),

  'admin-table-toolbar': composite('admin-table-toolbar', 'Admin console toolbar and data table shell', (props = {}) => {
    const title = props.title ?? 'Records';
    const countLabel = props.countLabel ?? '';
    const badge = props.badge ? bnBadge({ label: props.badge, variant: 'tint' }) : '';
    const actionLabel = props.actionLabel ?? '';
    const actionHref = props.actionHref ? safeHref(props.actionHref) : null;
    const columns = asArray(props.columns);
    const rows = asArray(props.rows);
    const toolbar = html`<div class="bar-inline"><div><h2>${title}</h2>${countLabel ? html`<span class="nil">${countLabel}</span>` : ''} ${badge}</div>${actionLabel && actionHref ? bnButton({ href: actionHref, label: actionLabel, variant: 'primary' }) : ''}</div>`;
    const table = columns.length > 0
      ? bnCard({
          variant: 'panel',
          content: html`<div class="scroll"><table class="table"><thead><tr>${columns.map((col) => html`<th scope="col">${col}</th>`)}</tr></thead><tbody>${rows.map((row) => html`<tr>${asArray(row).map((cell) => html`<td>${cell}</td>`)}</tr>`)}</tbody></table></div>`,
        })
      : '';
    return bnSection({ variant: 'wrap', content: html`${toolbar}${table}` });
  }),

  'game-board-shell': composite('game-board-shell', 'Interactive app/game board shell with status and controls', (props = {}) => {
    const title = props.title ?? 'Interactive Board';
    const subtitle = props.subtitle ?? '';
    const statusLabel = props.statusLabel ?? 'Ready';
    const controls = asArray(props.controls);
    const gridLabel = props.gridLabel ?? title;
    const cells = asArray(props.cells);
    return bnSection({
      variant: 'wrap',
      content: bnCard({
        variant: 'panel',
        content: html`<div class="panel-head"><h1>${title}</h1>${bnBadge({ label: statusLabel, variant: 'tint', as: 'small', role: 'status', ariaLive: 'polite' })}</div>${subtitle ? html`<p class="lede">${subtitle}</p>` : ''}${controls.length > 0 ? html`<div class="signup">${controls.map((c) => html`${bnButton({ label: c.label ?? '', variant: 'ghost', attrs: { 'data-action': c.action ?? '' } })} `)}</div>` : ''}<div class="points" role="grid" aria-label="${gridLabel}">${cells.map((cell) => bnCard({ variant: 'point', as: 'div', role: 'gridcell', content: html`${cell}` }))}</div>`,
      }),
    });
  }),

  'pricing-grid': composite('pricing-grid', 'Responsive grid of pricing tier cards', (props = {}) => {
    const heading = props.heading ?? 'Pricing';
    const subheading = props.subheading ?? '';
    const plans = asArray(props.plans);
    return bnSection({
      variant: 'wrap',
      heading,
      subheading: subheading || undefined,
      content: bnSection({
        variant: 'points',
        content: plans.map((plan) => bnCard({
          variant: 'point',
          badge: plan.featured ? 'Recommended' : undefined,
          title: plan.name ?? '',
          titleLevel: 3,
          content: html`<p><strong>${plan.price ?? ''}</strong>${plan.period ? html` <span>${plan.period}</span>` : ''}</p>${plan.description ? html`<p>${plan.description}</p>` : ''}${asArray(plan.features).length > 0 ? html`<ul>${asArray(plan.features).map((f) => html`<li>${f}</li>`)}</ul>` : ''}${plan.ctaLabel ? bnButton({ href: safeHref(plan.ctaHref ?? '#'), label: plan.ctaLabel, variant: plan.featured ? 'primary' : 'ghost' }) : ''}`,
        })),
      }),
    });
  }),

  'service-list': composite('service-list', 'List of services with optional pricing and duration', (props = {}) => {
    const heading = props.heading ?? 'Services';
    const subheading = props.subheading ?? '';
    const services = asArray(props.services);
    return bnSection({
      variant: 'wrap',
      heading,
      subheading: subheading || undefined,
      content: bnGroupedList({
        inset: true,
        items: services.map((svc) => ({
          title: svc.title ?? '',
          subtitle: [svc.description, svc.duration].filter(Boolean).join(' · '),
          trailing: html`${svc.price ? bnBadge({ label: svc.price, variant: 'tint' }) : ''}${svc.href ? bnButton({ href: safeHref(svc.href), label: 'Details', variant: 'navlink' }) : ''}`,
        })),
      }),
    });
  }),

  'testimonial-strip': composite('testimonial-strip', 'Customer quotes and attributions', (props = {}) => {
    const heading = props.heading ?? 'What customers say';
    const items = asArray(props.items);
    return bnSection({
      variant: 'wrap',
      heading,
      content: bnSection({
        variant: 'points',
        content: items.map((t) => bnCard({
          variant: 'point',
          as: 'blockquote',
          body: t.quote ?? '',
          footer: html`<footer><strong>${t.author ?? ''}</strong>${t.role ? html` <span class="nil">${t.role}</span>` : ''}</footer>`,
        })),
      }),
    });
  }),

  'faq-accordion': composite('faq-accordion', 'Accessible native details/summary FAQ accordion', (props = {}) => {
    const heading = props.heading ?? 'Frequently asked questions';
    const items = asArray(props.items);
    return bnSection({
      variant: 'wrap',
      heading,
      content: bnCard({
        variant: 'panel',
        content: items.map((item) => bnAccordion({
          className: 'grouped-disclosure',
          summary: html`<b>${item.question ?? ''}</b>`,
          content: html`<p>${item.answer ?? ''}</p>`,
        })),
      }),
    });
  }),

  'contact-card': composite('contact-card', 'Business contact information card', (props = {}) => {
    const heading = props.heading ?? 'Contact';
    const description = props.description ?? '';
    return bnSection({
      variant: 'wrap',
      content: bnCard({
        variant: 'panel',
        title: heading,
        titleLevel: 2,
        subtitle: description || undefined,
        content: html`<dl>${props.email ? html`<dt>Email</dt><dd><a href="mailto:${props.email}">${props.email}</a></dd>` : ''}${props.phone ? html`<dt>Phone</dt><dd><a href="tel:${props.phone}">${props.phone}</a></dd>` : ''}${props.address ? html`<dt>Address</dt><dd>${props.address}</dd>` : ''}${props.hours ? html`<dt>Hours</dt><dd>${props.hours}</dd>` : ''}</dl>${props.ctaLabel ? bnButton({ href: safeHref(props.ctaHref ?? '#'), label: props.ctaLabel, variant: 'primary' }) : ''}`,
      }),
    });
  }),

  'points-grid': composite('points-grid', 'Numbered highlight cards grid', (props = {}, ctx = {}) => {
    const icons = ctx.runtimeHooks?.showcase?.icons;
    const heading = props.heading ?? '';
    const items = asArray(props.items);
    return bnSection({
      variant: 'wrap',
      heading: heading || undefined,
      content: bnSection({
        variant: 'points',
        content: items.map((item, idx) => bnCard({
          variant: 'point',
          badge: icons?.[idx] ? symbol(icons[idx]) : bnBadge({ label: String(item.number ?? idx + 1), variant: 'num', ariaHidden: true }),
          title: item.title ?? '',
          titleLevel: 2,
          body: item.body ?? item.description ?? '',
        })),
      }),
    });
  }),

  'status-indicator': composite('status-indicator', 'Semantic status message badge', (props = {}) => {
    const label = props.label ?? 'Status';
    const detail = props.detail ?? '';
    const tone = props.state === 'ok' ? 'ok' : props.state === 'err' ? 'danger' : 'info';
    return bnSection({
      variant: 'wrap',
      content: bnAlert({
        tone,
        title: label,
        message: detail || undefined,
        icon: raw('<span class="dot" aria-hidden="true"></span>'),
      }),
    });
  }),
});

function scanValue(value, path, errors, { checkKeys = true, checkStrings = true } = {}, seen = new WeakSet()) {
  if (typeof value === 'string') {
    if (checkStrings) {
      for (const rule of FORBIDDEN_STRING_RULES) {
        if (rule.re.test(value)) {
          errors.push(`${path}: ${rule.reason}`);
        }
      }
    }
    return;
  }
  if (value === null || typeof value !== 'object') return;
  if (seen.has(value)) return;
  seen.add(value);

  if (Array.isArray(value)) {
    value.forEach((item, idx) => {
      scanValue(item, `${path}[${idx}]`, errors, { checkKeys, checkStrings }, seen);
    });
    return;
  }

  for (const [key, val] of Object.entries(value)) {
    if (checkKeys && FORBIDDEN_KEYS.has(key)) {
      errors.push(`${path}.${key}: forbidden key "${key}"`);
    }
    scanValue(val, `${path}.${key}`, errors, { checkKeys, checkStrings }, seen);
  }
}

export function validateSiteManifest(manifest) {
  const errors = [];
  if (!isPlainObject(manifest)) {
    return { valid: false, errors: ['manifest must be a plain object'] };
  }
  if (manifest.schemaVersion !== 1) {
    errors.push('schemaVersion must equal 1');
  }
  if (typeof manifest.siteId !== 'string' || !SITE_ID_RE.test(manifest.siteId)) {
    errors.push('siteId must match /^[a-z0-9][a-z0-9-]{1,62}$/');
  }

  const brandLabel = typeof manifest.siteId === 'string' ? manifest.siteId : 'brand';
  const brandErrors = validateBrand(manifest.brand, brandLabel);
  if (brandErrors.length > 0) errors.push(...brandErrors);

  if (manifest.navigation !== undefined) {
    if (!isPlainObject(manifest.navigation)) {
      errors.push('navigation must be a plain object');
    } else {
      scanValue(manifest.navigation, 'navigation', errors, { checkKeys: true, checkStrings: true });
    }
  }

  if (!Array.isArray(manifest.pages) || manifest.pages.length < 1) {
    errors.push('pages must be a non-empty array');
    return { valid: errors.length === 0, errors };
  }

  const seenPaths = new Set();
  manifest.pages.forEach((page, i) => {
    const pPrefix = `pages[${i}]`;
    if (!isPlainObject(page)) {
      errors.push(`${pPrefix} must be a plain object`);
      return;
    }
    if (typeof page.path !== 'string' || !page.path.startsWith('/')) {
      errors.push(`${pPrefix}.path must be a string starting with "/"`);
    } else if (seenPaths.has(page.path)) {
      errors.push(`${pPrefix}.path "${page.path}" is duplicated`);
    } else {
      seenPaths.add(page.path);
    }

    if (!PAGE_TEMPLATES.includes(page.template)) {
      errors.push(`${pPrefix}.template "${String(page.template)}" must be one of ${PAGE_TEMPLATES.join(', ')}`);
    }

    if (!isPlainObject(page.meta) || typeof page.meta.title !== 'string' || page.meta.title.trim() === '') {
      errors.push(`${pPrefix}.meta.title must be a non-empty string`);
    } else {
      scanValue(page.meta, `${pPrefix}.meta`, errors, { checkKeys: false, checkStrings: true });
    }

    if (!Array.isArray(page.sections)) {
      errors.push(`${pPrefix}.sections must be an array`);
      return;
    }

    page.sections.forEach((section, j) => {
      const sPrefix = `${pPrefix}.sections[${j}]`;
      if (!isPlainObject(section)) {
        errors.push(`${sPrefix} must be a plain object`);
        return;
      }
      if (typeof section.id !== 'string' || section.id.trim() === '') {
        errors.push(`${sPrefix}.id must be a non-empty string`);
      }
      if (typeof section.type !== 'string' || !Object.hasOwn(COMPOSITE_REGISTRY, section.type)) {
        errors.push(`${sPrefix}.type "${String(section.type)}" is not a registered composite`);
      }
      const props = section.props === undefined ? {} : section.props;
      if (!isPlainObject(props)) {
        errors.push(`${sPrefix}.props must be a plain object`);
      } else {
        scanValue(props, `${sPrefix}.props`, errors, { checkKeys: true, checkStrings: true });
      }
    });
  });

  return { valid: errors.length === 0, errors };
}

const publicControls = `@layer components {
  .foot fieldset[data-bn="appearance"]{min-inline-size:0}
  .foot fieldset[data-bn="appearance"]>div{border-radius:var(--radius-pill,999px)}
  .foot fieldset[data-bn="appearance"] span{border-radius:inherit}
  .foot fieldset[data-bn="appearance"] svg{flex:none}
  .foot nav a{min-block-size:var(--size-target-min)}
  @media(max-width:40rem){
    .foot fieldset[data-bn="appearance"]{inline-size:max-content}
    .foot fieldset[data-bn="appearance"] span{gap:.25rem;padding-inline:.25rem}
  }
  @media(max-width:21rem){
    .foot fieldset[data-bn="appearance"]>div{flex-direction:column;align-items:stretch;border-radius:1rem}
  }
}`;
const disclosure = `@layer components {
  .grouped-disclosure summary{display:flex;align-items:center;justify-content:space-between;gap:var(--spacing-2);list-style:none;min-block-size:var(--size-target-min);cursor:pointer}
  .grouped-disclosure summary::-webkit-details-marker{display:none}
  .grouped-disclosure summary svg{flex:none}
  .grouped-disclosure[open] summary svg{transform:rotate(180deg)}
}`;

// Pair an unillustrated introduction with its single next step. Keep the
// original reading order and the same outside gutters as navigation.
const signupIntroduction = `
main>.wrap>.hero.solo{padding-block:0}
main>.wrap>.signup{margin-block:0;border-block-start:1px solid var(--glass-rim);padding-block-start:var(--spacing-5)}
main>.wrap>.signup>.lede{margin-block-start:0;color:var(--glass-ink)}
main[data-template]{display:grid;grid-template-columns:minmax(0,1fr);align-content:center;gap:var(--spacing-7);padding-block:clamp(2rem,6vw,5rem)}
@media(min-width:64rem){
  main[data-template]{inline-size:100%;max-inline-size:1120px;margin-inline:auto;grid-template-columns:repeat(2,minmax(0,1fr));align-items:center;gap:0}
  main>.wrap>.signup{padding:var(--spacing-7) var(--spacing-6) var(--spacing-1);background:var(--glass-pane);border-radius:var(--size-radius-2xl);border:1px solid var(--glass-rim);box-shadow:var(--glass-shadow)}
}
`;

// Public documents opt into the shared material only when the host serves the
// packaged faces. Keep tenant accents, hero geometry and consent markup intact.
const publicMaterial = GLASS_FONTS + GLASS_CSS + `
:root{
  --font-family-text:var(--glass-sans);--font-family-display:var(--glass-display);
  --font-family-mono:var(--glass-mono)
}
body{background:var(--glass-canvas);color:var(--glass-ink)}
.nav-chrome,.bar{
  background:var(--glass-pane);-webkit-backdrop-filter:var(--glass-blur);backdrop-filter:var(--glass-blur);
  box-shadow:inset 0 -1px var(--glass-rim)
}
.brand,h1{font-family:var(--glass-display);font-weight:400}
.brand{font-size:1.125rem}
.point{background:var(--glass-pane);box-shadow:inset 0 0 0 1px var(--glass-rim),var(--glass-shadow)}
.point .num{font-family:var(--glass-mono)}
.lede,.point p,.foot,.foot a{color:var(--glass-muted)}
.wrap>.signup .lede{margin-bottom:var(--spacing-4)}
.foot{background:var(--glass-pane)}
main .prose{max-inline-size:46rem;margin-inline:auto;padding-block:clamp(2.5rem,7vw,6rem)}
main .prose h1{font:400 clamp(2.25rem,5vw,3.75rem)/1.12 var(--glass-display);letter-spacing:-.04em;color:var(--glass-primary)}
main .prose :is(p,li){margin-block:1.25rem;color:var(--glass-ink);font:400 1.125rem/1.65 var(--glass-sans);text-wrap:pretty}
main .prose a{color:inherit;text-decoration:underline;text-underline-offset:.2em}
`;

function buildCanonicalCss(manifest, { pageAppearance = false, publicGlass = false, showcase, directoryFilter = false } = {}) {
  const palette = emitBrandCss(manifest.brand, manifest.siteId, { pageAppearance });
  const css = palette + "\n" + (pageAppearance ? PAGE_CSS + APPEARANCE_CSS + PAGE_APPEARANCE_CSS + publicControls : CSS) + disclosure
    + (pageAppearance && publicGlass ? publicMaterial + (showcase ? SHOWCASE_CSS : '') + (showcase?.buttonPreview ? PREVIEW_CSS : '') + (showcase?.portfolio ? PORTFOLIO_CSS : '') : '');
  if (/<\/style/i.test(css)) {
    throw new Error('Generated CSS must not contain </style');
  }
  return css + (directoryFilter ? LIST_FILTER_CSS : '');
}

function renderValidatedPage(manifest, page, css, runtimeHooks = {}) {
  const ctx = {
    siteId: manifest.siteId,
    siteName: manifest.siteName ?? manifest.brand?.name ?? manifest.siteId,
    lang: typeof manifest.lang === 'string' && manifest.lang.trim() ? manifest.lang.trim() : 'en',
    navigation: manifest.navigation ?? {},
    brand: manifest.brand,
    pagePath: page.path,
    template: page.template,
    signupLabel: page.sections.find(section => section.type === 'lead-capture-form')?.props?.submitLabel,
    runtimeHooks: runtimeHooks ?? {},
  };

  const headerProps = {
    siteName: ctx.siteName,
    links: runtimeHooks.headerLinks ?? manifest.navigation?.header,
    ownerLoginHref: runtimeHooks.ownerLoginHref,
    ...(isPlainObject(manifest.header) ? manifest.header : {}),
  };
  const headerHtml = COMPOSITE_REGISTRY['site-header'].render(headerProps, ctx);

  const mainSections = page.sections.map((section) => {
    const entry = COMPOSITE_REGISTRY[section.type];
    const output = entry.render(section.props ?? {}, ctx);
    if (section.type !== 'lead-capture-form' || !runtimeHooks.showcase) return output;
    const { feature, buttonPreview: preview, portfolio } = runtimeHooks.showcase;
    return html`${portfolioGrid(portfolio, runtimeHooks.portfolioAllowedOrigins)}${featureRow(feature)}${preview ? buttonPreview(safeHref(preview.source)) : ''}${output}`;
  });

  if (runtimeHooks.pageAppearance && runtimeHooks.publicGlass && runtimeHooks.joinedNote
      && !runtimeHooks.showcase && !runtimeHooks.identityIllustration && !runtimeHooks.publication
      && ctx.pagePath === '/'
      && page.sections.length === 2 && page.sections[0].type === 'hero'
      && !page.sections[0].props?.visualItems?.length && page.sections[1].type === 'lead-capture-form'
      && page.sections[1].props?.mode === 'email-signup') css += signupIntroduction;

  // Only the trusted renderer may opt into the first-party identity stage.
  // Keep existing showcases and custom compositions on their reviewed layout.
  if (runtimeHooks.identityIllustration === true && !runtimeHooks.showcase
      && ctx.pagePath === '/' && ctx.brand.mark === ctx.siteId
      && !page.sections[0]?.props?.visualItems?.length
      && /^hero,(points-grid,)?lead-capture-form$/.test(page.sections.map(s => s.type).join(','))) {
    const illustration = bnIdentityIllustration(ctx.brand.mark);
    if (illustration) {
      const intro = mainSections.shift();
      const signup = mainSections.pop();
      mainSections.unshift(html`<div class="wrap identity-stage">
        <div class="identity-intro">${intro}${signup}</div>${illustration}
      </div>`);
      css += IDENTITY_CSS;
    }
  }

  // A trusted released publication may add a simple reader choice. This is
  // not a manifest control and never creates an account, embeds a widget,
  // personalizes the page or starts a network request.
  const publication = runtimeHooks.publication?.feed === 'https://' + ctx.siteId + '.com/feed.xml' && !page.meta.noindex
    ? runtimeHooks.publication : null;
  if(publication) mainSections.push(bnSection({heading:'Follow this publication', content:html`
    <p><a href="/feed.xml" type="application/rss+xml">RSS feed</a></p>
    ${publication.email && page.path!=='/' ? html`<p><a href="/#lead">Choose email updates</a>. Confirm your own address; this does not create an account. Use the unsubscribe link in any email to opt out.</p>` : ''}` }));

  if (ctx.siteId === 'warrendugan' && page.path.startsWith('/articles/') && !page.meta.noindex
      && runtimeHooks.projectInquiry === '/inquiries/' + page.path.slice('/articles/'.length)) {
    mainSections.push(bnSection({heading:'Project inquiry', content: html`<p><a href="${runtimeHooks.projectInquiry}">Ask a question about this project</a></p>`}));
  }
  // Only the trusted generated public index can enhance its one category
  // select. The native select remains the wire value and no category is
  // persisted or transmitted by the picker.
  const categoryPicker = runtimeHooks.directoryFilter === true && page.sections.some(section =>
    section.type === 'article-list' && (section.props?.items?.length ?? 0) > 1 &&
    listFilterCategories(section.props.items).length > 1);
  if(categoryPicker) css += PICKER_CSS;
  if(runtimeHooks.documentFigure) css += DOCUMENT_FIGURE_CSS;
  if(runtimeHooks.timelineIndex && manifest.siteId==='warrenmd' && page.path==='/timeline') css += TIMELINE_INDEX_CSS;
  const footerProps = {
    siteName: ctx.siteName,
    links: runtimeHooks.legalDocs ?? manifest.navigation?.footer,
    privacySettingsHref: runtimeHooks.onPrivacySettingsHref,
    ownerFooterHref: runtimeHooks.ownerFooterHref,
    ...(isPlainObject(manifest.footer) ? manifest.footer : {}),
  };
  const footerHtml = COMPOSITE_REGISTRY['site-footer'].render(footerProps, ctx);

  const showConsent = Boolean(manifest.consent || runtimeHooks.showConsentBanner);
  const consentHtml = showConsent
    ? COMPOSITE_REGISTRY['consent-banner'].render(isPlainObject(manifest.consent) ? manifest.consent : {}, ctx)
    : '';

  const description = typeof page.meta.description === 'string' ? page.meta.description : '';
  const noindex = Boolean(page.meta.noindex);
  const turnstileScript = runtimeHooks.joinedNote ? signupEnhancement(runtimeHooks.joinedNote)
    : typeof runtimeHooks.turnstileSiteKey === 'string' && runtimeHooks.turnstileSiteKey.trim()
    ? raw('<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>')
    : '';
  const doc = html`<!doctype html>
<html lang="${ctx.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
${publication ? html`<link rel="alternate" type="application/rss+xml" title="${ctx.siteName}" href="${publication.feed}">` : ''}
<title>${page.meta.title}</title>${description ? html`<meta name="description" content="${description}">` : ''}${noindex ? raw('<meta name="robots" content="noindex">') : ''}${runtimeHooks.siteIcons === true ? iconLinksFor(manifest) : ''}${runtimeHooks.operator ? raw(orgJsonLd(runtimeHooks.operator)) : ''}<style>${raw(css)}</style></head>
<body><a class="skip" href="#main">Skip to content</a>${headerHtml}<main id="main" tabindex="-1" data-template="${page.template}">${mainSections}</main>${consentHtml}${footerHtml}${turnstileScript}${categoryPicker ? html`<script nonce="BN_DIRECTORY_NONCE" data-bn-picker-runtime>${raw(bnPickerSource())}</script>${raw(iconSprite(pickerIcons))}` : ''}</body></html>`;

  const docHtml = withIconSprite(doc.s);
  const etag = makeEtag(docHtml);
  const headers = {
    'content-type': 'text/html; charset=utf-8',
    etag,
  };
  return { html: docHtml, css, headers, etag };
}

export function renderSitePage(manifest, pagePath = '/', runtimeHooks = {}) {
  const validation = validateSiteManifest(manifest);
  if (!validation.valid) {
    throw new Error(`Invalid SiteManifest: ${validation.errors.join('; ')}`);
  }
  const page = manifest.pages.find((p) => p.path === pagePath);
  if (!page) {
    throw new Error(`Page not found for path: ${pagePath}`);
  }
  const css = buildCanonicalCss(manifest, runtimeHooks);
  return renderValidatedPage(manifest, page, css, runtimeHooks);
}

// A public preview carries only informational sections. Rebuild the document
// rather than inheriting navigation, owner links, consent or action hooks.
export function renderPublicPreview(source, path = '/', { draft = false } = {}) {
  const page = source.pages.find(p => p.path === path);
  if (!page) return null;
  const sections = [];
  for (const section of page.sections) {
    if (section.type === 'hero') {
      const { headline, heading, subheadline, description, eyebrow } = section.props ?? {};
      sections.push({ ...section, props: { headline, heading, subheadline, description, eyebrow } });
    } else if (draft && section.type === 'article' && section.props?.source) {
      sections.push({ ...section, props: { ...section.props, previewSource: true } });
    } else if (draft && section.type === 'article-list' && (['/events','/directory','/timeline','/projects','/articles'].includes(path) || /^\/(authors|categories)\/[a-z0-9-]+$/.test(path))) {
      sections.push({ ...section, props: { ...section.props, items: (section.props.items ?? []).filter(
        item => /^\/preview\/articles\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.href)) } });
    } else if (section.type === 'points-grid' || section.type === 'legal-document' || (draft && section.type === 'article')) {
      sections.push(section);
    }
  }
  if (!sections.length) return null;
  sections.unshift({ id: 'preview', type: 'status-indicator', props: {
    label: draft ? 'Draft preview' : 'Public preview', detail: 'Signups and live actions are disabled.',
  } });
  const { schemaVersion, siteId, siteName, lang, brand } = source;
  return renderSitePage({
    schemaVersion, siteId, siteName, lang, brand, header: { homeHref: '#main' },
    pages: [{ path, template: page.template, meta: { ...page.meta, noindex: true }, sections }],
  }, path, {timelineIndex:draft && source.siteId==='warrenmd' && path==='/timeline'});
}

export function compileSiteManifest(manifest, runtimeHooks = {}) {
  const validation = validateSiteManifest(manifest);
  if (!validation.valid) {
    throw new Error(`Invalid SiteManifest: ${validation.errors.join('; ')}`);
  }
  const css = buildCanonicalCss(manifest, runtimeHooks);
  const pages = {};
  const etagParts = [manifest.siteId, String(manifest.schemaVersion), makeEtag(css)];
  for (const page of manifest.pages) {
    const rendered = renderValidatedPage(manifest, page, css, runtimeHooks);
    pages[page.path] = {
      html: rendered.html,
      etag: rendered.etag,
      headers: rendered.headers,
    };
  }
  for (const path of Object.keys(pages).sort()) {
    etagParts.push(`${path}:${pages[path].etag}`);
  }
  return {
    siteId: manifest.siteId,
    schemaVersion: manifest.schemaVersion,
    css,
    pages,
    etag: makeEtag(etagParts.join('|')),
  };
}
