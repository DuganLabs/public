import { iconReference } from './icon-reference.js';
import { bnAppearance } from './appearance.js';
// Reusable pure-HTML semantic BaseNative component renderers (E18 / F17, ADR 0008, ADR 0011).
// Every component uses semantic HTML, data-bn="*" hooks, canonical unprefixed BaseNative CSS
// custom properties (styled in styles.js), and HTML escaping via ./escape.js.
// Zero retired prefixed tokens, zero hardcoded hex colors, zero inline style= attributes, zero GreenPut imports.
import { html, raw, esc, Raw } from './escape.js';

const SAFE_HREF_RE = /^(?:\/(?!\/)|#|https:\/\/|http:\/\/|mailto:|tel:)/i;
const FORBIDDEN_ATTR_KEYS = new Set(['style', 'class']);
const TEXT_CONSTRAINT_TYPES = new Set(['text', 'search', 'url', 'tel', 'email', 'password']);
const RANGE_CONSTRAINT_TYPES = new Set(['number', 'range', 'date', 'month', 'week', 'time', 'datetime-local']);

const safeHref = (href, fallback = '#') => {
  if (typeof href !== 'string') return fallback;
  const trimmed = href.trim();
  return SAFE_HREF_RE.test(trimmed) ? trimmed : fallback;
};

const isPresent = (v) => v !== undefined && v !== null && v !== false && v !== '';

const asArray = (v) => (Array.isArray(v) ? v : []);

const renderAttrs = (attrs = {}) => {
  if (!attrs || typeof attrs !== 'object') return '';
  const parts = [];
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    const key = String(k).trim();
    if (!key || FORBIDDEN_ATTR_KEYS.has(key.toLowerCase())) continue;
    if (!/^[a-zA-Z_:][a-zA-Z0-9_.:-]*$/.test(key)) continue;
    if (v === true) parts.push(` ${key}`);
    else parts.push(` ${key}="${esc(v)}"`);
  }
  return parts.length ? raw(parts.join('')) : '';
};

const joinClasses = (...names) => names.filter(Boolean).join(' ');

const renderLinkedText = (text, links = {}) => {
  const parts = [];
  let rest = String(text ?? '');
  const labels = Object.keys(links).sort((a, b) => rest.indexOf(a) - rest.indexOf(b));
  for (const label of labels) {
    const i = rest.indexOf(label);
    if (i < 0) continue;
    parts.push(html`${rest.slice(0, i)}<a href="${safeHref(links[label])}">${label}</a>`);
    rest = rest.slice(i + label.length);
  }
  parts.push(html`${rest}`);
  return parts;
};

const renderHeading = (level, text, id, className) => {
  const lvl = [1, 2, 3, 4].includes(level) ? level : 2;
  const idAttr = isPresent(id) ? html` id="${id}"` : '';
  const clsAttr = isPresent(className) ? html` class="${className}"` : '';
  return raw(`<h${lvl}${idAttr}${clsAttr}>${text instanceof Raw ? text.s : esc(text)}</h${lvl}>`);
};

/**
 * Capsule/control button or anchor link (`data-bn="button"`).
 */
