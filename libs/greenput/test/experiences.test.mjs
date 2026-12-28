import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import {
  TENANT_EXPERIENCES, tenantExperience, createExperienceRegistry,
  resolveExperience, canAccessExperience,
} from '../src/experiences.js';

const tenants = new URL('../../../services/tenant-site/tenants/', import.meta.url);
const member = (siteId, role) => ({
  verified: true, subject: 'test-subject', memberships: [{ siteId, role, active: true }],
});

test('all eleven site manifests map to exact host policies and stay in coming-soon mode', () => {
  const sites = readdirSync(tenants, { withFileTypes: true }).filter((f) => f.isDirectory()).map((f) => f.name);
  assert.equal(sites.length, 11);
  assert.deepEqual(Object.keys(TENANT_EXPERIENCES).sort(), sites.sort());
  for (const site of sites) {
    const content = JSON.parse(readFileSync(new URL(site + '/content.json', tenants), 'utf8'));
    const tenant = tenantExperience(site);
    const { domain } = tenant;
    assert.equal(content.domain, domain);
    assert.equal(content.source, site);
    assert.equal(tenant.registration, ['basenative', 't4bs'].includes(site) ? 'invite-only' : 'owner-only');
    assert.equal(resolveExperience(domain).route.publication, 'coming-soon');
    assert.equal(resolveExperience('www.' + domain).route.publication, 'redirect');
    if (site !== 'greenput') assert.equal(resolveExperience(site + '.greenput.com').tenant, tenant);
    for (const surface of ['admin', 'account', 'private']) {
      const host = surface + '.' + domain;
      assert.equal(resolveExperience(host).tenant, tenant);
      assert.equal(resolveExperience(host).route.surface, surface);
      assert.equal(canAccessExperience(tenant, host, null), false);
      assert.equal(canAccessExperience(tenant, host, member(site, 'owner')), false);
      assert.equal(canAccessExperience(tenant, host, { ...member(site, 'owner'), owner: true }), true);
      assert.equal(canAccessExperience(tenant, host, { ...member('different', 'owner'), owner: true }), false);
    }
    for (const route of tenant.routes) {
      if (route.access === 'public') {
        assert.equal(canAccessExperience(tenant, route.hostname), true);
        assert.notEqual(route.publication, 'draft');
      } else if (tenant.registration === 'owner-only') {
        assert.equal(canAccessExperience(tenant, route.hostname, member(site, 'owner')), false);
        assert.equal(canAccessExperience(tenant, route.hostname, { ...member(site, 'admin'), owner: true }), false);
      }
    }
  }
});

test('the event calendar accepts a reviewed named time zone only on an editorial events tenant', () => {
  const input = { siteId: 'calendar', domain: 'example.com', capabilities: ['editorial', 'events'] };
  assert.equal(createExperienceRegistry([input]).calendar.eventTimeZone, undefined);
  for (const eventTimeZone of ['UTC', 'Asia/Kathmandu', 'America/New_York']) {
    const registry = createExperienceRegistry([{ ...input, eventTimeZone }]);
    const tenant = tenantExperience(input.siteId, registry);
    assert.equal(tenant.eventTimeZone, eventTimeZone);
    assert.throws(() => { tenant.eventTimeZone = 'Asia/Tokyo'; }, TypeError);
  }
  for (const eventTimeZone of [null, 60, [], '', 'EST', 'Z', '+05:30', 'Europe/Invalid', ' UTC', 'UTC\n']) {
    assert.throws(() => createExperienceRegistry([{ ...input, eventTimeZone }]), /eventTimeZone/);
  }
  for (const capabilities of [['editorial'], ['events'], ['marketing']]) {
    assert.throws(() => createExperienceRegistry([{ ...input, capabilities, eventTimeZone: 'UTC' }]), /eventTimeZone/);
  }
});

