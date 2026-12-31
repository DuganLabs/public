// The upstream-proxy and ownerMount sites run on createTenant inside gp-tenant-site (ADR 0008 P5b, E19 Wave 2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateTenant } from '../src/index.js';

const read = (rel) => readFileSync(new URL(`../../../${rel}`, import.meta.url), 'utf8');
const PROXY = { basenative: 'originUpstream', greenput: 'serviceUpstream', warrendugan: 'serviceUpstream' };
const MOUNT = ['pendingbusiness', 't4bs'];

const entry = read('services/tenant-site/src/private-hosts.js');
const pkg = JSON.parse(read('services/tenant-site/package.json'));
const proj = JSON.parse(read('services/tenant-site/project.json'));

test('gp-tenant-site wires createTenant through mountPmBoard with no coming-soon dependency', () => {
  assert.match(entry, /import \{ createTenant \} from '@duganlabs\/greenput';/);
  assert.match(entry, /createSite: createTenant/);
  assert.doesNotMatch(entry, /coming-soon/);
  assert.equal(pkg.dependencies['@duganlabs/greenput'], 'workspace:*');
  assert.deepEqual(Object.keys(pkg.dependencies).filter((d) => /coming-soon/.test(d)), []);
  assert.ok(proj.implicitDependencies.includes('greenput-kit'));
});

for (const s of [...Object.keys(PROXY), ...MOUNT]) {
  test(`${s}: tenant content is valid and registered in gp-tenant-site private-hosts`, () => {
    assert.match(entry, new RegExp(`\\b${s}:\\s*\\(siteIconMode\\)\\s*=>`));
    assert.deepEqual(validateTenant(JSON.parse(read(`services/tenant-site/tenants/${s}/content.json`))), []);
  });
}

for (const [s, fn] of Object.entries(PROXY)) {
  test(`${s}: the ${fn} upstream proxy comes from BaseNative and is unchanged`, () => {
    assert.match(entry, new RegExp(`import \\{[^}]*\\b${fn}\\b[^}]*\\} from '@duganlabs/basenative';`));
    const block = entry.match(new RegExp(`\\b${s}:\\s*\\(siteIconMode\\)\\s*=>[\\s\\S]*?\\r?\\n  \\}\\)?,`));
    assert.ok(block, `${s} handler block exists`);
    assert.match(block[0], new RegExp(`\\b${fn}\\(`));
    assert.equal(pkg.dependencies['@duganlabs/basenative'], 'workspace:*');
  });
}

for (const s of MOUNT) {
  test(`${s}: ownerMount /owner is kept`, () => {
    const block = entry.match(new RegExp(`\\b${s}:\\s*\\(siteIconMode\\)\\s*=>[\\s\\S]*?\\r?\\n  \\}\\)?,`));
    assert.ok(block, `${s} handler block exists`);
    assert.match(block[0], /siteOptions: \{ ownerMount: '\/owner' \}/);
  });
}