export function bnButton({
  label = '',
  content,
  href,
  type = 'button',
  variant = 'primary',
  size = 'large',
  destructive = false,
  disabled = false,
  id,
  name,
  value,
  ariaLabel,
  ariaDisabled,
  ariaBusy,
  ariaCurrent,
  icon,
  iconEnd,
  rel,
  target,
  className,
  attrs = {},
} = {}) {
  const isGhost = variant === 'ghost' || variant === 'bordered';
  const isBorderless = variant === 'borderless';
  const isGlass = variant === 'glass';
  const isGlassProminent = variant === 'glass-prominent';
  const isChip = variant === 'chip';
  const isNavlink = variant === 'navlink';
  const isBack = variant === 'back';
  const isQuiet = variant === 'quiet';
  const baseClass = isChip
    ? 'chip'
    : isNavlink
      ? 'navlink'
      : isBack
        ? 'back'
        : isQuiet
          ? 'quiet'
          : joinClasses(
              'btn',
              isGhost && 'ghost',
              isBorderless && 'borderless',
              isGlass && 'glass',
              isGlassProminent && 'glass-prominent',
              destructive && 'destructive',
            );
  const cls = joinClasses(baseClass, className);
  const inner = content !== undefined
    ? content
    : html`${icon ? raw(icon instanceof Raw ? icon.s : esc(icon)) : ''}${label}${iconEnd ? raw(iconEnd instanceof Raw ? iconEnd.s : esc(iconEnd)) : ''}`;
  const dataSize = size && size !== 'large' ? html` data-size="${size}"` : '';
  const dataDestructive = destructive ? raw(' data-destructive="true"') : '';
  const extra = renderAttrs(attrs);
  const idAttr = isPresent(id) ? html` id="${id}"` : '';
  const ariaLabelAttr = isPresent(ariaLabel) ? html` aria-label="${ariaLabel}"` : '';
  const ariaDisabledAttr = isPresent(ariaDisabled) ? html` aria-disabled="${String(ariaDisabled)}"` : '';
  const ariaBusyAttr = isPresent(ariaBusy) ? html` aria-busy="${String(ariaBusy)}"` : '';
  const ariaCurrentAttr = isPresent(ariaCurrent) ? html` aria-current="${String(ariaCurrent)}"` : '';

  if (isPresent(href)) {
    return html`<a${idAttr} class="${cls}" href="${safeHref(href)}" data-bn="button" data-variant="${variant}"${dataSize}${dataDestructive}${rel ? html` rel="${rel}"` : ''}${target ? html` target="${target}"` : ''}${ariaLabelAttr}${ariaDisabledAttr}${ariaCurrentAttr}${extra}>${inner}</a>`;
  }

  return html`<button${idAttr} class="${cls}" type="${type}"${name ? html` name="${name}"` : ''}${isPresent(value) ? html` value="${value}"` : ''}${disabled ? raw(' disabled') : ''} data-bn="button" data-variant="${variant}"${dataSize}${dataDestructive}${ariaLabelAttr}${ariaDisabledAttr}${ariaBusyAttr}${extra}>${inner}</button>`;
}

/**
 * Pill badge, status dot eyebrow, attribution line, or platform badge (`data-bn="badge"`).
 */
export function bnBadge({
  label = '',
  text,
  links = {},
  content,
  variant = 'tint',
  icon,
  dot = false,
  as,
  id,
  role,
  ariaLive,
  ariaHidden,
  className,
  attrs = {},
} = {}) {
  const idAttr = isPresent(id) ? html` id="${id}"` : '';
  const roleAttr = isPresent(role) ? html` role="${role}"` : '';
  const liveAttr = isPresent(ariaLive) ? html` aria-live="${ariaLive}"` : '';
  const hiddenAttr = ariaHidden ? raw(' aria-hidden="true"') : '';
  const extra = renderAttrs(attrs);

  if (variant === 'eyebrow') {
    const tag = as === 'span' ? 'span' : 'p';
    const cls = joinClasses('eyebrow', className);
    const body = content !== undefined ? content : label;
    const dotEl = dot ? raw('<span class="dot" aria-hidden="true"></span>') : '';
    return raw(`<${tag}${idAttr.toString()} class="${esc(cls)}" data-bn="badge" data-variant="eyebrow"${roleAttr.toString()}${liveAttr.toString()}${extra.toString()}>${dotEl}${body instanceof Raw ? body.s : esc(body)}</${tag}>`);
  }

  if (variant === 'attrib') {
    const cls = joinClasses('attrib', className);
    const body = content !== undefined ? content : renderLinkedText(text ?? label, links);
    return html`<small${idAttr} class="${cls}" data-bn="badge" data-variant="attrib"${extra}>${body}</small>`;
  }

  if (variant === 'platform') {
    const cls = joinClasses('attrib gp-badge', className);
    const body = content !== undefined ? content : renderLinkedText(text ?? label, links);
    return html`<small${idAttr} class="${cls}" data-bn="badge" data-variant="platform"${extra}>${icon ? raw(icon instanceof Raw ? icon.s : esc(icon)) : ''}<span>${body}</span></small>`;
  }

  if (variant === 'src') {
    const cls = joinClasses('src', className);
    return html`<span${idAttr} class="${cls}" data-bn="badge" data-variant="src"${extra}>${content !== undefined ? content : label}</span>`;
  }

  if (variant === 'num') {
    const cls = joinClasses('num', className);
    return html`<span${idAttr} class="${cls}" data-bn="badge" data-variant="num"${hiddenAttr}${extra}>${content !== undefined ? content : label}</span>`;
  }

  const tag = as === 'small' ? 'small' : 'span';
  const cls = joinClasses('pill', variant !== 'tint' && variant !== 'default' && `pill-${variant}`, className);
  const body = content !== undefined ? content : label;
  return raw(`<${tag}${idAttr.toString()} class="${esc(cls)}" data-bn="badge" data-variant="${esc(variant)}"${roleAttr.toString()}${liveAttr.toString()}${hiddenAttr.toString()}${extra.toString()}>${body instanceof Raw ? body.s : esc(body)}</${tag}>`);
}