test('public docs, protected products and administration are independent of registration', () => {
  const bn = tenantExperience('basenative');
  const dev = member('basenative', 'developer');
  assert.equal(canAccessExperience(bn, 'DOCS.BASENATIVE.COM.'), true);
  assert.equal(canAccessExperience(bn, 'account.basenative.com', dev), true);
  assert.equal(canAccessExperience(bn, 'account.basenative.com', member('t4bs', 'developer')), false);
  assert.equal(canAccessExperience(bn, 'account.basenative.com', member('basenative', 'consumer')), false);
  assert.equal(canAccessExperience(bn, 'account.basenative.com', { ...dev, verified: false }), false);
  assert.equal(canAccessExperience(bn, 'private.basenative.com', dev), false);
  assert.equal(canAccessExperience(bn, 'admin.basenative.com', dev), false);
  dev.memberships[0].active = false;
  assert.equal(canAccessExperience(bn, 'account.basenative.com', dev), false);
  assert.equal(canAccessExperience(bn, 'admin.basenative.com', member('basenative', 'admin')), true);
  assert.equal(canAccessExperience(bn, 'private.basenative.com', member('basenative', 'admin')), false);
  const game = tenantExperience('t4bs');
  for (const role of ['consumer', 'employee', 'admin', 'contributor', 'developer']) {
    assert.equal(canAccessExperience(game, 'play.t4bs.com', member('t4bs', role)), false);
  }
  const player = member('t4bs', 'player');
  assert.equal(canAccessExperience(game, 'account.t4bs.com', member('t4bs', 'consumer')), false);
  assert.equal(canAccessExperience(game, 'play.t4bs.com', player), true);
  assert.equal(canAccessExperience(game, 'admin.t4bs.com', player), false);
  assert.equal(canAccessExperience(game, 'account.t4bs.com', { ...player, verified: false }), false);
  player.memberships[0].active = false;
  assert.equal(canAccessExperience(game, 'play.t4bs.com', player), false);
  assert.throws(() => game.routes[0].roles.push('player'), TypeError);
});

test('new tenants and additional surfaces are data with reserved host and policy validation', () => {
  assert.equal(createExperienceRegistry([{ siteId: 'demo', domain: 'example.com' }]).demo.registration, 'owner-only');
  const input = { siteId: 'demo', domain: 'example.com', registration: 'invite-only', comingSoon: false };
  const docs = { label: 'help', surface: 'docs', access: 'public', publication: 'published' };
  const project = { label: 'work', surface: 'app', access: 'roles', publication: 'application', roles: ['contributor'] };
  const registry = createExperienceRegistry([{ ...input, subdomains: [docs, project] }]);
  const tenant = tenantExperience('demo', registry);
  assert.equal(resolveExperience('example.com', registry).route.publication, 'published');
  assert.equal(resolveExperience('help.example.com', registry).route.surface, 'docs');
  assert.equal(canAccessExperience(tenant, 'work.example.com', member('demo', 'contributor')), true);
  for (const config of [
    { registration: 'unrestricted' }, { registrationRole: 'admin' }, { adminRoles: ['player'] },
    { domain: 'admin.example.com' }, { domain: 'example.com:8080' }, { comingSoon: 'no' },
    { subdomains: [docs, docs] }, { subdomains: [{ ...docs, publication: 'draft' }] },
    { subdomains: [{ ...project, publication: 'draft' }] },
    { subdomains: [{ ...docs, label: 'private' }] }, { subdomains: [{ ...docs, surface: 'admin' }] },
    { subdomains: [{ ...project, roles: [] }] }, { adminRole: 'consumer' },
  ]) {
    assert.throws(() => createExperienceRegistry([{ ...input, ...config }]), /Invalid tenant experience/);
  }
  assert.throws(() => createExperienceRegistry([input, { ...input, siteId: 'second' }]), /duplicate hostname/);
  assert.throws(() => createExperienceRegistry([input, { ...input, domain: 'example.org' }]), /duplicate siteId/);
  for (const host of ['t4bs.com.example.com', 'admin.t4bs.com:80', 't4bs.com..', ' t4bs.com',
    'admin.t4bs.com/../', 'https://t4bs.com', 'unlisted.t4bs.com', null]) {
    assert.equal(resolveExperience(host), null);
  }
  assert.equal(tenantExperience('__proto__'), null);
  assert.equal(canAccessExperience({ ...tenant }, 'help.example.com'), false);
});
