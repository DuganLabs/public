import { html, raw } from './escape.js';

// Only a trusted host supplies the script nonce. No tenant data or script
// from a manifest enters the preference controller.
function applyAppearance() {
  const key = 'bn:appearance';
  const root = document.documentElement;
  const valid = value => value === 'light' || value === 'dark';
  const selector = 'fieldset[data-bn="appearance"]';
  function sync(group) {
    if (!group) return;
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
}

export const bnAppearanceSource = () => '(' + applyAppearance.toString() + ')();';
export const bnAppearanceScript = nonce => html`<script data-bn="appearance" nonce="${nonce}">${raw(bnAppearanceSource())}</script>`;

export function bnMountAppearance(container) {
  const detail = container.querySelector('fieldset[data-bn="appearance"]');
  if (detail) document.dispatchEvent(new CustomEvent('bn:appearance-mount', { detail }));
}

const glyphs = [
  ['system','System','M3 4h18v13H3zM8 21h8m-4-4v4'],
  ['light','Light','M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5'],
  ['dark','Dark','M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z'],
];

export const bnAppearance = () => html`<fieldset data-bn="appearance" hidden>
  <legend class="sr-only">Theme</legend><div data-bn="segmented">${glyphs.map(([value,label,path]) => html`<label>
    <input type="radio" name="bn-appearance" value="${value}">
    <span><svg width="17" height="17" viewBox="0 0 24 24" stroke="currentColor" fill="none"
      stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="${path}"/></svg>${label}</span>
  </label>`)}</div></fieldset>`;

export const APPEARANCE_CSS = `@layer components {
  :root[data-theme="dark"]{color-scheme:dark}
  :root[data-theme="light"]{color-scheme:light}
  fieldset[data-bn="appearance"]{margin:0;padding:0;min-width:0;max-width:100%;border:0}
  fieldset[data-bn="appearance"]>div{display:flex;flex-wrap:wrap;border-radius:1rem;gap:2px;padding:3px;
    background:var(--color-fill-3,var(--ops-wash))}
  fieldset[data-bn="appearance"] legend{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
  fieldset[data-bn="appearance"] [data-bn="segmented"] label{position:relative;flex:1;display:grid;padding:0;border-radius:.85rem}
  fieldset[data-bn="appearance"] [data-bn="segmented"] input[type="radio"]{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
  fieldset[data-bn="appearance"] span{display:flex;align-items:center;justify-content:center;gap:.35rem;
    min-height:2.75rem;padding:0 .62rem;border-radius:.85rem;font:var(--font-footnote,.875rem/1.25 system-ui,sans-serif);font-weight:550;color:var(--color-text-label-2)}
  fieldset[data-bn="appearance"] :checked+span{background:var(--color-background-grouped-2);color:var(--color-tint-strong)}
  /* WebKit can drop :focus-visible as arrow keys move native radio focus. */
  fieldset[data-bn="appearance"] :focus-visible+span,
  fieldset[data-bn="appearance"] label:focus-within :checked+span{outline:2px solid var(--color-focus-ring);outline-offset:2px}
  @media(max-width:23rem){fieldset[data-bn="appearance"] span{padding-inline:.42rem}}
  @media(forced-colors:active){fieldset[data-bn="appearance"] :checked+span{border:2px solid Highlight}}
}`;