// An explicit secondary label can disambiguate names without revealing the
// submission value. Keep both parts in the native and accessible label.
export function bnSelectOption(opt, selectedValue = undefined) {
  const { value, label, secondaryLabel, reveals } = typeof opt === 'string' ? { value: opt } : opt;
  const title = String(label ?? value ?? '');
  const detail = typeof secondaryLabel === 'string' ? secondaryLabel.trim() : '';
  const stacked = opt.stacked === true ? raw(' data-bn-option-stacked') : '';
  const parts = detail ? html` data-bn-option-title="${title}" data-bn-option-detail="${detail}"${stacked}` : '';
  const targets = Array.isArray(reveals) && reveals.length ? html` data-reveals="${reveals.join(' ')}"` : '';
  return html`<option value="${value ?? ''}"${value === selectedValue ? raw(' selected') : ''}${targets}${parts}>${detail ? title + ' (' + detail + ')' : title}</option>`;
}

/**
 * Semantic form field, select, textarea, checkbox/switch, or inline action field (`data-bn="field"` / `data-bn="checkbox"`).
 */
export function bnField({
  id,
  name,
  label,
  labelContent,
  type = 'text',
  value,
  placeholder,
  required = false,
  disabled = false,
  multiline = false,
  rows,
  options = [],
  autocomplete,
  inputmode,
  autocorrect,
  autocapitalize,
  spellcheck,
  enterkeyhint,
  pattern,
  minlength,
  maxlength,
  min,
  max,
  step,
  phoneFormat,
  ariaDescribedBy,
  ariaLabel,
  ariaInvalid = false,
  tabindex,
  srOnlyLabel = false,
  variant = 'field',
  checked = false,
  hint,
  error,
  actionButton,
  wrapperClass,
  inputClass,
  attrs = {},
} = {}) {
  const idAttr = isPresent(id) ? html` id="${id}"` : '';
  const nameAttr = isPresent(name) ? html` name="${name}"` : '';
  const valueAttr = isPresent(value) ? html` value="${value}"` : '';
  const placeholderAttr = isPresent(placeholder) ? html` placeholder="${placeholder}"` : '';
  const phone = type === 'tel' && !multiline && phoneFormat === 'US';
  const fieldAutocomplete = autocomplete ?? (phone ? 'tel' : undefined);
  const fieldInputMode = inputmode ?? (phone ? 'tel' : undefined);
  const autocompleteAttr = isPresent(fieldAutocomplete) ? html` autocomplete="${fieldAutocomplete}"` : '';
  const inputmodeAttr = isPresent(fieldInputMode) ? html` inputmode="${fieldInputMode}"` : '';
  const autocorrectAttr = isPresent(autocorrect) ? html` autocorrect="${autocorrect}"` : '';
  const autocapitalizeAttr = isPresent(autocapitalize) ? html` autocapitalize="${autocapitalize}"` : '';
  const spellcheckAttr = spellcheck !== undefined && spellcheck !== null ? html` spellcheck="${String(spellcheck)}"` : '';
  const enterkeyhintAttr = isPresent(enterkeyhint) ? html` enterkeyhint="${enterkeyhint}"` : '';
  const textConstraints = TEXT_CONSTRAINT_TYPES.has(type);
  const patternAttr = textConstraints && isPresent(pattern) ? html` pattern="${pattern}"` : '';
  const minlengthAttr = (multiline || textConstraints) && isPresent(minlength) ? html` minlength="${String(minlength)}"` : '';
  const maxlengthAttr = (multiline || textConstraints) && isPresent(maxlength) ? html` maxlength="${String(maxlength)}"` : '';
  const rangeConstraints = RANGE_CONSTRAINT_TYPES.has(type);
  const minAttr = rangeConstraints && isPresent(min) ? html` min="${min}"` : '';
  const maxAttr = rangeConstraints && isPresent(max) ? html` max="${max}"` : '';
  const stepAttr = rangeConstraints && isPresent(step) ? html` step="${step}"` : '';
  const describedByAttr = isPresent(ariaDescribedBy) ? html` aria-describedby="${ariaDescribedBy}"` : '';
  const ariaLabelAttr = isPresent(ariaLabel) ? html` aria-label="${ariaLabel}"` : '';
  const invalidAttr = ariaInvalid ? raw(' aria-invalid="true"') : '';
  const tabindexAttr = isPresent(tabindex) ? html` tabindex="${String(tabindex)}"` : '';
  const requiredAttr = required ? raw(' required') : '';
  const disabledAttr = disabled ? raw(' disabled') : '';
  const inputClsAttr = isPresent(inputClass) ? html` class="${inputClass}"` : '';
  const extra = renderAttrs(attrs);

  if (type === 'hidden') {
    return html`<input type="hidden"${idAttr}${nameAttr}${valueAttr}${extra}>`;
  }

  if (type === 'checkbox' || type === 'switch' || type === 'radio') {
    const inputType = type === 'switch' ? 'checkbox' : type;
    const roleAttr = type === 'switch' ? raw(' role="switch"') : '';
    const checkedAttr = checked ? raw(' checked') : '';
    const cls = joinClasses('consent', wrapperClass);
    const labelBody = labelContent !== undefined ? labelContent : html`<label${isPresent(id) ? html` for="${id}"` : ''}>${label ?? ''}</label>`;
    return html`<div class="${cls}"><input${idAttr}${inputClsAttr} type="${inputType}"${roleAttr}${nameAttr}${valueAttr}${requiredAttr}${disabledAttr}${checkedAttr}${describedByAttr}${invalidAttr}${ariaLabelAttr}${tabindexAttr} data-bn="${type === 'radio' ? 'radio' : 'checkbox'}" data-variant="${type}"${extra}><span class="consent-text">${labelBody}</span></div>`;
  }

  const labelEl = isPresent(label) || labelContent !== undefined
    ? html`<label${srOnlyLabel ? raw(' class="sr-only"') : ''}${isPresent(id) ? html` for="${id}"` : ''}>${labelContent !== undefined ? labelContent : label}</label>`
    : '';

  let control;
  if (type === 'select') {
    const optionEls = asArray(options).map(opt => bnSelectOption(opt, value));
    const select = html`<select${idAttr}${inputClsAttr}${nameAttr}${requiredAttr}${disabledAttr}${describedByAttr}${invalidAttr}${ariaLabelAttr}${extra}>${optionEls}</select>`;
    const list = Object.entries(attrs ?? {}).some(([key, v]) =>
      key.toLowerCase() === 'multiple' ? v != null && v !== false : key.toLowerCase() === 'size' && Number(v) > 1);
    control = list ? select
      : html`<span data-bn="select" data-variant="native">${select}${raw(iconReference('down'))}</span>`;
  } else if (multiline) {
    // HTML parsing drops the first line feed after a textarea start tag.
    // Escape/preserve the submitted value by adding that parser-only line feed.
    const textareaValue = typeof value === 'string' && /^[\r\n]/.test(value) ? '\n' + value : value;
    control = html`<textarea${idAttr}${inputClsAttr}${nameAttr}${isPresent(rows) ? html` rows="${String(rows)}"` : ''}${placeholderAttr}${requiredAttr}${disabledAttr}${autocompleteAttr}${minlengthAttr}${maxlengthAttr}${describedByAttr}${invalidAttr}${ariaLabelAttr}${extra}>${textareaValue ?? ''}</textarea>`;
  } else {
    control = html`<input${idAttr}${inputClsAttr}${nameAttr} type="${type}"${valueAttr}${placeholderAttr}${inputmodeAttr}${patternAttr}${autocompleteAttr}${autocorrectAttr}${autocapitalizeAttr}${spellcheckAttr}${enterkeyhintAttr}${minlengthAttr}${maxlengthAttr}${minAttr}${maxAttr}${stepAttr}${requiredAttr}${disabledAttr}${describedByAttr}${invalidAttr}${ariaLabelAttr}${tabindexAttr}${phone ? raw(' data-bn-phone="US"') : ''}${extra}>`;
  }

  const cls = wrapperClass ?? (actionButton ? 'field' : variant === 'control' ? 'control' : 'lf-row');
  const hintEl = isPresent(hint) ? html`<small class="field-hint">${hint}</small>` : '';
  const errorEl = isPresent(error) ? html`<p class="status err" role="alert">${error}</p>` : '';

  return html`<div class="${cls}" data-bn="field" data-variant="${variant}">${labelEl}${control}${actionButton ?? ''}${hintEl}${errorEl}</div>`;
}

