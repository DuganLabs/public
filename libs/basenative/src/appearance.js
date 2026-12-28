import { iconReference } from './icon-reference.js';
import { html, raw } from './escape.js';

// Only a trusted host supplies the script nonce. No tenant data or script
// from a manifest enters the preference controller.
// Keep the browser program independent of Worker transforms. Stringifying
// a bundled function can capture references to server-only name helpers.
export const bnAppearanceSource = () => String.raw`(function applyAppearance() {
  const key = 'bn:appearance';
  const root = document.documentElement;
  const valid = value => value === 'light' || value === 'dark';
  const selector = 'fieldset[data-bn="appearance"]';
  function sync(group) {
    if (!group) return;
    // Public pages start with a working CSS-only choice. Hand off to the
    // host preference after the controller loads, keeping one fieldset.
    if (group.dataset.scope === 'page') {
      group.removeAttribute('data-scope');
      const legend = group.querySelector('legend');
      if (legend) legend.textContent = 'Theme';
    }
    for (const option of group.querySelectorAll('input[type="radio"]')) {
      option.checked = option.value === (root.dataset.theme || 'system');
    }
    group.hidden = false;
  }
  function apply(preference) {
    if (valid(preference)) root.dataset.theme = preference;
    else root.removeAttribute('data-theme');
    const scheme = document.querySelector('meta[name="color-scheme"]');
    if (scheme) scheme.content = root.dataset.theme || 'light dark';
    for (const color of document.querySelectorAll('meta[name="theme-color"][media]')) {
      const source = color.dataset.bnMedia ??= color.getAttribute('media');
      if (/^\(prefers-color-scheme: (light|dark)\)$/.test(source)) {
        color.setAttribute('media', !root.dataset.theme ? source : source.includes(root.dataset.theme) ? 'all' : 'not all');
      }
    }
    sync(document.querySelector(selector));
  }
  function load() {
    try { apply(localStorage.getItem(key)); }
    catch { apply(root.dataset.theme); }
  }
  load();
  document.addEventListener('DOMContentLoaded', () => apply(root.dataset.theme), {once:true});
  // A router can replace the whole footer without replacing the document.
  // One delegated listener handles every mount, including restored pages.
  document.addEventListener('bn:appearance-mount', event => sync(event.detail));
  // Native radio focus can move without :focus-visible in WebKit. Scope
  // the fallback to keyboard navigation and clear it on pointer use.
  document.addEventListener('keydown', event => {
    if (event.key.startsWith('Arrow') && event.target.matches?.(selector + ' input')) {
      event.target.closest(selector).setAttribute('data-keyboard', '');
    }
  });
  document.addEventListener('pointerdown', () => {
    document.querySelector(selector + '[data-keyboard]')?.removeAttribute('data-keyboard');
  });
  document.addEventListener('change', event => {
    if (!event.target.matches?.(selector + ' input[type="radio"][name="bn-appearance"]:checked')) return;
    const value = event.target.value;
    if (!valid(value) && value !== 'system') return;
    apply(value);
    try {
      if (valid(value)) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    } catch { /* The current page still works when storage is unavailable. */ }
  });
  window.addEventListener('pageshow', event => { if (event.persisted) load(); });
  window.addEventListener('storage', event => { if (!event.key || event.key === key) load(); });
})();`;
export const bnAppearanceScript = nonce => html`<script data-bn="appearance" nonce="${nonce}">${raw(bnAppearanceSource())}</script>`;

export function bnMountAppearance(container) {
  const detail = container.querySelector('fieldset[data-bn="appearance"]');
  if (detail) document.dispatchEvent(new CustomEvent('bn:appearance-mount', { detail }));
}

const glyphs = [['system','System'], ['light','Light'], ['dark','Dark']];

// Script-free hosts can offer an override for this document without a
// cookie, navigation, script nonce or a second palette. Keep the selector
// specific to the footer so form choices and examples cannot affect it.
const selected = value => `:has(>body>footer[data-bn="site-footer"] fieldset[data-scope="page"] input[name="bn-appearance"][value="${value}"]:checked)`;
export const PAGE_LIGHT_GUARD = `:not(:where(${selected('light')}))`;
export const PAGE_DARK_ROOT = `:root${selected('dark')}`;

export const bnAppearance = (pageOnly = false) => html`<fieldset data-bn="appearance"${pageOnly ? raw(' data-scope="page"') : raw(' hidden')}>
  <legend class="sr-only">${pageOnly ? 'Theme for this page' : 'Theme'}</legend><div data-bn="segmented">${glyphs.map(([value,label]) => html`<label title="${label}">
    <input type="radio" name="bn-appearance" value="${value}"${pageOnly && value === 'system' ? raw(' checked') : ''}>
    <span>${raw(iconReference(value, 17))}<b>${label}</b></span>
  </label>`)}</div></fieldset>`;

