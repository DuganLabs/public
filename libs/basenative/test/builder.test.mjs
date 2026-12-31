import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PAGE_TEMPLATES,
  COMPOSITE_REGISTRY,
  validateSiteManifest,
  renderSitePage,
  compileSiteManifest,
} from '../src/index.js';

const EXPECTED_TEMPLATES = [
  'LandingPage',
  'LegalProsePage',
  'PasskeyAuthPage',
  'AdminConsolePage',
  'InteractiveAppPage',
];

const EXPECTED_COMPOSITES = [
  'article',
  'article-list',
  'hero',
  'lead-capture-form',
  'legal-document',
  'site-header',
  'site-footer',
  'consent-banner',
  'passkey-auth-card',
  'admin-table-toolbar',
  'game-board-shell',
  'pricing-grid',
  'service-list',
  'testimonial-strip',
  'faq-accordion',
  'contact-card',
  'points-grid',
  'status-indicator',
];

const FORBIDDEN_KEYS = [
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
];

const FORBIDDEN_STRINGS = [
  '<script>alert(1)</script>',
  '<style>body{display:none}</style>',
  'javascript:alert(1)',
  'Use #ff0000 for danger',
  'rgb(255, 0, 0)',
  'rgba(255, 0, 0, 0.5)',
  'hsl(120, 100%, 50%)',
  'hsla(120, 100%, 50%, 0.5)',
  'oklch(0.6 0.2 150)',
  'style="color:red"',
];

function validManifest(overrides = {}) {
  return {
    schemaVersion: 1,
    siteId: 'acme-studio',
    siteName: 'Acme Studio',
    lang: 'en',
    brand: {
      primary: '#1d4ed8',
      mark: 'acme',
      description: 'Acme Studio builds reliable, accessible web software for small teams.',
    },
    navigation: {
      header: [{ label: 'Pricing', href: '/pricing' }],
      footer: [{ label: 'Privacy', href: '/privacy' }],
    },
    pages: [
      {
        path: '/',
        template: 'LandingPage',
        meta: {
          title: 'Acme Studio — Home',
          description: 'Reliable web software for small teams.',
        },
        sections: [
          {
            id: 'hero-1',
            type: 'hero',
            props: {
              eyebrow: 'Now available',
              headline: 'Build faster with BaseNative',
              subheadline: 'Schema-driven composition with strict token discipline.',
              primaryCta: { label: 'Get started', href: '#signup' },
              visualItems: [{ title: 'Zero inline CSS', subtitle: 'Canonical tokens only' }],
            },
          },
          {
            id: 'points-1',
            type: 'points-grid',
            props: {
              heading: 'Highlights',
              items: [
                { number: '1', title: 'Deterministic', body: 'Byte-identical output for every build.' },
                { number: '2', title: 'Accessible', body: 'Landmark HTML and skip links built in.' },
              ],
            },
          },
        ],
      },
      {
        path: '/privacy',
        template: 'LegalProsePage',
        meta: { title: 'Privacy Policy — Acme Studio', noindex: true },
        sections: [
          {
            id: 'legal-1',
            type: 'legal-document',
            props: {
              title: 'Privacy Policy',
              updatedDate: '2026-12-19',
              intro: 'We collect only what is needed to respond to your request.',
              sections: [{ heading: 'Data collected', paragraphs: ['Email address only.'], items: ['No tracking cookies'] }],
            },
          },
        ],
      },
    ],
    ...overrides,
  };
}

test('exports PAGE_TEMPLATES and COMPOSITE_REGISTRY from src/index.js', () => {
  assert.equal(Object.isFrozen(PAGE_TEMPLATES), true);
  assert.deepEqual([...PAGE_TEMPLATES], EXPECTED_TEMPLATES);
  assert.equal(Object.isFrozen(COMPOSITE_REGISTRY), true);
  assert.deepEqual(Object.keys(COMPOSITE_REGISTRY).sort(), [...EXPECTED_COMPOSITES].sort());
});

