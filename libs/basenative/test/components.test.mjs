// Unit tests for E18 / F17 BaseNative component primitives and iOS-foundation visual redesign.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  bnNavbar,
  bnHero,
  bnCard,
  bnGroupedList,
  bnButton,
  bnBadge,
  bnField,
  bnAlert,
  bnSheet,
  bnFooter,
  bnSection,
  bnStatGrid,
} from '../src/components.js';
import * as root from '../src/index.js';
import { CSS } from '../src/styles.js';
import { html, raw } from '../src/escape.js';

const EXPECTED_EXPORTS = [
  'bnNavbar',
  'bnHero',
  'bnCard',
  'bnGroupedList',
  'bnButton',
  'bnBadge',
  'bnField',
  'bnAlert',
  'bnSheet',
  'bnFooter',
  'bnSection',
  'bnStatGrid',
];

const readSrc = (name) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');

test('all 12 component primitives are exported from components.js and re-exported from index.js', () => {
  for (const name of EXPECTED_EXPORTS) {
    assert.equal(typeof root[name], 'function', `${name} re-exported from src/index.js`);
  }
});

test('bnButton renders semantic button/anchor with data-bn, variants, safe href, and escapes XSS', () => {
  const primary = String(bnButton({ label: 'Save & <Go>', type: 'submit', variant: 'primary' }));
  assert.match(primary, /^<button /);
  assert.match(primary, /data-bn="button" data-variant="primary"/);
  assert.match(primary, /type="submit"/);
  assert.ok(primary.includes('Save &amp; &lt;Go&gt;'));

  const link = String(bnButton({ href: 'https://example.com', label: 'Open', variant: 'ghost', rel: 'noopener' }));
  assert.match(link, /^<a /);
  assert.match(link, /href="https:\/\/example\.com"/);
  assert.match(link, /data-bn="button" data-variant="ghost"/);

  const badHref = String(bnButton({ href: 'javascript:alert(1)', label: 'Trap' }));
  assert.ok(badHref.includes('href="#"'));
  assert.doesNotMatch(badHref, /javascript:/i);

  const destructive = String(bnButton({ label: 'Delete', variant: 'glass', destructive: true, size: 'small', attrs: { style: 'color:red', class: 'evil', 'data-action': 'rm' } }));
  assert.match(destructive, /data-destructive="true"/);
  assert.match(destructive, /data-size="small"/);
  assert.match(destructive, /data-action="rm"/);
  assert.doesNotMatch(destructive, /\bstyle=/i);
  assert.doesNotMatch(destructive, /\bevil\b/);
});

test('bnBadge renders tint, eyebrow, attrib, platform, src, and num variants safely', () => {
  const tint = String(bnBadge({ label: 'Live <v2>' }));
  assert.match(tint, /data-bn="badge" data-variant="tint"/);
  assert.ok(tint.includes('Live &lt;v2&gt;'));

  const eyebrow = String(bnBadge({ label: 'Beta', variant: 'eyebrow', dot: true }));
  assert.match(eyebrow, /^<p class="eyebrow" data-bn="badge" data-variant="eyebrow"><span class="dot"/);

  const attrib = String(bnBadge({ text: 'Built on X, Grown on Y', links: { X: 'https://x.example', Y: 'https://y.example' }, variant: 'attrib' }));
  assert.match(attrib, /^<small class="attrib" data-bn="badge" data-variant="attrib">Built on <a href="https:\/\/x\.example">X<\/a>, Grown on <a href="https:\/\/y\.example">Y<\/a><\/small>$/);

  const plat = String(bnBadge({ label: 'BaseNative', variant: 'platform', icon: raw('<svg aria-hidden="true"></svg>') }));
  assert.match(plat, /class="attrib gp-badge" data-bn="badge" data-variant="platform"/);

  assert.match(String(bnBadge({ label: 'src', variant: 'src' })), /class="src" data-bn="badge" data-variant="src"/);
  assert.match(String(bnBadge({ label: '1', variant: 'num', ariaHidden: true })), /class="num" data-bn="badge" data-variant="num" aria-hidden="true"/);
});

