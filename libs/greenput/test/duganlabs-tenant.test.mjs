// duganlabs (the parent company site) runs on createTenant behind the BaseNative private gate (ADR 0008 P5c).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateTenant } from '../src/index.js';

const read = (f) => readFileSync(new URL('../../../apps/duganlabs/www/' + f, import.meta.url), 'utf8');

test('duganlabs: createTenant + createPrivateGate from BaseNative, no coming-soon import', () => {
  const entry = read('src/index.js');
  assert.match(entry, /import \{ createPrivateGate \} from '@duganlabs\/basenative';/);
  assert.doesNotMatch(entry.replace(/^\s*\/\/.*$/gm, ''), /serviceUpstream|UPSTREAM/, 'no legacy Worker forward (see apex-private-retired.test.mjs)');
  assert.match(entry, /import \{ createTenant \} from '@duganlabs\/greenput';/);
  assert.match(entry, /createPrivateGate\(createTenant\(content, brandAssets, \{ links \}\)/);
  assert.match(entry, /import \{ portfolioUpstream, PORTFOLIO_LINK \} from '@duganlabs\/pm\/portfolio';/);
  assert.doesNotMatch(entry, /coming-soon/);
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.dependencies['@duganlabs/greenput'], 'workspace:*');
  assert.equal(pkg.dependencies['@duganlabs/basenative'], 'workspace:*');
  assert.deepEqual(Object.keys(pkg.dependencies).filter((d) => /coming-soon/.test(d)), []);
  assert.equal(pkg.dependencies['@duganlabs/pm'], 'workspace:*');
  assert.deepEqual(JSON.parse(read('project.json')).implicitDependencies, ['basenative-kit', 'greenput-kit', 'pm']);
  const content = JSON.parse(read('content.json'));
  assert.equal(content.leadsScope, 'all');
  assert.deepEqual(validateTenant(content), []);
});