test('all registered composites render safe escaped HTML without inline style= or script/style tags', () => {
  const ctx = { siteId: 'acme-studio', siteName: 'Acme Studio', runtimeHooks: {} };
  for (const id of EXPECTED_COMPOSITES) {
    const entry = COMPOSITE_REGISTRY[id];
    assert.equal(entry.id, id);
    assert.equal(typeof entry.description, 'string');
    assert.equal(typeof entry.render, 'function');
    const rendered = String(entry.render({}, ctx));
    assert.ok(rendered.length > 0, `composite ${id} rendered empty string`);
    assert.doesNotMatch(rendered, /\bstyle\s*=/i, `composite ${id} emitted inline style=`);
    assert.doesNotMatch(rendered, /<\s*(?:script|style)\b/i, `composite ${id} emitted script/style tag`);
    assert.doesNotMatch(rendered, /--bn-/, `composite ${id} emitted forbidden --bn-* token`);
  }
});

test('valid SiteManifest passes validateSiteManifest', () => {
  const res = validateSiteManifest(validManifest());
  assert.equal(res.valid, true);
  assert.deepEqual(res.errors, []);
});

test('marketing display names are escaped and do not rename the operator or protected screens', () => {
  const manifest = validManifest();
  manifest.brand.displayName = 'Example & Co';
  const home = renderSitePage(manifest, '/').html;
  assert.match(home, /Example &amp; Co/);
  assert.match(home, /© Acme Studio/);
  assert.doesNotMatch(renderSitePage(manifest, '/privacy').html, /Example &amp; Co/);
  manifest.pages[0].template = 'PasskeyAuthPage';
  assert.doesNotMatch(renderSitePage(manifest, '/').html, /Example &amp; Co/);
  for (const displayName of ['', 'x'.repeat(61), 'A\nB', 'A\u202eB', '<em>example</em>', ...FORBIDDEN_STRINGS]) {
    manifest.brand.displayName = displayName;
    assert.equal(validateSiteManifest(manifest).valid, false);
  }
});

test('rejects invalid schemaVersion, siteId, brand, template, section.type, and duplicate path', () => {
  assert.equal(validateSiteManifest(validManifest({ schemaVersion: 2 })).valid, false);
  assert.equal(validateSiteManifest(validManifest({ siteId: 'BAD_ID!' })).valid, false);
  assert.equal(validateSiteManifest(validManifest({ brand: { primary: 'not-hex' } })).valid, false);

  const badTemplate = validManifest();
  badTemplate.pages[0].template = 'UnknownTemplate';
  assert.equal(validateSiteManifest(badTemplate).valid, false);

  const badSection = validManifest();
  badSection.pages[0].sections[0].type = 'custom-html-blob';
  assert.equal(validateSiteManifest(badSection).valid, false);

  const dupPath = validManifest();
  dupPath.pages[1].path = '/';
  assert.equal(validateSiteManifest(dupPath).valid, false);
});

test('hard-rejects every forbidden prop key including nested objects and arrays', () => {
  for (const key of FORBIDDEN_KEYS) {
    const m1 = validManifest();
    m1.pages[0].sections[0].props[key] = 'x';
    const r1 = validateSiteManifest(m1);
    assert.equal(r1.valid, false, `expected rejection for top-level forbidden key "${key}"`);
    assert.ok(r1.errors.some((e) => e.includes(key)), `error should mention "${key}"`);

    const m2 = validManifest();
    m2.pages[0].sections[0].props.nested = { list: [{ [key]: 'x' }] };
    const r2 = validateSiteManifest(m2);
    assert.equal(r2.valid, false, `expected rejection for nested forbidden key "${key}"`);

    const m3 = validManifest();
    m3.navigation.header[0][key] = 'x';
    const r3 = validateSiteManifest(m3);
    assert.equal(r3.valid, false, `expected rejection for navigation forbidden key "${key}"`);
  }
});

test('hard-rejects every forbidden string payload in props, navigation, and meta', () => {
  for (const payload of FORBIDDEN_STRINGS) {
    const mProps = validManifest();
    mProps.pages[0].sections[0].props.headline = payload;
    assert.equal(validateSiteManifest(mProps).valid, false, `props should reject "${payload}"`);

    const mNav = validManifest();
    mNav.navigation.header[0].label = payload;
    assert.equal(validateSiteManifest(mNav).valid, false, `navigation should reject "${payload}"`);

    const mMeta = validManifest();
    mMeta.pages[0].meta.title = payload;
    assert.equal(validateSiteManifest(mMeta).valid, false, `meta should reject "${payload}"`);
  }
});

