import assert from 'node:assert/strict';
import test from 'node:test';
import { builderCatalog, builderReference, COMPOSITE_REGISTRY, validateSiteManifest, renderSitePage } from '../src/index.js';
import { playground, sectionExample, usage } from '../src/catalog-examples.js';
import { iconReference as icon } from '../src/icon-reference.js';
import { esc } from '../src/escape.js';

const site = { siteId: 'example', schemaVersion: 1, siteName: 'Example', brand: {
  mark: 'example', primary: '#003366', description: 'A synthetic example publication.',
} };

test('the button tutorial keeps the package directory when its factory is unavailable', () => {
  for (const factories of [[], [{ slug: 'input' }]]) {
    const page = builderCatalog({ manifest: site, nonce: 'test', packageGuide: 'components', factories });
    assert.ok(page.includes('href="/packages"') && page.includes('id="guide-js"'));
    assert.ok(!page.includes('href="/components/button"'));
  }
});

test('workspace controls and fragment destinations are documented consistently', () => {
  const reference = builderReference();
  const catalog = builderCatalog({ manifest: site, nonce: 'test' });
  const patterns = reference.split('## Workspace controls\n')[1].trim().split('\n');
  assert.ok(patterns.length >= 3);
  for (const row of patterns) {
    const [, name, helper, detail] = row.match(/^- (.*?) \((bn\w+)\)\. (.*)$/);
    assert.ok(catalog.includes('<summary>' + esc(name) + icon('down') + '</summary><p><code>' + helper + '</code></p><p>' + esc(detail) + '</p>'));
  }
  for (const id of ['catalog', 'workspace-controls', 'example', 'tutorial']) {
    assert.equal(catalog.split('id="' + id + '"').length, 2);
    assert.ok(catalog.includes('<h2 id="' + id + '" tabindex="-1">'));
  }
  assert.doesNotMatch(catalog, /<script|method="post"|name="token"|name="generation"/);
});