/**
 * Translucent Liquid Glass navigation bar (`data-bn="navbar"`).
 */
export function bnNavbar({
  brandHref = '/',
  brandMark,
  brandName = '',
  brandPill,
  links = [],
  trailing,
  ariaLabel = 'Primary',
  variant = 'glass',
  wrap = true,
  className,
  attrs = {},
} = {}) {
  const cls = joinClasses(variant === 'bar' ? 'bar' : 'nav-chrome', className);
  const linkEls = asArray(links).map((l) => bnButton({
    href: l.href,
    label: l.label ?? l.href ?? '',
    variant: l.variant ?? 'navlink',
    ariaCurrent: l.current ? 'page' : undefined,
    rel: l.rel,
  }));
  const brandEl = html`<a class="brand" href="${safeHref(brandHref, '/')}">${brandMark ?? ''}<span>${brandName}</span>${brandPill ? bnBadge({ label: brandPill, variant: 'tint' }) : ''}</a>`;
  const trailingEl = trailing !== undefined && trailing !== ''
    ? trailing
    : linkEls.length > 0
      ? html`<nav class="nav-links" aria-label="${ariaLabel}">${linkEls}</nav>`
      : '';
  const inner = wrap
    ? html`<div class="wrap nav">${brandEl}${trailingEl}</div>`
    : html`${brandEl}${trailingEl}`;
  return html`<header class="${cls}" data-bn="navbar" data-variant="${variant}"${renderAttrs(attrs)}>${inner}</header>`;
}

