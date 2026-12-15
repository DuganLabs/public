// The upstream-proxy and ownerMount sites run on createTenant too (ADR 0008 P5b).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateTenant } from '../src/index.js';

const read = (s, f) => readFileSync(new URL(`../../../apps/${s}/${f}`, import.meta.url), 'utf8');
// greenput and warrendugan no longer forward private.<domain> to a legacy Worker (apex-private-retired.test.mjs); they mount the board only.
const PROXY = { basenative: 'originUpstream' };
const PLAIN = ['greenput', 'warrendugan'];
const MOUNT = ['pendingbusiness', 't4bs'];

for (const s of [...Object.keys(PROXY), ...PLAIN, ...MOUNT]) {
  test(`${s}: createTenant through mountPmBoard, no coming-soon dependency`, () => {
    const entry = read(s, 'src/index.js');
    assert.match(entry, /import \{ createTenant \} from '@duganlabs\/greenput';/);
    assert.match(entry, /createSite: createTenant/);
    assert.doesNotMatch(entry, /coming-soon/);
    const pkg = JSON.parse(read(s, 'package.json'));
    assert.equal(pkg.dependencies['@duganlabs/greenput'], 'workspace:*');
    assert.deepEqual(Object.keys(pkg.dependencies).filter((d) => /coming-soon/.test(d)), []);
    assert.ok(JSON.parse(read(s, 'project.json')).implicitDependencies.includes('greenput-kit'));
    assert.deepEqual(validateTenant(JSON.parse(read(s, 'content.json'))), []);
  });
}

for (const [s, fn] of Object.entries(PROXY)) {
  test(`${s}: the ${fn} upstream proxy comes from BaseNative and is unchanged`, () => {
    const entry = read(s, 'src/index.js');
    assert.match(entry, new RegExp(`import \\{ ${fn} \\} from '@duganlabs/basenative';`));
    assert.equal(JSON.parse(read(s, 'package.json')).dependencies['@duganlabs/basenative'], 'workspace:*');
  });
}

for (const s of PLAIN) {
  test(`${s}: no upstream proxy`, () => {
    assert.doesNotMatch(read(s, 'src/index.js').replace(/^\s*\/\/.*$/gm, ''), /serviceUpstream|originUpstream|UPSTREAM/);
  });
}

for (const s of MOUNT) {
  test(`${s}: ownerMount /owner is kept`, () => {
    assert.match(read(s, 'src/index.js'), /siteOptions: \{ ownerMount: '\/owner' \}/);
  });
}
