import test from 'node:test';
import assert from 'node:assert/strict';
import { d1 } from '../../services/leads/test/_d1.mjs';
import { requestFixture, submit } from '../../services/tenant-site/test/_service-requests.mjs';
import { replaceEstimate } from '../../services/tenant-site/test/_estimates.mjs';
import { checkPilotIntake, checkSignupWidget } from './pilot-intake.mjs';

test('F23 distinguishes the waitlist widget from private pilot intake and unrelated markup', () => {
  const widget = '<div class="cf-turnstile" data-sitekey="configured"></div>';
  const form = '<form id="lead" method="post" action="/api/lead" data-sitekey="configured">' +
    '<input name="email"><input name="consent">' + widget + '</form>';
  assert.equal(checkSignupWidget(form, 'configured').status, 'PASS');
  for (const html of [
    form.replace(widget, '') + widget, form + form, '<!--' + form + '-->', '<script>' + form + '</script>',
    form.replace('configured', 'wrong'), form.replace(widget, widget + widget), form.replace('consent', 'other'),
    form.replace('/api/lead', '/other'), form.replace(widget, '<input name="phone">' + widget),
  ]) assert.equal(checkSignupWidget(html, 'configured').status, 'FAIL');
  assert.equal(checkSignupWidget(form.replaceAll('configured', '1x00000'), '1x00000').status, 'FAIL');
});

// Both stores use repository schemas. The real account Worker generates the
// quote and request in memory. The fixture rejects every outbound fetch.
async function fixture(t) {
  const site = await requestFixture(t);
  await submit(site);
  const db = site.portal;
  const intake = db.prepare(`SELECT q.id AS quoteId, q.lead_id AS platformLeadId,
      q.workspace_id AS workspaceId, r.id AS requestId, r.created_at AS platformCreatedAt,
      r.revision_id AS revisionId, v.publication_id AS publicationId
    FROM consumer_service_requests r JOIN pricing_quote_sessions q ON q.id=r.session_id
    JOIN workspace_service_revisions v ON v.id=r.revision_id`).get();
  const { db: leads } = d1();
  t.after(() => leads.close());
  const createdAt = new Date(Date.parse(intake.platformCreatedAt) - 1000).toISOString();
  leads.prepare("INSERT INTO consent_texts VALUES ('hash','v1','Synthetic consent',?)").run(createdAt);
  const { lastInsertRowid: leadId } = leads.prepare(`INSERT INTO leads
      (email,source,host,created_at,status,service,turnstile,turnstile_verified_at,consent_version,consent_text_hash)
    VALUES ('sample@example.com','hipowerinc','hipowerinc.com',?,'confirmed','Fixture','pass',?,'v1','hash')`)
    .run(createdAt, createdAt);
  leads.prepare(`INSERT INTO consent_events
      (lead_id,source,domain,created_at,event,checkbox,turnstile,consent_version,text_hash)
    VALUES (?,'hipowerinc','hipowerinc.com',?,'submit',1,'pass','v1','hash')`).run(leadId, createdAt);
  const proof = { ...intake, leadId, createdAt, attribution: 'direct', source: 'hipowerinc',
    environment: 'production', reviewId: 'synthetic-review' };
  const args = ['--lead-id=' + leadId, '--created-at=' + createdAt, '--intake-receipt=mock'];
  const calls = [];
  const check = (sql, judge, params) => {
    assert.match(sql, /^SELECT /);
    const platform = sql.includes('consumer_service_requests');
    if (platform) assert.match(sql, /WHERE l.workspace_id=\? AND l.id=\? AND l.created_at=\? AND r.id=\? AND q.id=\?/);
    else assert.deepEqual(params, [leadId, createdAt]);
    calls.push(platform ? 'service' : 'lead');
    const rows = (platform ? db : leads).prepare(sql).all(...params);
    for (const row of rows) assert.deepEqual(Object.keys(row), platform ? ['correlated'] : ['id', 'created_at']);
    return judge(rows);
  };
  const verify = (patch = {}, input = args) => checkPilotIntake(input, { check, readReceipt: () => ({ ...proof, ...patch }) });
  return { proof, db, leads, verify, args, calls, check };
}

test('F23 missing, ambiguous or live inputs cannot access either store', async () => {
  let calls = 0;
  const options = { check: () => calls++, readReceipt: () => calls++ };
  for (const args of [[], ['--live'], ['--intake-receipt='], ['--intake-receipt=x', '--intake-receipt=y'],
    ['--lead-id=1'], ['--intake-receipt=mock'], ['--created-at=invalid', '--lead-id=1']]) {
    const result = await checkPilotIntake(args, options);
    assert.notEqual(result.lead.status, 'PASS');
    assert.notEqual(result.service.status, 'PASS');
  }
  assert.equal(calls, 0);
});

test('F23 checks only the selected submission and its exact account quote, without a booking', async t => {
  const { db, proof, verify, args, calls, leads } = await fixture(t);
  const ok = await verify();
  assert.equal(ok.lead.status, 'PASS');
  assert.equal(ok.service.status, 'PASS');
  assert.deepEqual(calls, ['lead', 'service']);
  assert.equal(db.prepare('SELECT count(*) AS n FROM jobs').get().n, 0);
  for (const value of [proof.quoteId, proof.requestId, proof.reviewId, proof.createdAt, '@']) {
    assert.ok(!JSON.stringify(ok).includes(value));
  }
  const prior = await verify({}, args.slice(0, 2));
  assert.equal(prior.lead.status, 'PASS');
  assert.equal(prior.service.status, 'SKIPPED');
  calls.length = 0;
  leads.exec("UPDATE leads SET status='spam'");
  const rejected = await verify();
  assert.equal(rejected.lead.status, 'FAIL');
  assert.notEqual(rejected.service.status, 'PASS');
  assert.deepEqual(calls, ['lead']);
});