test('bnField renders input, select, textarea, checkbox, switch, hidden, and inline action field', () => {
  const input = String(bnField({ id: 'em', name: 'email', type: 'email', label: 'Email', required: true, ariaInvalid: true, placeholder: 'you@example.com' }));
  assert.match(input, /data-bn="field" data-variant="field"/);
  assert.match(input, /aria-invalid="true"/);
  assert.match(input, /<label for="em">Email<\/label>/);

  const inline = String(bnField({ id: 'e2', name: 'email', type: 'email', label: 'Email', srOnlyLabel: true, actionButton: bnButton({ type: 'submit', label: 'Join' }) }));
  assert.match(inline, /class="field" data-bn="field"/);
  assert.match(inline, /class="sr-only"/);
  assert.match(inline, /data-bn="button"/);

  const sel = String(bnField({ id: 'svc', name: 'service', type: 'select', label: 'Service', value: 'b', options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B <2>' }] }));
  assert.match(sel, /<select id="svc"/);
  assert.match(sel, /<option value="b" selected>B &lt;2&gt;<\/option>/);

  const ta = String(bnField({ id: 'msg', name: 'msg', label: 'Notes', multiline: true, rows: 3, value: '<script>' }));
  assert.match(ta, /<textarea id="msg"/);
  assert.ok(ta.includes('&lt;script&gt;'));

  const sw = String(bnField({ id: 'notif', name: 'notif', type: 'switch', label: 'Alerts', checked: true }));
  assert.match(sw, /role="switch"/);
  assert.match(sw, /checked/);
  assert.match(sw, /data-bn="checkbox" data-variant="switch"/);

  const hid = String(bnField({ type: 'hidden', name: 'v', value: '1' }));
  assert.equal(hid, '<input type="hidden" name="v" value="1">');
});

test('bnField applies native constraints to the corresponding input types', () => {
  const number = String(bnField({ type: 'number', min: 0, max: 4, step: 0.5, pattern: 'x', maxlength: 5 }));
  assert.match(number, /min="0" max="4" step="0.5"/);
  assert.doesNotMatch(number, /pattern=|maxlength=/);
  const date = String(bnField({ type: 'date', min: '2027-01-01', max: '2027-12-31' }));
  assert.match(date, /min="2027-01-01" max="2027-12-31"/);
  const text = String(bnField({ pattern: '[A-Z]{2}', minlength: 2, maxlength: 2, min: 1, max: 3, step: 1 }));
  assert.match(text, /pattern="\[A-Z\]\{2\}".*minlength="2" maxlength="2"/);
  assert.doesNotMatch(text, /\s(?:min|max|step)=/);
  const note = String(bnField({ multiline: true, minlength: 2, maxlength: 10, pattern: 'x' }));
  assert.match(note, /<textarea minlength="2" maxlength="10">/);
  assert.doesNotMatch(note, /pattern=/);
  const phone = String(bnField({ type: 'tel', phoneFormat: 'US' }));
  assert.match(phone, /inputmode="tel" autocomplete="tel" data-bn-phone="US"/);
  assert.doesNotMatch(phone, /maxlength=/);
  assert.doesNotMatch(String(bnField({ type: 'tel' })), /data-bn-phone/);
});

test('bnNavbar renders Liquid Glass header with brand mark, pill, and links', () => {
  const nav = String(bnNavbar({
    brandHref: '/',
    brandMark: raw('<span class="mark">B</span>'),
    brandName: 'BaseNative <App>',
    brandPill: 'Private',
    links: [{ href: '/login', label: 'Log in' }],
  }));
  assert.match(nav, /^<header class="nav-chrome" data-bn="navbar" data-variant="glass">/);
  assert.ok(nav.includes('BaseNative &lt;App&gt;'));
  assert.match(nav, /data-bn="badge"/);
  assert.match(nav, /data-bn="button"/);
});

test('bnHero renders solo and split variants with eyebrow and visual slot', () => {
  const solo = String(bnHero({ id: 'h', eyebrow: 'New', title: 'Hello <World>', subtitle: 'Sub' }));
  assert.match(solo, /class="hero solo" data-bn="hero" data-variant="solo"/);
  assert.ok(solo.includes('Hello &lt;World&gt;'));
  assert.match(solo, /data-bn="badge" data-variant="eyebrow"/);

  const split = String(bnHero({ id: 'h2', title: 'Split', visual: html`<aside>Preview</aside>` }));
  assert.match(split, /class="hero" data-bn="hero" data-variant="split"/);
});

test('bnCard renders default, auth, point, hub, panel, and widget variants', () => {
  assert.match(String(bnCard({ title: 'T', subtitle: 'S' })), /data-bn="card" data-variant="default"/);
  assert.match(String(bnCard({ variant: 'auth', title: 'Sign in' })), /class="card auth" data-bn="card" data-variant="auth"/);
  assert.match(String(bnCard({ variant: 'point', title: 'Fast', body: 'Very' })), /^<article class="point" data-bn="card" data-variant="point">/);
  assert.match(String(bnCard({ variant: 'panel', content: html`<p>p</p>` })), /class="panel" data-bn="card" data-variant="panel"/);
  const hub = String(bnCard({ variant: 'hub', href: '/leads', title: 'Leads', subtitle: '4 total' }));
  assert.match(hub, /^<a class="hubcard" href="\/leads" data-bn="card" data-variant="hub">/);
});

test('bnGroupedList renders inset-grouped ul with data-bn list rows and swipe flag', () => {
  const list = String(bnGroupedList({
    heading: 'Settings',
    footer: 'Changes save automatically.',
    items: [
      { title: 'Notifications', subtitle: 'On', href: '/notif' },
      { title: 'Archive', badge: '2', swipe: true },
    ],
  }));
  assert.match(list, /data-bn="grouped-list" data-variant="inset"/);
  assert.match(list, /<ul data-grouped="true">/);
  assert.match(list, /data-bn="list-row"/);
  assert.match(list, /data-swipe="true"/);
});

test('bnAlert renders inline status banner and modal alertdialog', () => {
  const banner = String(bnAlert({ tone: 'ok', title: 'Saved', message: 'All set.' }));
  assert.match(banner, /data-bn="alert" data-variant="ok" role="status" aria-live="polite"/);

  const err = String(bnAlert({ tone: 'danger', title: 'Error', message: 'Bad <input>' }));
  assert.match(err, /role="alert" aria-live="assertive"/);
  assert.ok(err.includes('Bad &lt;input&gt;'));

  const dlg = String(bnAlert({ id: 'a1', modal: true, title: 'Confirm', message: 'Sure?', present: 'inline', actions: [{ label: 'Cancel', role: 'cancel' }, { label: 'Delete', role: 'destructive' }] }));
  assert.match(dlg, /^<dialog id="a1" class="bn-alert-dialog" data-bn="alert" data-variant="info" role="alertdialog" aria-labelledby="a1-title" data-present="inline">/);
  assert.match(dlg, /data-role="destructive"/);
});

test('bnSheet renders native bottom sheet dialog with grabber and actions', () => {
  const sheet = String(bnSheet({ id: 's1', title: 'Options', subtitle: 'Pick one', open: true, actions: [{ label: 'Done', variant: 'primary' }] }));
  assert.match(sheet, /^<dialog id="s1" class="bn-sheet" data-bn="sheet" data-variant="bottom" open aria-label="Options">/);
  assert.match(sheet, /class="sheet-grabber"/);
  assert.match(sheet, /data-bn="button"/);
});

test('bnFooter, bnSection, and bnStatGrid render semantic containers with data-bn markers', () => {
  const foot = String(bnFooter({ copyright: '© 2026 Test', links: [{ href: '/privacy', label: 'Privacy' }] }));
  assert.match(foot, /^<footer class="foot" data-bn="site-footer" data-variant="default">/);
  assert.match(foot, /<a href="\/privacy">Privacy<\/a>/);

  const sec = String(bnSection({ variant: 'prose', heading: 'Legal', headingLevel: 1, content: html`<p>Hi</p>` }));
  assert.match(sec, /^<article class="wrap prose" data-bn="section" data-variant="prose"><h1>Legal<\/h1><p>Hi<\/p><\/article>$/);

  const stats = String(bnStatGrid({ stats: [{ label: 'Total', value: 42 }, { label: 'Today', value: 3, detail: '+5%' }] }));
  assert.match(stats, /^<dl class="stats" data-bn="stat-grid" data-variant="default"/);
  assert.match(stats, /data-bn="stat"/);
  assert.ok(stats.includes('<dd>42</dd>'));
});

test('zero --bn-* tokens across components, styles, render, builder, and shell; zero hardcoded hex colors in components.js and styles.js', () => {
  for (const file of ['components.js', 'styles.js', 'render.js', 'builder.js', 'shell.js']) {
    const src = readSrc(file);
    assert.doesNotMatch(src, /--bn-/, `${file} must not contain retired --bn-* tokens`);
  }
  const componentsSrc = readSrc('components.js');
  const stripLegacyAliases = (s) =>
    s
      // Inline styles omit comments. Only exempt the legacy declarations.
      .replace(/--bg:#[0-9a-f]{6};--surface:#[0-9a-f]{6};[^{}]*?--shadow:[^;{}]+;/, '')
      .replace(/@media \(prefers-color-scheme:dark\)\{:root\{--bg:[^}]+\}\}/g, '');
  const stylesSrc = stripLegacyAliases(readSrc('styles.js'));
  const cssWithoutLegacy = stripLegacyAliases(CSS);
  assert.doesNotMatch(componentsSrc, /#[0-9a-fA-F]{3,8}\b/, 'components.js must not contain hardcoded hex colors');
  assert.doesNotMatch(stylesSrc, /#[0-9a-fA-F]{3,8}\b/, 'styles.js must not contain hardcoded hex colors outside legacy aliases');
  assert.doesNotMatch(cssWithoutLegacy, /#[0-9a-fA-F]{3,8}\b/, 'emitted CSS must not contain hardcoded hex colors outside legacy aliases');
});

test('styles.js implements full docs/design-system/ iOS-foundation visual language', () => {
  // Cascade layers
  assert.match(CSS, /@layer tokens,layout,components,states;/);
  // Translucent Liquid Glass navbar
  assert.match(CSS, /backdrop-filter:blur\(var\(--material-regular-blur\)\) saturate\(var\(--material-regular-saturate\)\)/);
  assert.match(CSS, /--material-ultra-thin-blur:/);
  assert.match(CSS, /--material-thin-blur:/);
  assert.match(CSS, /--material-regular-blur:/);
  assert.match(CSS, /--material-thick-blur:/);
  assert.match(CSS, /@supports not \(\(backdrop-filter:blur\(1px\)\)/);
  assert.match(CSS, /prefers-reduced-transparency:reduce/);
  // Grouped surface hierarchy
  assert.match(CSS, /--color-background-grouped:/);
  assert.match(CSS, /--color-background-grouped-2:/);
  assert.match(CSS, /--color-background-grouped-3:/);
  // All 11 Dynamic Type styles
  for (const style of ['large-title', 'title-1', 'title-2', 'title-3', 'headline', 'body', 'callout', 'subheadline', 'footnote', 'caption-1', 'caption-2']) {
    assert.ok(CSS.includes(`--font-${style}-size:`), `missing Dynamic Type token --font-${style}-size`);
    assert.ok(CSS.includes(`--font-${style}:`), `missing Dynamic Type shorthand --font-${style}`);
  }
  // 0.5px hairlines & 44px touch targets
  assert.match(CSS, /--size-hairline:0\.5px/);
  assert.match(CSS, /--size-target-min:2\.75rem/);
  // Capsule buttons & segmented controls
  assert.match(CSS, /--size-radius-pill:9999px/);
  assert.match(CSS, /\[data-bn="segmented"\]/);
  // Spring motion presets collapsing under prefers-reduced-motion
  for (const preset of ['spring', 'spring-bouncy', 'spring-stiff', 'fade']) {
    assert.ok(CSS.includes(`--motion-${preset}-duration:`), `missing motion preset ${preset}`);
  }
  assert.match(CSS, /prefers-reduced-motion:reduce/);
  // Light, dark, and increased-contrast parity
  assert.match(CSS, /prefers-color-scheme:dark/);
  assert.match(CSS, /\[data-theme="dark"\]/);
  assert.match(CSS, /prefers-contrast:more/);
  assert.match(CSS, /\[data-contrast="more"\]/);
});

test('render.js, builder.js, and shell.js compose strictly through components.js', () => {
  for (const file of ['render.js', 'builder.js', 'shell.js']) {
    const src = readSrc(file);
    assert.match(src, /from ['"]\.\/components\.js['"]/, `${file} must import from ./components.js`);
  }
});
