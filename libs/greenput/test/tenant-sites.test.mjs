// The plain mountPmBoard sites run on createTenant like the reference tenant (ADR 0008 P5a).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateTenant } from '../src/index.js';

const SITES = ['boxsized/www', 'theduganhouse/www', 'visitnorthwood/www', 'warrenmd/www'];
const read = (s, f) => readFileSync(new URL(`../../../apps/${s}/${f}`, import.meta.url), 'utf8');

for (const s of SITES) {
  test(`${s}: Worker is createTenant through mountPmBoard, depends on greenput not coming-soon`, () => {
    const entry = read(s, 'src/index.js');
    assert.match(entry, /import \{ createTenant \} from '@duganlabs\/greenput';/);
    assert.match(entry, /mountPmBoard\(\{ content, brandAssets, pm, createSite: createTenant \}\)/);
    assert.doesNotMatch(entry, /coming-soon/);
    const pkg = JSON.parse(read(s, 'package.json'));
    assert.equal(pkg.dependencies['@duganlabs/greenput'], 'workspace:*');
    assert.deepEqual(Object.keys(pkg.dependencies).filter((d) => /coming-soon/.test(d)), []);
    assert.ok(JSON.parse(read(s, 'project.json')).implicitDependencies.includes('greenput-kit'));
    assert.deepEqual(validateTenant(JSON.parse(read(s, 'content.json'))), []);
  });
}