/**
 * Primary page hero with optional eyebrow badge, lede, action slot, and preview visual (`data-bn="hero"`).
 */
export function bnHero({
  id = 'h',
  eyebrow,
  title = '',
  subtitle = '',
  subtitleClass = 'lede',
  content,
  visual,
  solo = false,
  className,
  ariaLabelledBy,
  attrs = {},
} = {}) {
  const isSolo = solo || !isPresent(visual);
  const cls = joinClasses('hero', isSolo && 'solo', className);
  const labelledBy = ariaLabelledBy ?? id;
  const eyebrowEl = isPresent(eyebrow)
    ? (eyebrow instanceof Raw ? eyebrow : bnBadge({ label: eyebrow, variant: 'eyebrow', dot: true }))
    : '';
  const subtitleEl = isPresent(subtitle)
    ? html`<p class="${subtitleClass}">${subtitle}</p>`
    : '';
  return html`<section class="${cls}" data-bn="hero" data-variant="${isSolo ? 'solo' : 'split'}" aria-labelledby="${labelledBy}"${renderAttrs(attrs)}><div>${eyebrowEl}<h1 id="${id}">${title}</h1>${subtitleEl}${content ?? ''}</div>${visual ?? ''}</section>`;
}

/**
 * Inset rounded surface card (`data-bn="card"`). Supports default, auth, point, hub, panel, and widget variants.
 */
