import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSiteManifest } from '@duganlabs/basenative';
import { buildFactoryInventory } from '../src/factory-inventory.js';
import { proposeFactoryTenant, prepareTenantDraft } from '../src/factory-provision.js';

const editorial = {
  slug: 'sample-editorial', domain: 'editor.example.test', name: 'Sample Editorial',
  primary: '#3730a3', headline: 'An independent editorial project', summary: 'A synthetic tenant preparation for editorial content.',
};
const commercial = {
  ...editorial, slug: 'sample-contractor', domain: 'trade.example.net', name: 'Sample Contractor',
  headline: 'A local contractor preview', summary: 'A synthetic tenant preparation for a future service business.',
};
const ref = ({ siteId, intent, revision, digest }) => ({ siteId, domain: intent.domain, revision, digest });
const cite = (record) => validateSiteManifest(record.manifest).valid;

test('unknown editorial and non-.com commercial tenants reuse the same inert generator and registry', async () => {
  const editor = await proposeFactoryTenant(editorial, { profile: 'editorial' });
  const shop = await proposeFactoryTenant(commercial, { profile: 'commercial', existingAdditions: [editor.intent] });
  assert.ok(cite(editor) && cite(shop));
  assert.equal(editor.manifest.siteName, editorial.name);
  assert.equal(shop.manifest.siteName, commercial.name);
  assert.ok(editor.intent.capabilities.includes('editorial'));
  assert.ok(shop.intent.capabilities.includes('booking'));
  const matrix = buildFactoryInventory({ additions: [editor.intent, shop.intent] });
  assert.equal(matrix.tenants.length, 13);
  for (const proposal of [editor, shop]) {
    assert.equal(proposal.identity, 'unmapped');
    assert.deepEqual(proposal.activation, { publicLaunch: false, registration: false, delivery: false, providers: false });
    assert.ok(Object.values(proposal.readiness).every(status => status === 'unverified'));
    assert.equal(proposal.canonicalHosts.length, 6);
    assert.equal(proposal.canonicalHosts.find(r => r.surface === 'apex').publication, 'coming-soon');
    assert.deepEqual(proposal.canonicalHosts.find(r => r.surface === 'private').roles, ['owner']);
    assert.equal(proposal.review.status, 'required');
    assert.equal(proposal.rollbackProposal.action, 'discard-unactivated-proposal');
    assert.ok(Object.isFrozen(proposal.manifest.pages));
    const row = matrix.tenants.find(t => t.siteId === proposal.siteId);
    assert.ok(row.identities.every(i => i.status === 'unmapped'));
    assert.ok(row.canonicalHosts.every(r => r.edgeObservation.status === 'unknown'));
    assert.doesNotMatch(JSON.stringify(proposal), /database_id|token|credential|secret|tenantId|workspaceId/);
  }
});

test('legacy draft path retains prior identical manifest semantics', async () => {
  const { manifest, tenant } = prepareTenantDraft(editorial);
  const proposal = await proposeFactoryTenant(editorial);
  assert.deepEqual(proposal.manifest, manifest);
  assert.deepEqual(tenant.capabilities, ['marketing', 'projects']);
  assert.equal(manifest.pages[0].sections.find(s => s.type === 'lead-capture-form').props.doubleOptIn, true);
});

test('rejects collisions, reserved names, unsupported profiles and privilege/readiness input', async () => {
  const existing = await proposeFactoryTenant(editorial, { profile: 'editorial' });
  for (const [fields, options] of [
    [{...commercial, domain: editorial.domain}, {existingAdditions:[existing.intent]}],
    [{...commercial, domain: 'child.'+editorial.domain}, {existingAdditions:[existing.intent]}],
    [{...commercial, slug:editorial.slug}, {existingAdditions:[existing.intent]}],
    [{...commercial, domain:'greenput.com'}, {}],
    [{...commercial, domain:'child.greenput.com'}, {}],
    [{...commercial, domain:'account.example.net'}, {}],
    [{...commercial, slug:'billing'}, {}],
    [{...commercial, slug:'constructor'}, {}],
    [{...commercial, domain:'https://unreviewed.example.test'}, {}],
    [{...commercial, summary:'<script>untrusted</script>'}, {}],
    [commercial, {profile:'treasury'}],
    [commercial, {activate:true}],
    [{...commercial, dnsVerified:true}, {}],
    [{...commercial, tenantId:99}, {}],
  ]) {
    await assert.rejects(proposeFactoryTenant(fields, options), /Choose|Check|Complete|Review|Unknown|conflicts/);
  }
});

test('digest is deterministic, revision and content changes require a new exact review; rollback is a proposal only', async () => {
  const a = await proposeFactoryTenant(editorial, { profile: 'editorial' });
  const b = await proposeFactoryTenant({ ...editorial }, { profile: 'editorial' });
  assert.deepEqual(a,b);
  assert.match(a.digest,/^[a-f0-9]{64}$/);
  const updated = await proposeFactoryTenant({ ...editorial, headline:'A revised draft' },
    { profile:'editorial', previous: ref(a) });
  assert.equal(updated.revision, 2);
  assert.notEqual(updated.digest,a.digest);
  assert.equal(updated.review.currentRevision,1);
  assert.deepEqual(updated.rollbackProposal,{action:'propose-prior-draft', previous:ref(a)});
  assert.equal(updated.review.status,'required');
  assert.ok(Object.values(updated.activation).every(value => value === false));
  await assert.rejects(proposeFactoryTenant(commercial, { previous:ref(a) }), /prior revision/);
  await assert.rejects(proposeFactoryTenant({ ...editorial, domain: 'another.example.test' }, { previous:ref(a) }), /prior revision/);
  await assert.rejects(proposeFactoryTenant(editorial, { previous:{ ...ref(a), digest:'not-a-content-reference' } }), /prior revision/);
});
