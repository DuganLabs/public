import test from 'node:test';
import assert from 'node:assert/strict';
import { TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { createD1TenantConfigStore } from '../src/index.js';
import { activeEntry } from '../src/registration-routes.js';
import { currentOffer, priceLabel, visitPlan } from '../src/service-estimates.js';
import { compileServiceDefinition } from '../../../apps/greenput-platform/workspace/libs/shared/pricing/src/service-definition.ts';
import { home, origin, path, replaceEstimate, service } from './_estimates.mjs';
import { requestFixture, value } from './_service-requests.mjs';

const review = '/service-readiness';
const hidden = /test-business|release-test|review@example|next-fsm|next-rate|next-publication|hourlyRate|private-(?:slug|key)|qualifiesWhen/;

async function readinessFixture(t) {
  const site = await requestFixture(t, { approved: false });
  const { env, visit, changes } = site;
  const entry = await activeEntry(createD1TenantConfigStore(env.DB), TENANT_EXPERIENCES.hipowerinc);
  const offer = () => currentOffer(env, entry, service);
  async function readiness() {
    const before = changes();
    const result = await visit(review);
    assert.equal(result.status, 200);
    assert.match(result.headers.get('cache-control'), /private, no-store/);
    const html = await result.text();
    assert.doesNotMatch(html, hidden);
    assert.doesNotMatch(html, /href="https:\/\/hipowerinc\.com\/services/);
    assert.deepEqual(changes(), before);
    return html;
  }
  async function held(reason) {
    const html = await readiness();
    assert.ok(html.includes('Mapping 1 · ' + reason), reason);
    assert.doesNotMatch(html, /Sample service|Replacement offer|Qualification preview|Is the site accessible|ev-charger-install|\$142|\$285/);
    assert.equal(await offer(), null);
    assert.equal((await visit('/services')).status, 404);
    assert.equal((await visit()).status, 404);
  }
  return { ...site, offer, readiness, held };
}

test('09:10 opening needs 09:30 start plus 90 minutes and 30 travel in readiness, estimate and request', async t => {
  const { portal, visit, post, get, offer, readiness, held, changes } = await readinessFixture(t);
  portal.exec("UPDATE workspaces SET travel_buffer_minutes=30; UPDATE workspace_availability SET opens_at='09:10',closes_at='11:29'");
  await held('Schedule check failed');
  portal.exec("UPDATE workspace_availability SET closes_at='11:30'");
  const before = changes();
  for (const suffix of [review, '/services', path]) assert.equal((await get('hipowerinc.com' + suffix)).status, 404);
  const published = await offer();
  assert.equal(published.revision, 1);
  const admin = await readiness();
  const panel = admin.match(/<details data-bn="accordion"[^>]*>[^]*?<\/details>/)?.[0];
  assert.ok(panel);
  assert.match(panel, /Qualification preview · Mapping 1/);
  assert.doesNotMatch(panel, /<a |<form|<input|<button|Where can we reach/);
  assert.match(panel, /If Yes, ask the next question[^]*If No or Not sure, show “This needs a review”/);
  assert.match(panel, /If No, show the estimate[^]*If Yes or Not sure, show “This needs a review”/);
  const first = await (await visit()).text();
  const token = value(first, 'token');
  const answer = async (previous, answer) => {
    const response = await post({ action: 'next', token, previous, answer });
    assert.equal(response.status, 200);
    return response.text();
  };
  const second = await answer('', 'yes');
  for (const [index, question] of published.definition.qualification.entries()) {
    for (const text of [question.question, question.why]) {
      assert.ok(panel.includes(text) && [first, second][index].includes(text), text);
    }
  }
  for (const [previous, other] of [['', 'no'], ['yes', 'yes']]) {
    for (const choice of [other, 'unknown']) {
      const needsReview = await answer(previous, choice);
      assert.match(needsReview, /This needs a review/);
      assert.doesNotMatch(needsReview, /\$142|Estimated price/);
    }
  }
  const estimate = await answer('yes', 'no');
  assert.equal(priceLabel(published.preview), '$142.50 to $157.50');
  assert.equal(visitPlan(published), '90 minutes');
  for (const text of [priceLabel(published.preview), visitPlan(published)]) {
    assert.ok(panel.includes(text) && estimate.includes(text), text);
  }
  assert.deepEqual(changes(), before);
  portal.exec("UPDATE workspace_availability SET opens_at='09:31'");
  await held('Schedule check failed');
  assert.equal((await post({ action: 'next', token, previous: 'yes', answer: 'no' })).status, 409);
});

test('only reviewed mappings qualify, with no stale preview on replacement or withdrawal', async t => {
  const { env, portal, visit, offer, readiness, held } = await readinessFixture(t);
  const mappings = env.HIPOWER_SERVICE_RELEASES.publications;
  mappings['private-slug'] = 'private-key';
  const initial = await readiness();
  assert.match(initial, /Mapping 1 · Revision 1 · \$142\.50 to \$157\.50/);
  assert.match(initial, /Mapping 2 · Publication unverified/);
  assert.equal(initial.match(/Qualification preview/g)?.length, 1);
  replaceEstimate(portal);
  await held('Replaced');
  mappings[service] = 'next-publication';
  const revised = await readiness();
  assert.match(revised, /Mapping 1 · Revision 2 · \$285\.00 to \$315\.00/);
  assert.match(revised, /Estimated price · \$285\.00 to \$315\.00/);
  assert.match(revised, /Mapping 2 · Publication unverified/);
  assert.doesNotMatch(revised, /Sample service|\$142/);
  assert.equal((await offer()).revision, 2);
  assert.match(await (await visit()).text(), /Replacement offer/);
  portal.exec("UPDATE workspace_service_revisions SET withdrawn_at=datetime('now') WHERE revision=2");
  await held('Withdrawn');
});

test('a release review requires the primary session, mapped operator and current verified owner', async t => {
  const { env, run, signed, visit, owner, portal } = await readinessFixture(t);
  const operator = env.GREENPUT_PROVIDER_OPERATOR;
  const reads = t.mock.method(env.GREENPUT_DB, 'prepare');
  assert.equal((await run(home + review)).status, 303);
  for (const email of ['reader@example.com', 'other@example.com']) {
    assert.equal((await visit(review, await signed(email))).status, 403);
  }
  assert.equal((await visit(review + '?workspace=other')).status, 404);
  assert.equal((await run(home + review, { method: 'POST', headers: { cookie: owner, origin } })).status, 405);
  for (const override of [{ subject: 'different' }, { workspaceId: 'different' }, { actorId: '' }]) {
    env.GREENPUT_PROVIDER_OPERATOR = { ...operator, ...override };
    assert.equal((await visit(review)).status, 404);
    assert.doesNotMatch(await (await visit('/')).text(), /service-readiness/);
  }
  env.GREENPUT_PROVIDER_OPERATOR = operator;
  delete env.HIPOWER_ESTIMATES_ENABLED;
  assert.equal((await visit(review)).status, 404);
  assert.equal(reads.mock.callCount(), 0);
  env.HIPOWER_ESTIMATES_ENABLED = 'true';
  assert.match(await (await visit('/')).text(), /href="\/service-readiness"/);
  assert.equal((await visit(review)).status, 200);
  for (const change of ["role='admin'", 'email_verified_at=NULL', "email_verified_at=datetime('now','+1 day')"]) {
    portal.exec('SAVEPOINT role; UPDATE users SET ' + change);
    const result = await visit(review);
    assert.equal(result.status, 403);
    assert.doesNotMatch(await result.text(), /Sample service|Qualification preview|Mapping/);
    portal.exec('ROLLBACK TO role; RELEASE role');
  }
  env.GREENPUT_PROVIDER_OPERATOR = { ...operator, actorId: 'missing' };
  assert.equal((await visit(review)).status, 403);
});

test('the release review explains holds and never turns a failed read into a verified result', async t => {
  const { env, portal, held, visit } = await readinessFixture(t);
  for (const [change, diagnosis] of [
    ['UPDATE consumer_data_businesses SET suspended_at=1', 'Business suspended'],
    ['UPDATE consumer_data_businesses SET tenant_id=999', 'Business unverified'],
    ["UPDATE workspaces SET billing_status='past_due'", 'Billing check failed'],
    ['UPDATE workspaces SET lead_fee_override_usd=0', 'Lead fee unavailable'],
    ["UPDATE workspaces SET timezone='Nowhere/None'", 'Time zone unavailable'],
    ["UPDATE pricing_fsms SET name='private-key'", 'Release details do not match'],
    ["UPDATE rate_card_versions SET status='archived'", 'Publication check failed'],
    ["INSERT INTO workspace_usage_ledger (id,workspace_id,kind,amount_micro_usd,balance_after_micro_usd,payment_status) VALUES ('sample','test-business','topup',1,1,'processing')", 'Billing hold'],
  ]) {
    portal.exec('SAVEPOINT gate; ' + change);
    await held(diagnosis);
    portal.exec('ROLLBACK TO gate; RELEASE gate');
  }
  const source = env.GREENPUT_DB;
  env.GREENPUT_DB = { prepare: sql => ({ bind: (...args) => ({ all: async () => {
    const { results } = await source.prepare(sql).bind(...args).all();
    return { results, success: false, error: 'private-key' };
  } }) }) };
  const unavailable = await visit(review);
  assert.equal(unavailable.status, 503);
  const body = await unavailable.text();
  assert.match(body, /Service records are unavailable/);
  assert.match(body, /href="\/service-readiness"/);
  assert.doesNotMatch(body, /Sample service|Mapping|Qualification preview|private-key|0 of 1 verified/);
});

test('long paths stay collapsed by service and ambiguous evidence affects only its mapping', async (t) => {
  const { env, portal, visit } = await readinessFixture(t);
  const second = {
    slug: 'panel-service-upgrade', name: 'Panel & wiring', description: 'Synthetic second path.',
    durationMinutes: 60, hourlyRateCents: 17500, spreadPercent: 0,
    qualification: Array.from({ length: 12 }, (_, index) => ({
      question: 'Ready for step ' + (index + 1) + '?', why: 'Check access & timing.',
      qualifiesWhen: index % 2 ? 'yes' : 'no',
    })),
  };
  const { machine, rateCard } = compileServiceDefinition(second);
  portal.prepare(`INSERT INTO pricing_fsms(id,workspace_id,slug,vertical,name,description,current_version_id)
    VALUES ('fsm2','test-business',?,?,?,?,'version2')`).run(second.slug, machine.vertical, second.name, second.description);
  portal.prepare(`INSERT INTO pricing_fsm_versions(id,fsm_id,version_number,graph_json,status)
    VALUES ('version2','fsm2',1,?,'published')`).run(JSON.stringify(machine));
  portal.prepare(`INSERT INTO rate_card_versions(id,rate_card_id,version_number,rates_json,status)
    VALUES ('rate2','card',2,?,'published')`).run(JSON.stringify(rateCard));
  portal.prepare(`INSERT INTO workspace_service_revisions(id,workspace_id,slug,revision,rate_card_version_id,
      definition_json,publication_id,published_at,published_by)
    VALUES ('version2','test-business',?,1,'rate2',?,'release-test-2',datetime('now'),'tester')`)
    .run(second.slug, JSON.stringify(second));
  env.HIPOWER_SERVICE_RELEASES.publications[second.slug] = 'release-test-2';
  const view = await (await visit(review)).text();
  assert.match(view, /2 of 2 verified/);
  const panels = view.match(/<details data-bn="accordion" data-variant="default">[^]*?<\/details>/g);
  assert.equal(panels.length, 2);
  assert.match(panels[0], /Mapping 1 · Sample service/);
  assert.doesNotMatch(panels[0], /Ready for step|\$175/);
  assert.match(panels[1], /Mapping 2 · Panel &amp; wiring/);
  assert.match(panels[1], /Visit duration · 60 minutes[^]*Estimated price · \$175\.00</);
  assert.match(panels[1], /1\. Ready for step 1\?[^]*Check access &amp; timing\.[^]*If No, ask the next question/);
  assert.match(panels[1], /12\. Ready for step 12\?[^]*If Yes, show the estimate/);
  assert.equal(panels[1].match(/, ask the next question/g)?.length, 11);
  assert.equal(panels[1].match(/, show “This needs a review”/g)?.length, 12);
  assert.doesNotMatch(view, hidden);

  const source = env.GREENPUT_DB;
  env.GREENPUT_DB = { prepare: sql => ({ bind: (...args) => ({ all: async () => {
    const { results } = await source.prepare(sql).bind(...args).all();
    return { results: results.flatMap(row => row.slug === service ? [row, row] : [row]) };
  } }) }) };
  const ambiguous = await (await visit(review)).text();
  assert.match(ambiguous, /1 of 2 verified/);
  assert.match(ambiguous, /Mapping 1 · Status unavailable/);
  assert.ok(ambiguous.includes(panels[1]));
  const directory = await (await visit('/services')).text();
  for (const page of [directory, ambiguous]) {
    assert.match(page, /Panel &amp; wiring/);
    assert.doesNotMatch(page, /Sample service|Is the site accessible|\$142|ev-charger-install/);
  }
});