export function bnCard({
  title,
  titleLevel,
  subtitle,
  body,
  content,
  footer,
  mark,
  eyebrow,
  meta,
  back,
  href,
  icon,
  trailingIcon,
  badge,
  rel,
  variant = 'default',
  as,
  id,
  role,
  ariaLabel,
  className,
  attrs = {},
} = {}) {
  const idAttr = isPresent(id) ? html` id="${id}"` : '';
  const roleAttr = isPresent(role) ? html` role="${role}"` : '';
  const ariaLabelAttr = isPresent(ariaLabel) ? html` aria-label="${ariaLabel}"` : '';
  const extra = renderAttrs(attrs);

  if (variant === 'hub' && isPresent(href)) {
    const cls = joinClasses('hubcard', className);
    const icEl = isPresent(icon) ? html`<span class="ic" aria-hidden="true">${icon}</span>` : '';
    const goEl = isPresent(trailingIcon) ? html`<span class="go" aria-hidden="true">${trailingIcon}</span>` : '';
    return html`<a${idAttr} class="${cls}" href="${safeHref(href)}"${rel ? html` rel="${rel}"` : ''} data-bn="card" data-variant="hub"${ariaLabelAttr}${extra}>${icEl}<span><b>${title ?? ''}</b>${isPresent(subtitle) ? html`<span>${subtitle}</span>` : ''}</span>${goEl}</a>`;
  }

  const baseClass = variant === 'auth'
    ? 'card auth'
    : variant === 'point'
      ? 'point'
      : variant === 'panel'
        ? 'panel'
        : variant === 'widget'
          ? 'card widget'
          : 'card';
  const cls = joinClasses(baseClass, className);
  const tag = as && ['div', 'article', 'section', 'aside', 'blockquote'].includes(as)
    ? as
    : (variant === 'point' || variant === 'widget') ? 'article' : 'div';
  const lvl = titleLevel ?? (variant === 'auth' || variant === 'default' ? 1 : variant === 'point' ? 2 : 2);
  const eyebrowEl = isPresent(eyebrow)
    ? (eyebrow instanceof Raw ? eyebrow : bnBadge({ label: eyebrow, variant: 'eyebrow' }))
    : '';
  const badgeEl = isPresent(badge)
    ? (badge instanceof Raw ? badge : bnBadge({ label: badge, variant: 'tint' }))
    : '';
  const headingEl = isPresent(title) ? renderHeading(lvl, title) : '';
  const subEl = isPresent(subtitle)
    ? html`<p${variant === 'auth' ? raw(' class="lead"') : ''}>${subtitle}</p>`
    : '';
  const bodyEl = isPresent(body) ? html`<p>${body}</p>` : '';
  const metaEl = isPresent(meta) ? html`<div class="meta">${meta}</div>` : '';
  const footerEl = isPresent(footer) ? footer : '';
  const backEl = isPresent(back) ? back : '';
  const inner = html`${mark ?? ''}${badgeEl}${eyebrowEl}${headingEl}${subEl}${bodyEl}${content ?? ''}${footerEl}${metaEl}${backEl}`;
  return raw(`<${tag}${idAttr.toString()} class="${esc(cls)}" data-bn="card" data-variant="${esc(variant)}"${roleAttr.toString()}${ariaLabelAttr.toString()}${extra.toString()}>${inner.s}</${tag}>`);
}

/**
 * iOS inset-grouped list with hairline separators (`data-bn="grouped-list"`).
 */
export function bnGroupedList({
  id,
  heading,
  footer,
  items = [],
  inset = true,
  ariaLabel,
  className,
  attrs = {},
} = {}) {
  const idAttr = isPresent(id) ? html` id="${id}"` : '';
  const labelAttr = isPresent(ariaLabel) ? html` aria-label="${ariaLabel}"` : '';
  const cls = joinClasses('grouped-list', inset && 'inset', className);
  const rows = asArray(items).map((item) => {
    if (item instanceof Raw) return html`<li class="grouped-row" data-bn="list-row">${item}</li>`;
    const swipeAttr = item.swipe ? raw(' data-swipe="true"') : '';
    const iconEl = isPresent(item.icon) ? html`<span class="ic" aria-hidden="true">${item.icon}</span>` : '';
    const detailEl = isPresent(item.subtitle ?? item.detail)
      ? html`<span class="grouped-detail">${item.subtitle ?? item.detail}</span>`
      : '';
    const trailingEl = isPresent(item.trailing)
      ? item.trailing
      : isPresent(item.badge)
        ? bnBadge({ label: item.badge, variant: 'tint' })
        : '';
    const inner = html`${iconEl}<div class="grouped-copy"><b>${item.title ?? ''}</b>${detailEl}</div>${trailingEl}`;
    if (isPresent(item.href)) {
      return html`<li class="grouped-row" data-bn="list-row"${swipeAttr}><a class="grouped-link" href="${safeHref(item.href)}"${item.rel ? html` rel="${item.rel}"` : ''}>${inner}</a></li>`;
    }
    if (isPresent(item.content)) {
      return html`<li class="grouped-row" data-bn="list-row"${swipeAttr}>${item.content}</li>`;
    }
    return html`<li class="grouped-row" data-bn="list-row"${swipeAttr}>${inner}</li>`;
  });
  const headEl = isPresent(heading) ? html`<h2 class="grouped-heading">${heading}</h2>` : '';
  const footEl = isPresent(footer) ? html`<p class="grouped-footer">${footer}</p>` : '';
  return html`<div${idAttr} class="${cls}" data-bn="grouped-list" data-variant="${inset ? 'inset' : 'plain'}"${renderAttrs(attrs)}>${headEl}<ul data-grouped="${inset ? 'true' : 'false'}"${labelAttr}>${rows}</ul>${footEl}</div>`;
}

/**
 * Semantic status notification banner or native alert dialog (`data-bn="alert"`).
 */
