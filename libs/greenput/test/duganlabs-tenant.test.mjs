// duganlabs (the parent company site) runs on gp-tenant-site via createTenant behind the BaseNative private gate (ADR 0008, E19).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateTenant } from '../src/index.js';

const read = (f) => readFileSync(new URL('../../../' + f, import.meta.url), 'utf8');

test('duganlabs: createTenant + createPrivateGate from BaseNative inside gp-tenant-site, no coming-soon import', () => {
  const entry = read('services/tenant-site/src/private-hosts.js');
  assert.match(entry, /import \{ createPrivateGate, originUpstream, serviceUpstream \} from '@duganlabs\/basenative';/);
  assert.match(entry, /import \{ createTenant \} from '@duganlabs\/greenput';/);
  assert.match(entry, /duganlabs: \(siteIconMode\) => createPrivateGate\(\s*createTenant\(ownerContent\(duganlabsContent, siteIconMode\), duganlabsBrand, \{\s*ownerNavigation: ownerViews/);
  assert.match(entry, /import \{ portfolioUpstream, ownerViews \} from '@duganlabs\/pm\/portfolio';/);
  assert.doesNotMatch(entry, /coming-soon/);
  const pkg = JSON.parse(read('services/tenant-site/package.json'));
  assert.equal(pkg.dependencies['@duganlabs/greenput'], 'workspace:*');
  assert.equal(pkg.dependencies['@duganlabs/basenative'], 'workspace:*');
  assert.deepEqual(Object.keys(pkg.dependencies).filter((d) => /coming-soon/.test(d)), []);
  assert.equal(pkg.dependencies['@duganlabs/pm'], 'workspace:*');
  assert.deepEqual(JSON.parse(read('services/tenant-site/project.json')).implicitDependencies, ['basenative-kit', 'greenput-kit', 'pm']);
  const content = JSON.parse(read('services/tenant-site/tenants/duganlabs/content.json'));
  assert.equal(content.leadsScope, 'all');
  assert.deepEqual(validateTenant(content), []);
});
