import test from 'node:test';
import assert from 'node:assert/strict';
import { bnIdentityIllustration, IDENTITY_CSS } from '../src/identity-art.js';
import { MARK_KEYS } from '../src/marks/index.js';
import { renderSitePage } from '../src/builder.js';

function fixture(mark, siteId = mark) {
  return {
    schemaVersion: 1, siteId, siteName: siteId, lang: 'en',
    brand: { mark, primary: '#0b6b45', description: 'Synthetic site for a closed identity illustration.' },
    navigation: { header: [], footer: [] },
    pages: [
      { path: '/', template: 'LandingPage', meta: { title: siteId }, sections: [
        { id: 'intro', type: 'hero', props: { headline: 'A useful introduction', subheadline: 'One human-readable benefit.' } },
        { id: 'points', type: 'points-grid', props: { heading: 'Benefits', items: [{ title: 'Local', body: 'A simple example.' }] } },
        { id: 'signup', type: 'lead-capture-form', props: { heading: 'Join the waitlist', formId: 'signup' } },
      ] },
      { path: '/privacy', template: 'LegalProsePage', meta: { title: 'Privacy' }, sections: [
        { id: 'privacy', type: 'legal-document', props: { title: 'Privacy', sections: [{ heading: 'Data', paragraphs: ['No private data in this synthetic specimen.'] }] } },
      ] },
    ],
  };
}

const art = mark => bnIdentityIllustration(mark)?.s;

test('all eleven authored identity illustrations are distinct closed decorative SVGs', () => {
  const seen = new Set();
  for (const mark of MARK_KEYS) {
    const svg = art(mark);
    assert.match(svg, /^<svg class="identity-illustration" viewBox="0 0 440 360"/);
    assert.match(svg, /aria-hidden="true" focusable="false"/);
    assert.doesNotMatch(svg, /<\/?(?:text|script|foreignObject|image|use)\b|\bhref=|\bon\w+=|url\(/i);
    assert.ok(!seen.has(svg), mark);
    seen.add(svg);
  }
  assert.equal(seen.size, 11);
  for (const mark of [undefined, null, {}, '__proto__', 'constructor', 'unknown', 'x<script>']) assert.equal(bnIdentityIllustration(mark), null);
});

test('only explicit first-party opt-in renders the authored stage; copy, action and accessible reading order are retained', () => {
  for (const mark of MARK_KEYS) {
    const manifest = fixture(mark);
    const plain = renderSitePage(manifest, '/');
    assert.doesNotMatch(plain.html, /class="wrap identity-stage"/);
    assert.ok(!plain.css.includes(IDENTITY_CSS));
    const result = renderSitePage(manifest, '/', { identityIllustration: true });
    assert.match(result.html, /class="wrap identity-stage"/);
    assert.ok(result.css.includes(IDENTITY_CSS));
    assert.ok(result.html.includes(art(mark)));
    assert.equal((result.html.match(/<form\b/g) ?? []).length, 1);
    assert.match(result.html, /action="\/api\/lead"/);
    assert.ok(result.html.indexOf('A useful introduction') < result.html.indexOf('Join the waitlist'));
    assert.ok(result.html.indexOf('Join the waitlist') < result.html.indexOf('<svg class="identity-illustration"'));
    assert.match(result.html, /One human-readable benefit/);
    assert.match(result.html, /Benefits/);
    assert.doesNotMatch(renderSitePage(manifest, '/privacy', { identityIllustration: true }).html, /class="wrap identity-stage"/);
  }
});

test('tenant-defined or nonstandard composition cannot replace supplied art or enable the identity stage', () => {
  const denied = (manifest, hooks) => assert.doesNotMatch(renderSitePage(manifest, '/', hooks).html, /class="wrap identity-stage"/);
  denied(fixture('unknown'), { identityIllustration: true });
  denied(fixture('greenput', 'acme'), { identityIllustration: true });
  denied(fixture('greenput'), { identityIllustration: 'true' });
  denied(fixture('greenput'), { identityIllustration: true, showcase: {} });
  const custom = fixture('greenput');custom.pages[0].sections[0].props.visualItems = [{ title: 'Own artwork', subtitle: 'Keep this' }];
  denied(custom, { identityIllustration: true });
  const extra = fixture('greenput');extra.pages[0].sections.pop();
  denied(extra, { identityIllustration: true });
});
