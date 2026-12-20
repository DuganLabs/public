// HiPowerInc is the reference GreenPut tenant (ADR 0008 P4): its Worker is
// createTenant, and the tenant contract carries the client-brand rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTenant, validateTenant } from '../src/index.js';

const content = JSON.parse(readFileSync(new URL('../../../apps/hipowerinc/www/content.json', import.meta.url), 'utf8'));
const entry = readFileSync(new URL('../../../apps/hipowerinc/www/src/index.js', import.meta.url), 'utf8');

test('hipowerinc wires createTenant from @duganlabs/greenput, not the coming-soon kit', () => {
  assert.match(entry, /import \{ createTenant \} from '@duganlabs\/greenput';/);
  assert.match(entry, /createSite: createTenant/);
  assert.doesNotMatch(entry, /coming-soon/);
  const pkg = JSON.parse(readFileSync(new URL('../../../apps/hipowerinc/www/package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.dependencies['@duganlabs/greenput'], 'workspace:*');
  assert.deepEqual(Object.keys(pkg.dependencies).filter((d) => /coming-soon/.test(d)), []);
});

test('client brand: GreenPut badge only, no DuganLabs line, no brand.attribution', async () => {
  assert.equal(content.brand.attribution, undefined);
  assert.equal(content.parentLabel, '');
  assert.deepEqual(validateTenant(content), []);
  const html = await (await createTenant(content).fetch(new Request('https://hipowerinc.com/'), {})).text();
  assert.match(html, /<span>© \d{4} HiPowerInc<small class="attrib gp-badge"[^>]*>.*Built on <a href="https:\/\/basenative\.com\/\?utm_source=hipowerinc\.com&amp;utm_medium=badge&amp;utm_campaign=built-on-greenput">BaseNative<\/a>, Grown on <a href="https:\/\/greenput\.com\/\?utm_source=hipowerinc\.com/);  assert.doesNotMatch(html, /DuganLabs<\/a> project|hosted on/i);
});

test('tenant contract rejects brand.attribution (the footer credit is GreenPut\'s)', () => {
  const bad = { ...content, brand: { ...content.brand, attribution: { text: 'Built on X', links: { X: 'https://x.com' } } } };
  assert.ok(validateTenant(bad).some((e) => e.startsWith('brand.attribution')));
});