export function bnAlert({
  id,
  title,
  message,
  content,
  tone = 'info',
  role,
  ariaLive,
  icon,
  actions = [],
  modal = false,
  present,
  tabindex,
  className,
  attrs = {},
} = {}) {
  const idAttr = isPresent(id) ? html` id="${id}"` : '';
  const extra = renderAttrs(attrs);
  const actionEls = asArray(actions).map((a) => bnButton({
    label: a.label ?? 'OK',
    href: a.href,
    type: a.type ?? 'button',
    variant: a.variant ?? (a.role === 'cancel' ? 'ghost' : 'primary'),
    destructive: a.role === 'destructive' || Boolean(a.destructive),
    attrs: { ...(a.attrs ?? {}), ...(a.role ? { 'data-role': a.role } : {}) },
  }));

  if (modal) {
    const titleId = id ? `${id}-title` : undefined;
    const cls = joinClasses('bn-alert-dialog', className);
    const presentAttr = isPresent(present) ? html` data-present="${present}"` : '';
    return html`<dialog${idAttr} class="${cls}" data-bn="alert" data-variant="${tone}" role="alertdialog"${titleId ? html` aria-labelledby="${titleId}"` : ''}${presentAttr}${extra}>${isPresent(title) ? renderHeading(2, title, titleId) : ''}${isPresent(message) ? html`<p>${message}</p>` : ''}${content ?? ''}${actionEls.length > 0 ? html`<div class="alert-actions">${actionEls}</div>` : ''}</dialog>`;
  }

  const effectiveRole = role ?? (tone === 'danger' || tone === 'err' ? 'alert' : 'status');
  const effectiveLive = ariaLive ?? (effectiveRole === 'alert' ? 'assertive' : 'polite');
  const tabAttr = isPresent(tabindex) ? html` tabindex="${String(tabindex)}"` : '';
  const cls = joinClasses('joined', tone !== 'info' && tone !== 'default' && `alert-${tone}`, className);
  const body = content !== undefined
    ? content
    : html`<div>${isPresent(title) ? html`<strong>${title}</strong>` : ''}${isPresent(title) && isPresent(message) ? raw('<br>') : ''}${isPresent(message) ? html`<span class="muted">${message}</span>` : ''}</div>`;
  return html`<div${idAttr} class="${cls}" data-bn="alert" data-variant="${tone}" role="${effectiveRole}" aria-live="${effectiveLive}"${tabAttr}${extra}>${icon ? raw(icon instanceof Raw ? icon.s : esc(icon)) : ''}${body}${actionEls.length > 0 ? html`<div class="alert-actions">${actionEls}</div>` : ''}</div>`;
}

/**
 * Native bottom sheet dialog with grabber and safe-area padding (`data-bn="sheet"`).
 */
export function bnSheet({
  id,
  title,
  subtitle,
  body,
  content,
  actions = [],
  grabber = true,
  open = false,
  present,
  ariaLabel,
  className,
  attrs = {},
} = {}) {
  const idAttr = isPresent(id) ? html` id="${id}"` : '';
  const cls = joinClasses('bn-sheet', className);
  const presentAttr = isPresent(present) ? html` data-present="${present}"` : '';
  const openAttr = open ? raw(' open') : '';
  const labelAttr = isPresent(ariaLabel ?? title) ? html` aria-label="${ariaLabel ?? title}"` : '';
  const actionEls = asArray(actions).map((a) => bnButton({
    label: a.label ?? 'Done',
    href: a.href,
    type: a.type ?? 'button',
    variant: a.variant ?? 'primary',
    destructive: Boolean(a.destructive),
    attrs: a.attrs ?? {},
  }));
  return html`<dialog${idAttr} class="${cls}" data-bn="sheet" data-variant="bottom"${openAttr}${presentAttr}${labelAttr}${renderAttrs(attrs)}>${grabber ? raw('<div class="sheet-grabber" aria-hidden="true"></div>') : ''}${isPresent(title) ? renderHeading(2, title) : ''}${isPresent(subtitle) ? html`<p class="sub">${subtitle}</p>` : ''}${isPresent(body) ? html`<p>${body}</p>` : ''}${content ?? ''}${actionEls.length > 0 ? html`<div class="sheet-actions">${actionEls}</div>` : ''}</dialog>`;
}

/**
 * Page footer with copyright, optional attribution/badge, and legal links (`data-bn="site-footer"`).
 */
