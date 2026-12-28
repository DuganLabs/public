import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { bnAccordion, bnField, bnFooter, html } from '@duganlabs/basenative';
import { join, relative } from 'node:path';

const root = fileURLToPath(new URL('../../../', import.meta.url));
function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const child = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(child);
    else if (/\.(js|mjs|ts)$/.test(entry.name)) yield child;
  }
}

test('tenant server product routes use shared BaseNative select and disclosure rendering', () => {
  const offenders = [];
  const renderers = {
    select: 'libs/basenative/src/components.js',
    details: 'libs/basenative/src/accordion.js',
    summary: 'libs/basenative/src/accordion.js',
  };
  for (const folder of ['services/tenant-site/src', 'libs/greenput/src', 'libs/pm/src', 'libs/basenative/src']) {
    for (const file of walk(join(root, folder))) {
      const source = readFileSync(file, 'utf8');
      const path = relative(root, file).replaceAll('\\', '/');
      for (const [, tag] of source.matchAll(/<(select|details|summary)(?=[\s>$])/gi)) {
        if (renderers[tag.toLowerCase()] !== path) offenders.push(path + ' <' + tag + '>');
      }
    }
  }
  assert.deepEqual(offenders, [], 'Use the BaseNative field or accordion renderer rather than raw product markup');
});

test('accordion, select and footer preserve keyboard semantics without redundant stops', () => {
  const panel = String(bnAccordion({ summary: 'History <1>', content:html`<p>${'A & B'}</p>`, open:true }));
  assert.match(panel, /<details data-bn="accordion" data-variant="default" open><summary>History &lt;1&gt;<svg [^>]+><use href="#bn-icon-down"\/><\/svg><\/summary><p>A &amp; B<\/p>/);
  const field = String(bnField({ type:'select', id:'audience', label:'Audience', name:'audience',
    value:'members', options:['public','members'], required:true }));
  assert.match(field, /<label for="audience">Audience<\/label>/);
  assert.match(field, /data-bn="select" data-variant="native"><select [^>]*required/);
  assert.match(field, /<option value="members" selected>members<\/option><\/select><svg aria-hidden="true"/);
  const footer = String(bnFooter({ copyright:'Workspace', appearance:true }));
  assert.match(footer, /<footer .*Workspace[\s\S]*<fieldset data-bn="appearance"[\s\S]*<\/footer>/);
  assert.doesNotMatch(panel+field+footer, /tabindex=|autofocus|\sstyle="/);
});

test('list boxes do not receive a single-choice picker arrow', () => {
  for (const attrs of [{ multiple: true }, { multiple: '' }, { size: 3 }]) {
    const html = String(bnField({ type: 'select', id: 'list', name: 'list', label: 'List', attrs, options: ['One', 'Two'] }));
    assert.match(html, /<select /);
    assert.doesNotMatch(html, /bn-icon-down|data-bn="select"/);
  }
});
