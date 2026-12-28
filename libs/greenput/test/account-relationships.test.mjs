import test from 'node:test';
import assert from 'node:assert/strict';
import { accountRelationships } from '../src/account-relationships.js';
import { consumerId, fixture, start, workspaceId } from './governance-fixture.mjs';

function render(data, options) {
  const { content, sidebar } = accountRelationships(data, { token: 'synthetic', now: start, ...options });
  return [...content, ...sidebar].join('');
}

test('a single eligible job requires a deliberate selection, without extra account actions', async t => {
  const { db, account, service } = fixture(t);
  db.exec("UPDATE workspaces SET name = 'North <Work>' WHERE id = 'north'");
  const data = await service.account({ consumerId }).overview();
  const html = render(data);
  assert.throws(() => accountRelationships(data, { now: start }), /token/);
  assert.match(html, /North &lt;Work&gt; · transaction/);
  assert.match(html, /Completed job \(required\)/);
  const radios = html.match(/<input[^>]+name="jobId"[^>]+>/g);
  assert.equal(radios.length, 1);
  assert.match(radios[0], /type="radio".*value="job".* required .*aria-describedby=/);
  assert.doesNotMatch(html, / checked|<select|<script|example\.com|Pending review|Download|Request status/);
  assert.equal((html.match(/<form action="\/actions" method="post"/g) ?? []).length, 3);
  assert.equal((html.match(/name="action" value="grant"/g) ?? []).length, 3);
  assert.equal((html.match(/name="token" value="synthetic"/g) ?? []).length, 3);
  const invalid = render(data, { invalidPolicy: 'keep' });
  assert.equal((invalid.match(/ autofocus/g) ?? []).length, 1);
  assert.match(invalid, /aria-describedby="workspace-note /);
  assert.doesNotMatch(render(data, { now: start + 120000 }), /name="jobId"|Grant &amp; Keep/);
  const grant = { policyId: 'keep', version: 'v1', fields: ['firstName'] };
  await assert.rejects(account.grant(grant), /job-required/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM consumer_data_grants').get().n, 0);
});

test('a retained grant remains revocable after unlink, without restoring prior access', async t => {
  const { db, service, account } = fixture(t);
  const overview = () => service.account({ consumerId }).overview();
  const { grantId } = await account.grant({ policyId: 'keep', version: 'v1', fields: ['firstName'], jobId: 'job' });
  const grant = db.prepare('SELECT job_id, snapshot_json FROM consumer_data_grants WHERE id=?').get(grantId);
  assert.equal(grant.job_id, 'job');
  assert.deepEqual(JSON.parse(grant.snapshot_json), { firstName: 'First' });
  assert.doesNotMatch(render(await overview()), /name="policyId" value="keep"/);
  db.exec("DELETE FROM consumer_provider_links WHERE id='link-n'");
  const restricted = render(await overview());
  assert.match(restricted, /Former connection · transaction/);
  assert.match(restricted, /restricted · First name/);
  assert.ok(restricted.includes('name="grantId" value="' + grantId + '"'));
  assert.ok(restricted.includes('name="workspaceId" value="' + workspaceId + '"'));
  assert.match(restricted, /name="action" value="revoke"/);
  assert.doesNotMatch(restricted, /name="policyId" value="keep"|name="jobId"/);
  await account.revoke(grantId);
  const revoked = render(await overview());
  assert.match(revoked, /Access revoked · Former connection/);
  assert.match(revoked, /Retained information/);
  assert.doesNotMatch(revoked, /Revoke access|name="grantId"/);
  assert.ok(db.prepare('SELECT revoked_at FROM consumer_data_grants WHERE id=?').get(grantId).revoked_at);
  assert.equal(db.prepare("SELECT count(*) AS n FROM consumer_data_events WHERE grant_id=? AND action='revoke'").get(grantId).n, 1);
});