export const APPEARANCE_CSS = `@layer components {
  :root[data-theme="dark"]{color-scheme:dark}
  :root[data-theme="light"]{color-scheme:light}
  fieldset[data-bn="appearance"]{position:static;margin:0;padding:0;min-width:0;max-width:100%;border:0}
  fieldset[data-bn="appearance"]>div{display:flex;flex-wrap:wrap;border-radius:1rem;gap:2px;padding:3px;
    background:var(--color-fill-3,var(--ops-wash))}
  fieldset[data-bn="appearance"] legend{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
  fieldset[data-bn="appearance"] [data-bn="segmented"] label{position:relative;flex:1;display:grid;padding:0;border-radius:.85rem}
  fieldset[data-bn="appearance"] [data-bn="segmented"] input[type="radio"]{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
  fieldset[data-bn="appearance"] span{display:flex;align-items:center;justify-content:center;gap:.35rem;
    min-height:2.75rem;padding:0 .62rem;border-radius:.85rem;font:var(--font-footnote,.875rem/1.25 system-ui,sans-serif);font-weight:550;color:var(--color-text-label-2)}
  fieldset[data-bn="appearance"] span>b{font-weight:inherit}
  fieldset[data-bn="appearance"] :checked+span{background:var(--color-background-grouped-2);color:var(--color-tint-strong)}
  footer fieldset[data-bn="appearance"]{inline-size:max-content;flex:0 0 auto}
  footer fieldset[data-bn="appearance"] span>b{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
  footer fieldset[data-bn="appearance"] svg{width:1rem;height:1rem}
  /* WebKit can drop :focus-visible as arrow keys move native radio focus. */
  fieldset[data-bn="appearance"] :focus-visible+span,
  fieldset[data-bn="appearance"][data-keyboard] label:focus-within :checked+span{outline:2px solid var(--color-focus-ring,var(--color-tint-strong));outline-offset:-2px}
  @media(max-width:23rem){fieldset[data-bn="appearance"] span{padding-inline:.42rem}}
  @media(forced-colors:active){fieldset[data-bn="appearance"] :checked+span{border:2px solid Highlight}}
}
/* The footer uses an icon rail. Keep the full touch targets independent
   of the 30px visible selection, including on hosts that load glass last. */
footer fieldset[data-bn="appearance"]>[data-bn="segmented"]{
  display:grid;grid-template-columns:repeat(3,44px);padding:0;gap:0;background:none;
  border:0;box-shadow:none;backdrop-filter:none;-webkit-backdrop-filter:none;isolation:isolate
}
footer fieldset[data-bn="appearance"]>[data-bn="segmented"]::before{
  inset-block:7px;inset-inline-start:0;inline-size:44px;border-radius:999px;
  background:var(--glass-fill,var(--color-fill-3));box-shadow:none
}
footer fieldset[data-bn="appearance"]>[data-bn="segmented"] label{
  min-inline-size:44px;min-block-size:44px;padding:0;align-items:center;justify-content:stretch
}
footer fieldset[data-bn="appearance"]>[data-bn="segmented"] label input+span{
  padding:0;min-height:30px;min-block-size:30px;inline-size:100%;border-radius:999px
}
footer fieldset[data-bn="appearance"]>[data-bn="segmented"] input:focus-visible+span{
  outline:2px solid currentColor;outline-offset:-2px
}
@media(max-width:18rem){
  footer fieldset[data-bn="appearance"]>[data-bn="segmented"]{grid-template-columns:44px}
  footer fieldset[data-bn="appearance"]>[data-bn="segmented"]::before{
    inset-block:0 auto;block-size:44px;inset-inline:0;inline-size:auto
  }
}`;

export const PAGE_APPEARANCE_CSS = `@layer components {
  fieldset[data-bn="appearance"][data-scope="page"]{display:none}
  @supports selector(:has(input:checked)){
    fieldset[data-bn="appearance"][data-scope="page"]{display:block}
    /* Arrow navigation can drop :focus-visible in WebKit. A script-free
       page cannot mark input modality, so underline the focused choice. */
    fieldset[data-scope="page"] input:checked:focus:not(:focus-visible)+span{text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:.2em}
    ${PAGE_DARK_ROOT}{color-scheme:dark}
    :root${selected('light')}{color-scheme:light}
  }
}`;
