// Wave 1 retired sites run from services/tenant-site/tenants/<slug> on gp-tenant-site (T920103).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { validateTenant } from '../src/index.js';

const SITES = ['boxsized', 'theduganhouse', 'visitnorthwood', 'warrenmd'];
const read = (f) => readFileSync(new URL(`../../../${f}`, import.meta.url), 'utf8');
const wrangler = read('services/tenant-site/wrangler.toml');

for (const slug of SITES) {
  test(`${slug}: legacy apps/${slug}/www retired, content valid, and 3 custom domain routes on gp-tenant-site`, () => {
    assert.equal(existsSync(new URL(`../../../apps/${slug}/www`, import.meta.url)), false, `apps/${slug}/www should be retired`);
    const content = JSON.parse(read(`services/tenant-site/tenants/${slug}/content.json`));
    assert.deepEqual(validateTenant(content), []);
    for (const host of [content.domain, `www.${content.domain}`, `private.${content.domain}`]) {
      assert.ok(wrangler.includes(`pattern = "${host}"`), `gp-tenant-site missing route for ${host}`);
    }
  });
}
