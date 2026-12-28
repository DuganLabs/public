import test from 'node:test';
import assert from 'node:assert/strict';
import { bnAccordion } from '../src/accordion.js';
import { html } from '../src/escape.js';

const content = html`<p>Reviewed content</p>`;

test('standalone native disclosure preserves default variant and one shared down icon', () => {
  const markup = String(bnAccordion({ summary: 'Review', content, id: 'review' }));
  assert.match(markup, /^<details data-bn="accordion" data-variant="default" id="review"><summary>Review<svg/);
  assert.equal((markup.match(/<use href="#bn-icon-down"/g) || []).length, 1);
  assert.match(markup, /<\/summary><p>Reviewed content<\/p><\/details>$/);
});

test('grouped native accordion items retain their hooks, optional name, and open state', () => {
  const markup = String(bnAccordion({ kind: 'accordion-item', name: 'category', id: 'first', open: true, summary: '<Review>', content }));
  assert.match(markup, /^<details data-bn="accordion-item" name="category" id="first" open><summary data-bn="accordion-header">&lt;Review&gt;<svg/);
  assert.match(markup, /<\/summary><div data-bn="accordion-content"><p>Reviewed content<\/p><\/div><\/details>$/);
  const multiple = String(bnAccordion({ kind: 'accordion-item', summary: 'Second', content }));
  assert.doesNotMatch(multiple, /<details[^>]*(?: name=| open)/);
});
