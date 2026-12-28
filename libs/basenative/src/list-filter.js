import { html, raw } from './escape.js';
import { bnButton, bnField, bnGroupedList } from './components.js';
import { iconReference } from './icon-reference.js';

// Filter only the text already available to this visitor. No form submission,
// suggestion endpoint, persisted preferences, analytics or secondary index.
// A static program avoids closing over the Worker's minification helpers.
const program = String.raw`(function filterList(root) {
  const controls = root.querySelector('search');
  const input = controls.querySelector('input');
  const category = controls.querySelector('select');
  const reset = root.querySelector('button');
  const status = root.querySelector('[role="status"]');
  const empty = root.querySelector('[data-empty]');
  const list = root.querySelector('[data-bn="grouped-list"]');
  // Match keyboard punctuation to typeset apostrophes and hyphens without
  // deleting word boundaries or changing the displayed text.
  const fold = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u2010\u2011]/g, '-');
  const rows = Array.from(list.querySelectorAll('li'), row => ({
    row, category: row.querySelector('[data-category]').dataset.category,
    text: fold(Array.from(row.querySelector('.grouped-copy').children, el => el.textContent).join(' ')),
  }));
  // Keep only this document's applied controls. A new document must not
  // restore a category alone when its autocomplete-off text was discarded.
  let query = '', selected = '';
  function update() {
    query = input.value;
    selected = category?.value || '';
    const terms = fold(query).split(/\s+/).filter(Boolean);
    if (category) {
      if (terms.length) category.autocomplete = 'off';
      else category.removeAttribute('autocomplete');
    }
    let count = 0;
    for (const item of rows) {
      const match = (!selected || selected === item.category) &&
        terms.every(term => item.text.includes(term));
      item.row.hidden = !match;
      if (match) count++;
    }
    list.hidden = count === 0;
    empty.hidden = count !== 0;
    reset.disabled = !query && !selected;
    status.textContent = count === 0 ? 'No matches' : count + ' of ' + rows.length;
  }
  input.addEventListener('input', e => { if (!e.isComposing) update(); });
  input.addEventListener('compositionend', update);
  category?.addEventListener('change', update);
  reset.addEventListener('click', () => {
    input.value = '';
    if (category) category.value = '';
    input.focus();
    update();
  });
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      input.value = query;
      if (category) category.value = selected;
    }
    update();
  });
  update();
  controls.hidden = false;
  reset.hidden = false;
})(document.currentScript.previousElementSibling);`;

// Match the displayed label, without the accent and case folding used by
// free-text search. Keep the published spelling in the visible row.
const categoryLabel = text => (text ?? '').normalize('NFC').trim().replace(/\s+/g, ' ');
export const listFilterCategories = items =>
  [...new Set(items.map(item => categoryLabel(item.category)).filter(Boolean))].sort((a,b) => a.localeCompare(b, 'en'));

// One host-specified section per page. Keep the complete list visible until
// the native controls and their listeners are ready. No data enters the script.
export function bnFilterableList({ heading, items, description }, {
  section, label, placeholder, nonce, introduction, empty, categories = listFilterCategories(items),
}) {
  const controls = items.length > 1;
  const picker = categories.length > 1;
  const id = 'filter-' + section;
  return html`<div data-bn="filterable-list">
    ${controls ? html`<search hidden aria-label="${heading}">
      ${bnField({
        type: 'search', variant: 'control', id, label, placeholder, maxlength: 120,
        autocomplete: 'off', autocorrect: 'off', autocapitalize: 'none', spellcheck: false,
      })}
      ${picker ? bnField({
        type: 'select', variant: 'control', id: id + '-category', label: 'Category',
        options: [{ value: '', label: 'All categories' }, ...categories],
      }) : ''}
    </search>` : ''}
    ${controls ? html`<div class="list-summary">
      <h2>${heading}</h2>
      <span role="status" aria-atomic="true">${items.length}</span>
      ${bnButton({ label: 'Clear filters', variant: 'quiet', attrs: { hidden: true } })}
    </div>
    <p data-empty hidden>${empty}</p>` : ''}
    ${bnGroupedList({ ariaLabel: heading, footer: introduction ? description : undefined, items: items.map(item => ({
      href: item.href, title: item.title,
      subtitle: html`<span data-category="${categoryLabel(item.category)}">${item.category}</span> · ${item.detail ?? item.place}
        <span class="list-description">${item.summary}</span>`,
      trailing: raw(iconReference('arrow', 16)),
    })) })}
  </div>${controls ? html`<script data-bn="list-filter" nonce="${nonce}">${raw(program)}</script>` : ''}`;
}

export const LIST_FILTER_CSS = `@layer components {
  [data-bn="filterable-list"]{overflow-wrap:anywhere;margin-block-start:var(--spacing-5)}
  [data-bn="filterable-list"] [hidden]{display:none}
  [data-bn="filterable-list"] search{display:grid;gap:var(--spacing-3);grid-template-columns:repeat(auto-fit,minmax(min(16rem,100%),1fr))}
  [data-bn="filterable-list"] .control{min-inline-size:0}
  [data-bn="filterable-list"] .control :is(input,select){min-inline-size:0;min-block-size:var(--size-target-min)}
  [data-bn="filterable-list"] .list-summary{display:flex;flex-wrap:wrap;align-items:center;gap:var(--spacing-2);min-block-size:var(--size-target-min);margin-block:var(--spacing-4) var(--spacing-2)}
  [data-bn="filterable-list"] h2{margin:0}
  [data-bn="filterable-list"] [role=status]{font:var(--font-footnote);color:var(--color-text-label-2)}
  [data-bn="filterable-list"] .quiet{margin:0;margin-inline-start:auto;background:none;border:0;padding-inline:var(--spacing-2);cursor:pointer}
  [data-bn="filterable-list"] .quiet:disabled{visibility:hidden}
  [data-bn="filterable-list"] .grouped-row{padding:0}
  [data-bn="filterable-list"] .grouped-link{color:var(--color-text-label);padding:var(--spacing-4)}
  [data-bn="filterable-list"] .grouped-link svg{flex:none;color:var(--color-text-label-2)}
  [data-bn="filterable-list"] .grouped-detail{line-height:1.45;margin-block-start:var(--spacing-1)}
  [data-bn="filterable-list"] [data-category]{color:var(--color-tint-strong);font-weight:var(--font-weight-semibold)}
  [data-bn="filterable-list"] .list-description{display:block;font:var(--font-subheadline);margin-block-start:var(--spacing-2)}
  [data-bn="filterable-list"] :is(a,button,input,select){scroll-margin-block-start:calc(var(--spacing-safe-top) + var(--spacing-20))}
  @media(max-width:48rem),(max-height:32rem){.nav-chrome{position:static}}
}
@layer states {
  /* The inset list clips its corners. Keep the entire ring inside the result. */
  [data-bn="filterable-list"] .grouped-link:focus-visible{outline-offset:-3px;border-radius:var(--size-radius-xl)}
}`;