test('escapes XSS characters in headlines, descriptions, and list items', () => {
  const manifest = validManifest();
  manifest.pages[0].sections = [
    {
      id: 'h',
      type: 'hero',
      props: {
        headline: 'Safe <b>Title</b> & "Quotes"',
        subheadline: "It's <img src=x onerror=alert(1)>",
      },
    },
    {
      id: 'p',
      type: 'points-grid',
      props: {
        items: [{ title: 'Item <1>', body: 'A & B "C"' }],
      },
    },
  ];
  const out = renderSitePage(manifest, '/');
  assert.ok(out.html.includes('Safe &lt;b&gt;Title&lt;/b&gt; &amp; &quot;Quotes&quot;'));
  assert.ok(out.html.includes('It&#39;s &lt;img src=x onerror=alert(1)&gt;'));
  assert.ok(out.html.includes('Item &lt;1&gt;'));
  assert.ok(!out.html.includes('<img src=x'));
});

test('renders real SVG brand marks for registered domains and monogram fallback for unknown tenants', () => {
  for (const siteId of ['hipowerinc', 'basenative', 'duganlabs']) {
    const m = validManifest({
      siteId,
      siteName: `${siteId} Co`,
      brand: { primary: '#1d4ed8', mark: siteId, description: `${siteId} registered brand test manifest description.` },
    });
    m.pages[0].sections.push({ id: 'auth', type: 'passkey-auth-card', props: {} });
    const out = renderSitePage(m, '/');
    const svgMatches = out.html.match(/<span class="mark" aria-hidden="true"><svg /g) ?? [];
    assert.ok(svgMatches.length >= 2, `expected SVG marks in header and auth card for ${siteId}`);
  }

  const custom = validManifest({ siteId: 'custom-co', siteName: 'Xander Labs' });
  custom.pages[0].sections.push({ id: 'auth', type: 'passkey-auth-card', props: {} });
  const customOut = renderSitePage(custom, '/');
  assert.ok(customOut.html.includes('<span class="mark" aria-hidden="true">X</span>'));
  assert.ok(!customOut.html.includes('<span class="mark" aria-hidden="true"><svg '));

  const xss = validManifest({
    siteId: 'hipowerinc',
    siteName: 'Hi" onclick="alert(1)',
    brand: { primary: '#1d4ed8', mark: 'hipowerinc', description: 'HiPowerInc test manifest description for XSS check.' },
  });
  const xssOut = renderSitePage(xss, '/');
  assert.ok(xssOut.html.includes('aria-label="Hi&quot; onclick=&quot;alert(1) logo"'));
  assert.ok(!xssOut.html.includes('" onclick="alert(1)'));
});

test('renderSitePage is deterministic, injects runtimeHooks, and emits zero --bn-* or inline style=', () => {
  const manifest = validManifest({ consent: { title: 'Privacy choices' } });
  manifest.pages[0].sections.push({
    id: 'form-1',
    type: 'lead-capture-form',
    props: {
      heading: 'Join waitlist',
      submitLabel: 'Notify me',
      emailPlaceholder: 'you@company.com',
      signin: { label: 'Sign in', href: 'https://private.acme-studio.example/' },
    },
  });
  const hooks = {
    leadFormAction: '/api/v1/lead',
    turnstileSiteKey: '0x4AAAAAA_TEST_KEY',
    onPrivacySettingsHref: '/privacy#settings',
    ownerLoginHref: '/owner/login',
    legalDocs: [{ label: 'Terms', href: '/terms' }],
    headerLinks: [{ label: 'About', href: '/about' }],
  };
  const a = renderSitePage(manifest, '/', hooks);
  const b = renderSitePage(manifest, '/', hooks);
  assert.equal(a.html, b.html);
  assert.equal(a.etag, b.etag);
  assert.match(a.etag, /^"[0-9a-f]{16}"$/);
  assert.equal(a.headers['content-type'], 'text/html; charset=utf-8');
  assert.equal(a.headers.etag, a.etag);
  assert.doesNotMatch(a.html, /--bn-/);
  assert.doesNotMatch(a.css, /--bn-/);
  assert.doesNotMatch(a.html, /\bstyle\s*=/i);
  assert.ok(a.html.includes('action="/api/v1/lead"'));
  assert.match(a.html, /<form[^>]*\bid="lead"[^>]*\bdata-sitekey="0x4AAAAAA_TEST_KEY"/);
  assert.ok(a.html.includes('data-turnstile-sitekey="0x4AAAAAA_TEST_KEY"'));
  assert.ok(a.html.includes('placeholder="you@company.com"'));
  assert.ok(a.html.includes('>Notify me</button>'));
  assert.ok(a.html.includes('<p class="signin"><a href="https://private.acme-studio.example/">Sign in</a></p>'));
  assert.ok(a.html.includes('href="/privacy#settings"'));
  assert.ok(a.html.includes('href="/owner/login"'));
  assert.ok(a.html.includes('href="/terms"'));
  assert.ok(a.html.includes('href="/about"'));
  assert.ok(a.html.includes('<a class="skip" href="#main">Skip to content</a>'));
  assert.ok(a.html.includes('<main id="main" tabindex="-1" data-template="LandingPage">'));
});