test('every documented section is registered, valid and renderable by the workspace kit', () => {
  const reference = builderReference();
  const catalog = builderCatalog({ manifest: site, nonce: 'test' });
  const examples = [...reference.matchAll(/### ([\w-]+)\n\[Open the example\]\(([^)]+)\)\n[^\n]+\n[^\n]+\n```json\n([\s\S]*?)\n```/g)];
  const names = Object.keys(COMPOSITE_REGISTRY);
  assert.deepEqual(examples.map(([, name]) => name), names);
  assert.ok(names.every(name => Object.hasOwn(usage, name)));
  const ids = [...catalog.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [, type, link, json] of examples) {
    const sample = JSON.parse(json);
    const target = 'section-' + type;
    assert.equal(link, 'https://docs.basenative.com/#' + target);
    assert.ok(catalog.includes('href="#' + target + '"'), type);
    const entry = catalog.split('<p id="' + target + '" tabindex="-1">')[1].split('</div></details>')[0];
    assert.ok(entry.includes('<pre><code>' + esc(json) + '</code></pre>'), type);
    if (type === 'article-list') {
      // A copied recipe belongs to the developer's site, not the docs origin.
      const link = sample.props.items[0].href;
      assert.equal(link, 'https://docs.basenative.com/#tutorial');
      assert.ok(reference.includes('[Build a page](' + link + ')'));
      assert.match(usage[type], /Replace .*href.*your own article URL/);
      assert.ok(reference.includes(usage[type]) && entry.includes(esc(usage[type])));
    }
    const field = entry.match(/<textarea([^>]*)>([\s\S]*?)<\/textarea>/);
    assert.equal(field[2], esc(json));
    assert.match(field[1], /\breadonly\b/);
    assert.doesNotMatch(field[1], /\b(?:form|name|disabled|tabindex)=/);
    assert.ok(field[1].includes('aria-describedby="copy-help-' + type + '"'));

    // Use the actual documented JSON intact. Moving props out of a section
    // in this test used to hide an extra header or footer in copied examples.
    const shell = type === 'site-header' || type === 'site-footer';
    if (shell) assert.deepEqual(Object.keys(sample), [type.slice(5)]);
    else assert.equal(sample.type, type);
    const page = { path: '/', template: 'LandingPage', meta: { title: 'Example' }, sections: shell ? [] : [sample] };
    const manifest = { ...site, pages: [page], ...(shell ? sample : {}) };
    assert.deepEqual(validateSiteManifest(manifest).errors, [], type);
    const result = renderSitePage(manifest);
    const fragment = COMPOSITE_REGISTRY[type].render(sectionExample(type).props, site);
    assert.ok(result.html.includes(String(fragment)), type);
    if (shell) {
      assert.equal(result.html.match(/<header\b/g).length, 1);
      assert.equal(result.html.match(/<footer\b/g).length, 1);
      assert.doesNotMatch(result.html.match(/<main\b[\s\S]*?<\/main>/)[0], /<header\b|<footer\b/);
    }
  }
});

test('each playground preset uses matching JSON and the real renderer without live actions', () => {
  const render = (example, variant) => builderCatalog({
    manifest: site, nonce: 'test', interactive: true, example, variant,
  });
  for (const [name, presets] of Object.entries(playground)) {
    const results = new Set();
    for (const { key } of presets) {
      const sample = sectionExample(name, key);
      const output = render(name, key);
      const preview = String(COMPOSITE_REGISTRY[name].render(sample.props));
      assert.ok(output.includes(preview), name + ' ' + key);
      const json = esc(JSON.stringify(sample, null, 2));
      assert.ok(output.includes('<pre><code>' + json + '</code></pre>'));
      // The selectable copy is the exact same recipe, never a form input
      // or a field that can turn an edited value into a live preview.
      const [field] = output.matchAll(/<textarea([^>]*)>([\s\S]*?)<\/textarea>/g);
      assert.equal(field[2], json);
      assert.match(field[1], /id="section-json"/);
      assert.match(field[1], /\breadonly\b/);
      assert.match(field[1], /aria-describedby="copy-help"/);
      assert.doesNotMatch(field[1], /\b(?:form|name|disabled|tabindex)=?/);
      assert.ok(output.includes('<label for="section-json">Read-only section JSON</label>'));
      assert.ok(output.includes('<details data-bn="accordion" data-variant="default"><summary>Select JSON for copying' + icon('down') + '</summary>'));
      assert.ok(output.includes('<h2 id="options" tabindex="-1">'));
      assert.ok(output.includes('href="#options"'));
      assert.doesNotMatch(output.match(/<form\b[\s\S]*?<\/form>/)[0], /textarea|section-json/);
      assert.doesNotMatch(output, /<script|<iframe|method="post"|id="lead"|data-passkey|data-consent|data-sitekey/i);
      results.add(preview);
    }
    assert.equal(results.size, presets.length, 'each ' + name + ' preset changes the output');
  }
  assert.match(render('status-indicator', 'failed'), /role="alert" aria-live="assertive"/);
  if (Object.hasOwn(COMPOSITE_REGISTRY, 'article-list')) assert.match(render('article-list', 'dated'), /<time datetime="2099-01-25">/);
  assert.match(render('admin-table-toolbar', 'empty'), /<tbody><\/tbody>/);
  assert.equal(render('constructor'), null);
  assert.equal(render('lead-capture-form'), null);
  assert.equal(render('faq-accordion', 'failed'), null);
});
test('the inert component directory and exact factory reference share one supplied catalog record', () => {
  const factories = [{ slug: 'button', title: 'Button', root:'button', group:'Actions',
    summary: 'Submit or navigate from a labeled native control.', usage:"create({ label: 'Continue' })",
    variants:['default'], inputs:[{name:'label',type:'string',optional:false}] }];
  const text=builderReference(factories);
  const index=builderCatalog({manifest:site,nonce:'test',factories,component:''});
  const detail=builderCatalog({manifest:site,nonce:'test',factories,component:'button'});
  assert.match(index,/href="\/components\/button"/);
  assert.match(text,/https:\/\/docs\.basenative\.com\/components\/button/);
  assert.match(detail,/Read-only Button JavaScript/);
  assert.match(detail,/Inputs and variants/);
  assert.match(detail,/Registered root element <code>&lt;button&gt;/);
  assert.doesNotMatch(detail,/<script|<iframe|method="post"/);
  assert.equal(builderCatalog({manifest:site,nonce:'test',factories,component:'unregistered'}),null);
});