test('F23 requires explicit attribution and consent for exactly the named workspace campaign', async t => {
  const { db, verify } = await fixture(t);
  assert.equal((await verify({ attribution: 'unknown' })).service.status, 'PASS');
  assert.equal((await verify({ attribution: 'website', attributionConsent: true })).service.status, 'PASS');
  for (const patch of [{ attribution: undefined }, { attribution: 'website' }, { attribution: 'other', attributionConsent: true }]) {
    assert.equal((await verify(patch)).service.status, 'FAIL');
  }
  db.exec(`INSERT INTO campaigns (id,workspace_id,name,channel,start_date,created_by)
    VALUES ('fixture-campaign','test-business','Fixture','social','2026-01-01','tester');
    UPDATE leads SET campaign_id='fixture-campaign',source='campaign';`);
  const reviewed = { attribution: 'fixture-campaign', attributionConsent: true };
  assert.equal((await verify(reviewed)).service.status, 'PASS');
  for (const patch of [{}, { attribution: 'unknown' }, { ...reviewed, attributionConsent: false },
    { ...reviewed, attribution: 'different' }]) assert.equal((await verify(patch)).service.status, 'FAIL');
  db.exec("INSERT INTO workspaces (id,name) VALUES ('foreign','Fixture'); UPDATE campaigns SET workspace_id='foreign'");
  assert.equal((await verify(reviewed)).service.status, 'FAIL');
  db.exec('UPDATE leads SET campaign_id=NULL');
  assert.equal((await verify({ attribution: 'campaign', attributionConsent: true })).service.status, 'FAIL');
});

test('F23 rejects mixed references, altered evidence, stale publication and invalid consent', async t => {
  const { proof, db, verify } = await fixture(t);
  for (const patch of [{ leadId: proof.leadId + 1 }, { createdAt: proof.platformCreatedAt }, { reviewId: '' },
    { source: 'other' }, { environment: 'staging' }, { workspaceId: 'other' }, { platformLeadId: 'other' },
    { platformCreatedAt: proof.createdAt }, { requestId: 'other' }, { quoteId: 'account_other' },
    { revisionId: 'other' }, { publicationId: 'other' }]) {
    assert.equal((await verify(patch)).service.status, 'FAIL', Object.keys(patch)[0]);
  }
  for (const sql of [
    "UPDATE pricing_fsm_versions SET status='draft'",
    "UPDATE pricing_fsm_versions SET published_at='2099-01-01'",
    "UPDATE rate_card_versions SET status='draft'",
    "UPDATE rate_card_versions SET published_at='2099-01-01'",
    "UPDATE workspace_service_revisions SET published_at='2099-01-01'",
    "UPDATE workspace_service_revisions SET withdrawn_at='2020-01-01'",
    "UPDATE pricing_quote_sessions SET quote_low=quote_low+1",
    "UPDATE pricing_quote_sessions SET terminal_id='review'",
    "UPDATE pricing_quote_sessions SET status='abandoned'",
    "UPDATE consumer_data_grants SET revoked_at=granted_at",
    "UPDATE consent_records SET revoked_at=granted_at",
    "UPDATE consent_records SET purpose='other'",
    "UPDATE consent_records SET fields='[]'",
    "UPDATE consumer_data_businesses SET source='other'",
  ]) {
    db.exec('SAVEPOINT fixture');
    db.exec(sql);
    assert.equal((await verify()).service.status, 'FAIL', sql);
    db.exec('ROLLBACK TO fixture; RELEASE fixture');
  }
  replaceEstimate(db);
  db.exec(`UPDATE pricing_fsm_versions SET status='archived' WHERE id='version';
    UPDATE workspace_service_revisions SET published_at='2099-01-01' WHERE id='next-fsm'`);
  assert.equal((await verify()).service.status, 'PASS');
  db.exec("UPDATE workspace_service_revisions SET published_at='2020-01-01' WHERE id='next-fsm'");
  assert.equal((await verify()).service.status, 'FAIL');
});

test('F23 checks the original grant at the quote, including the exact expiry or erasure boundary', async t => {
  const { db, proof, verify } = await fixture(t);
  const at = Date.parse(proof.platformCreatedAt);
  db.prepare('UPDATE consumer_data_grants SET granted_at=?').run(at - 1000);
  for (const [delta, expected] of [[0, 'FAIL'], [1, 'PASS']]) {
    for (const update of ['expires_at=?', 'revoked_at=?', 'snapshot_json=NULL,erased_at=?']) {
      db.exec('SAVEPOINT rights');
      db.prepare('UPDATE consumer_data_grants SET ' + update).run(at + delta);
      assert.equal((await verify()).service.status, expected, update);
      db.exec('ROLLBACK TO rights; RELEASE rights');
    }
  }
});

test('F23 read failures cannot disclose receipt values', async t => {
  const { args, check } = await fixture(t);
  const result = await checkPilotIntake(args, { check, readReceipt: () => { throw Error('private-marker'); } });
  assert.equal(result.lead.status, 'PASS');
  assert.equal(result.service.status, 'FAIL');
  assert.doesNotMatch(JSON.stringify(result), /private-marker/);
});