test('renderSitePage throws for invalid manifest or unknown pagePath', () => {
  assert.throws(() => renderSitePage({}, '/'), /Invalid SiteManifest/);
  assert.throws(() => renderSitePage(validManifest(), '/missing'), /Page not found/);
});

test('compileSiteManifest compiles multi-page manifest deterministically', () => {
  const m = validManifest();
  const c1 = compileSiteManifest(m);
  const c2 = compileSiteManifest(m);
  assert.equal(c1.siteId, 'acme-studio');
  assert.equal(c1.schemaVersion, 1);
  assert.equal(c1.etag, c2.etag);
  assert.match(c1.etag, /^"[0-9a-f]{16}"$/);
  assert.deepEqual(Object.keys(c1.pages).sort(), ['/', '/privacy']);
  assert.equal(c1.pages['/'].html, c2.pages['/'].html);
  assert.equal(c1.pages['/privacy'].html, c2.pages['/privacy'].html);
  assert.ok(c1.pages['/privacy'].html.includes('<meta name="robots" content="noindex">'));
  assert.doesNotMatch(c1.css, /--bn-/);
});

test('BASE_CSS keeps inline .field submit button sized to content without crushing the email input', () => {
  const out = renderSitePage(validManifest(), '/');
  assert.ok(!out.css.includes('.lf .btn{width:100%}'), 'descendant .lf .btn rule crushes inline .field inputs');
  assert.ok(out.css.includes('.lf>.btn{width:100%}'), 'direct-child .lf>.btn stays full-width');
  assert.ok(out.css.includes('.field .btn{width:auto;flex:none}'), 'inline .field .btn must not flex-grow or take 100% width');
  assert.ok(out.css.includes('repeat(auto-fit,minmax(260px,1fr))'), '.points grid should balance 2-card and 3-card layouts');
});

test('ownerFooterHref renders Owner sign in only inside site-footer and omits it when unset', () => {
  const manifest = validManifest();
  const withFooter = renderSitePage(manifest, '/', {
    legalDocs: [{ label: 'Privacy', href: '/privacy' }],
    ownerFooterHref: 'https://private.acme-studio.example/',
  });
  const headerMatch = withFooter.html.match(/<header[\s\S]*?<\/header>/);
  const footerMatch = withFooter.html.match(/<footer class="foot"[\s\S]*?<\/footer>/);
  assert.ok(headerMatch, 'expected <header> element');
  assert.ok(footerMatch, 'expected <footer class="foot"> element');
  assert.ok(!headerMatch[0].includes('Owner sign in'), 'Owner sign in must not appear in header');
  assert.ok(
    footerMatch[0].includes('<a href="https://private.acme-studio.example/">Owner sign in</a>'),
    'expected Owner sign in link in footer',
  );

  const withoutFooter = renderSitePage(manifest, '/', {
    legalDocs: [{ label: 'Privacy', href: '/privacy' }],
  });
  assert.ok(!withoutFooter.html.includes('Owner sign in'), 'omitting ownerFooterHref must leave footer unchanged');
});