export function bnFooter({
  copyright,
  parent,
  badge,
  attribution,
  links = [],
  appearance = false,
  ariaLabel = 'Footer',
  wrap = true,
  content,
  className,
  attrs = {},
  variant = 'default',
  ownerLink,
  privacyControls = raw('<!--site-footer-privacy-->'),
} = {}) {
  const cls = joinClasses('foot', className);
  const frame = inner => html`<footer class="${cls}" data-bn="site-footer" data-variant="${variant}"${renderAttrs(attrs)}>${wrap ? html`<div class="wrap">${inner}</div>` : inner}</footer>`;
  if (content !== undefined) return frame(content);
  const linkEls = asArray(links).map((l) => html`<a href="${safeHref(l.href)}">${l.label ?? l.href ?? ''}</a>`);
  const navEl = linkEls.length > 0 ? html`<nav aria-label="${ariaLabel}">${linkEls}</nav>` : '';
  const metaEl = html`<span>${copyright ?? ''}${parent ?? ''}${badge ?? ''}${attribution ?? ''}</span>`;
  const themePicker = appearance ? bnAppearance(appearance === 'page') : '';
  if (variant === 'public') {
    const owner = ownerLink ? html`<a href="${safeHref(ownerLink.href)}">${ownerLink.label}</a>` : '';
    return frame(html`<div data-bn-footer-identity>${metaEl}${themePicker}</div>
<nav aria-label="${ariaLabel}">
  <div data-bn-footer-legal>${linkEls}</div>${owner}
  <div data-bn-footer-privacy role="group" aria-label="Privacy controls">${privacyControls}</div>
</nav>`);
  }
  return frame(html`${metaEl}${themePicker}${navEl}`);
}

/**
 * Semantic layout section or article (`data-bn="section"`).
 */
export function bnSection({
  id,
  heading,
  headingLevel = 2,
  subheading,
  content,
  variant = 'default',
  as,
  wrap = false,
  ariaLabel,
  ariaLabelledBy,
  className,
  attrs = {},
} = {}) {
  const tag = as && ['section', 'article', 'aside', 'div'].includes(as)
    ? as
    : (variant === 'prose' || variant === 'legal') ? 'article' : 'section';
  const defaultCls = variant === 'points'
    ? 'points'
    : variant === 'hub'
      ? 'hub'
      : variant === 'prose'
        ? 'wrap prose'
        : variant === 'center'
          ? 'center'
          : variant === 'wrap'
            ? 'wrap'
            : variant === 'visual'
              ? 'visual'
              : '';
  const cls = joinClasses(defaultCls, className);
  const idAttr = isPresent(id) ? html` id="${id}"` : '';
  const clsAttr = cls ? html` class="${cls}"` : '';
  const labelAttr = isPresent(ariaLabel) ? html` aria-label="${ariaLabel}"` : '';
  const labelledByAttr = isPresent(ariaLabelledBy) ? html` aria-labelledby="${ariaLabelledBy}"` : '';
  const headingEl = isPresent(heading) ? renderHeading(headingLevel, heading) : '';
  const subEl = isPresent(subheading) ? html`<p class="lede">${subheading}</p>` : '';
  const inner = html`${headingEl}${subEl}${content ?? ''}`;
  const body = wrap ? html`<div class="wrap">${inner}</div>` : inner;
  return raw(`<${tag}${idAttr.toString()}${clsAttr.toString()} data-bn="section" data-variant="${esc(variant)}"${labelAttr.toString()}${labelledByAttr.toString()}${renderAttrs(attrs).toString()}>${body.s}</${tag}>`);
}

/**
 * Responsive stat/KPI grid with tabular numerals (`data-bn="stat-grid"`).
 */
export function bnStatGrid({
  id,
  stats = [],
  ariaLabel = 'Statistics',
  className,
  attrs = {},
} = {}) {
  const idAttr = isPresent(id) ? html` id="${id}"` : '';
  const labelAttr = isPresent(ariaLabel) ? html` aria-label="${ariaLabel}"` : '';
  const cls = joinClasses('stats', className);
  const items = asArray(stats).map((s) => html`<div class="stat" data-bn="stat"><dt>${s.label ?? ''}</dt><dd>${s.value ?? ''}</dd>${isPresent(s.detail) ? html`<dd class="stat-detail">${s.detail}</dd>` : ''}</div>`);
  return html`<dl${idAttr} class="${cls}" data-bn="stat-grid" data-variant="default"${labelAttr}${renderAttrs(attrs)}>${items}</dl>`;
}
