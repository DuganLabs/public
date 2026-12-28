import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { listingFixture, host, origin, path, sample } from './_listing-claims.mjs';
import { afterReviewRead, seedQueues } from './listing-claims-queues.mjs';

test('056 is additive, idempotent and provisions no evidence or decisions', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const sql = file => readFileSync(new URL('../../../apps/greenput-platform/workspace/' + file, import.meta.url),
    'utf8').replaceAll('\r\n','\n').trim();
  const patch = sql('migrations/056-listing-claims.sql');
  const schema = sql('schema.sql');
  assert.ok(schema.includes(patch));
  db.exec(schema.replace(patch,''));
  db.exec(patch);
  db.exec(patch);
  for (const table of ['listing_claims','listing_claim_reviews']) {
    assert.equal(db.prepare('SELECT count(*) AS n FROM ' + table).get().n, 0);
  }
});

test('claims are opt-in on the exact primary-owner administration host with isolated storage', async t => {
  const { env, get, run, signed, open, store } = await listingFixture(t);
  delete env.VISITNORTHWOOD_CLAIMS_ENABLED;
  assert.equal((await get(path)).status, 404);
  assert.doesNotMatch(await (await get(host)).text(), /href="\/claims"/);
  env.VISITNORTHWOOD_CLAIMS_ENABLED = 'true';
  assert.match(await (await get(host)).text(), /href="\/claims"/);
  assert.equal((await run(path)).headers.get('location'), '/login');
  assert.equal((await get(path, await signed('other@example.com'))).status, 403);
  assert.equal((await get('admin.warrenmd.com/claims')).status, 404);
  assert.equal((await get(path + '?listing=anything')).status, 404);
  assert.equal((await get('visitnorthwood.com/claims')).status, 404);
  const page = await open();
  assert.match(page.html, /No claims to review/);
  assert.match(page.response.headers.get('cache-control'), /no-store/);
  assert.match(page.response.headers.get('x-robots-tag'), /noindex/);
  assert.equal(page.forms.length, 0);
  env.GREENPUT_DB = env.DB;
  assert.equal((await get(path)).status, 503);
  env.GREENPUT_DB = store.DB;
  env.ALLOW_PREVIEW_HOST = 'true';
  assert.equal((await get(path)).status, 403);
});

test('review uses one approved live listing, keeps the public surface unchanged and preserves withdrawal history', async t => {
  const { launch, review, open, store, get, env } = await listingFixture(t);
  await launch();
  const url = 'visitnorthwood.com/articles/' + sample.slug;
  const one = review(), two = review();
  const before = await get(url);
  assert.equal(before.status, 200);
  const page = await open();
  assert.equal(page.forms.length, 2);
  assert.match(page.html, /Sample workshop/);
  const form = page.forms.find(row => row.id === one.review_id);
  assert.equal((await page.send(form, { origin: 'https://example.com' })).status, 403);
  assert.equal((await page.send({ ...form, csrf: 'invalid' })).status, 403);
  assert.equal((await page.send({ ...form, email: 'nobody@example.com' })).status, 400);
  const attempts = await Promise.all(page.forms.map(input => page.send(input)));
  assert.deepEqual(attempts.map(r => r.status).sort(), [303,409]);
  const saved = () => store.db.prepare('SELECT * FROM listing_claims').all();
  assert.equal(saved().length, 1);
  assert.equal(saved()[0].recorded_by, env.GREENPUT_OWNER_ID);
  const active = await open();
  assert.match(active.html, /Claim verified/);
  assert.equal(active.forms.length, 1);
  const publicPage = await get(url);
  assert.equal(publicPage.headers.get('etag'), before.headers.get('etag'));
  const html = await publicPage.text();
  for (const value of [one.claimant_ref, two.claimant_ref, one.review_id, two.review_id,
    saved()[0].claim_id, 'Claim verified']) assert.ok(!html.includes(value));
  assert.equal((await active.send(active.forms[0])).status, 303);
  assert.equal((await active.send(active.forms[0])).status, 409);
  assert.equal(saved()[0].withdrawn_by, env.GREENPUT_OWNER_ID);
  const next = await open();
  assert.equal(next.forms.length, 1);
  assert.ok([one.review_id,two.review_id].includes(next.forms[0].id));
  assert.notEqual(next.forms[0].id, saved()[0].review_id);
  const original = page.forms.find(input => input.id === saved()[0].review_id);
  assert.equal((await page.send(original)).status, 409);
  const competing = page.forms.find(input => input.id === next.forms[0].id);
  const stale = await page.send(competing);
  assert.equal(stale.status, 409);
  assert.ok((await stale.text()).includes('Review listing claims'));
  assert.equal((await next.send(next.forms[0])).status, 303);
  assert.equal(saved().length, 2);
  for (const table of ['consumer_accounts','tenant_memberships','tenant_invitations']) {
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM ' + table).get().n, 0);
  }
});

test('evidence is specific to a visible business listing in one active release', async t => {
  const { publish, review, open, store } = await listingFixture(t);
  await publish('article', sample);
  await publish('article', { ...sample, slug: 'event', collection: 'event', subjectDate: '2096-02-29' });
  await publish('article', { ...sample, slug: 'scheduled', release: '2096-02-27T12:00' });
  await publish('publish', { version: 4 });
  const valid = review();
  assert.equal((await open()).forms.length, 0);
  await publish('launch');
  const invalid = [
    { tenant_id: valid.tenant_id + 1 }, { release_version: 3 }, { manifest_sha256: 'a'.repeat(64) },
    { listing_slug: 'missing' }, { listing_slug: 'event' }, { listing_slug: 'scheduled' },
    { approved_at: Date.now() + 60000 }, { revoked_at: Date.now() }, { expires_at: Date.now() - 1000 },
  ].map(review);
  for (const field of ['claimant_ref','review_id','listing_slug','manifest_sha256']) {
    assert.throws(() => review({ [field]: 'invalid/ref' }), /CHECK constraint/);
  }
  const page = await open();
  assert.deepEqual(page.forms.map(input => input.id), [valid.review_id]);
  for (const row of invalid) assert.ok(!page.html.includes(row.review_id));
  await publish('article', { ...sample, editing: sample.slug, title: 'Replacement title' });
  assert.equal((await open()).forms.length, 1);
  await publish('publish', { version: 5 });
  assert.equal((await page.send(page.forms[0])).status, 409);
  assert.equal((await open()).forms.length, 0);
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM listing_claims').get().n, 0);
});

test('decision buttons distinguish competing reviews on one listing without naming private references', async t => {
  const site = await listingFixture(t);
  await site.launch();
  const names = async () => {
    const { html, forms } = await site.open();
    const buttons = [...html.matchAll(/<button [^>]*aria-label="([^"]+)"[^>]*>Record verified claim<\/button>/g)];
    assert.equal(buttons.length, forms.length);
    return new Map(forms.map((form, i) => [form.id, buttons[i][1]]));
  };
  const first = site.review();
  const initial = (await names()).get(first.review_id);
  site.review({ claimant_ref: first.claimant_ref });
  const competing = await names();
  assert.equal(competing.get(first.review_id), initial);
  assert.equal(new Set(competing.values()).size, 2);
  for (const name of competing.values()) {
    assert.match(name, /^Record verified claim for \/articles\/test-listing, review [1-9]\d*$/);
  }
});

test('a corrected branch can be replaced without withdrawing a same-name claim for the same claimant', async t => {
  const { launch, publish, review, open, store } = await listingFixture(t);
  await launch();
  await publish('article', { ...sample, slug: 'other-workshop', place: 'South district' });
  await publish('publish', { version: 3 });
  const first = review();
  const second = review({ listing_slug: 'other-workshop', claimant_ref: first.claimant_ref });
  const pending = await open();
  assert.equal(pending.forms.length, 2);
  for (const form of pending.forms) assert.equal((await pending.send(form)).status, 303);
  const recorded = await open();
  assert.ok(recorded.html.includes(sample.place) && recorded.html.includes('South district'));
  assert.doesNotMatch(recorded.html, /Recorded place|Inactive claim/);

  await publish('article', { ...sample, editing: sample.slug, place: 'New square' });
  await publish('publish', { version: 4 });
  const replacement = review({ claimant_ref: first.claimant_ref });
  const stale = await open();
  assert.equal(stale.forms.length, 2);
  assert.doesNotMatch(stale.html, /Claim verified|New square|href="\/articles\//);
  assert.equal(stale.html.match(/>Recorded place</g)?.length, 2);
  assert.ok(stale.html.includes(sample.place) && stale.html.includes('South district'));
  assert.ok(!stale.html.includes(replacement.review_id));
  const labels = [...stale.html.matchAll(/<form [^>]*aria-label="([^"]+)"/g)].map(match => match[1]);
  for (const { listing_slug } of [first, second]) {
    assert.ok(stale.html.includes('>/articles/' + listing_slug + '<'));
    assert.ok(labels.includes('Withdraw claim for /articles/' + listing_slug + ', revision 3'));
  }
  const branch = stale.forms[labels.indexOf('Withdraw claim for /articles/test-listing, revision 3')];
  assert.equal((await stale.send(branch)).status, 303);
  assert.equal((await stale.send(branch)).status, 409);
  const next = await open();
  assert.match(next.html, /New square · Published revision 4/);
  assert.ok(next.html.includes('South district') && !next.html.includes(sample.place));
  const fresh = next.forms.find(form => form.id === replacement.review_id);
  assert.ok(fresh);
  assert.equal((await next.send(fresh)).status, 303);
  assert.deepEqual(store.db.prepare('SELECT review_id FROM listing_claims WHERE withdrawn_at IS NULL ORDER BY listing_slug')
    .all().map(row => row.review_id), [second.review_id, replacement.review_id]);
});

test('missing, corrupt or revoked history cannot substitute a place or block withdrawal', async t => {
  const site = await listingFixture(t);
  await site.launch();
  const evidence = site.review();
  const pending = await site.open();
  assert.equal((await pending.send(pending.forms[0])).status, 303);
  await site.publish('article', { ...sample, editing: sample.slug, place: 'New square' });
  await site.publish('publish', { version: 3 });
  const unavailable = async () => {
    const page = await site.open();
    assert.match(page.html, /Inactive claim/);
    assert.match(page.html, /Withdraw claim for \/articles\/test-listing, revision 2/);
    assert.match(page.html, />Recorded place<[\s\S]*?>Unavailable</);
    assert.doesNotMatch(page.html, /Claim verified|Example square|New square|href="\/articles\//);
    assert.deepEqual(page.forms.map(form => form.command), ['withdraw']);
    return page;
  };
  const mark = site.db.prepare('UPDATE tenant_site_configs SET published_at=? WHERE tenant_id=? AND version=2');
  const revision = site.db.prepare('SELECT * FROM tenant_site_configs WHERE tenant_id=? AND version=?');
  const published = revision.get(evidence.tenant_id, 2).published_at;
  mark.run(null, evidence.tenant_id);
  await unavailable();
  mark.run(published, evidence.tenant_id);
  const prepare = site.env.DB.prepare;
  // Emulate unavailable history, damaged bytes and a valid publication whose
  // digest differs from the original decision, without editing any manifest.
  const other = { ...revision.get(evidence.tenant_id, 3), version: 2, published_at: published };
  let result;
  const history = t.mock.method(site.env.DB, 'prepare', sql => {
    if (!sql.includes("c.status='archived'")) return prepare(sql);
    if (!result) throw new Error('history unavailable');
    return { bind: () => ({ all: () => ({ results: [result] }) }) };
  });
  await unavailable();
  result = { ...other, manifest_sha256: evidence.manifest_sha256 };
  await unavailable();
  result = other;
  await unavailable();
  history.mock.restore();
  assert.ok((await site.open()).html.includes(sample.place));
  site.store.db.prepare('UPDATE listing_claim_reviews SET revoked_at=? WHERE review_id=?').run(Date.now(), evidence.review_id);
  const revoked = await unavailable();
  assert.equal((await revoked.send(revoked.forms[0])).status, 303);
});

test('changed or revoked evidence invalidates the open form and later suppresses verified status', async t => {
  const { launch, review, open, store } = await listingFixture(t);
  await launch();
  const row = review();
  const first = await open();
  store.db.prepare('UPDATE listing_claim_reviews SET approved_at=approved_at-1 WHERE review_id=?').run(row.review_id);
  assert.equal((await first.send(first.forms[0])).status, 409);
  const fresh = await open();
  assert.equal((await fresh.send(fresh.forms[0])).status, 303);
  store.db.prepare('UPDATE listing_claim_reviews SET revoked_at=? WHERE review_id=?').run(Date.now(), row.review_id);
  const inactive = await open();
  assert.ok(inactive.html.includes('Inactive claim') && !inactive.html.includes('Claim verified'));
  assert.equal((await inactive.send(inactive.forms[0])).status, 303);
  const other = review();
  const pending = await open();
  store.db.prepare('UPDATE listing_claim_reviews SET revoked_at=? WHERE review_id=?').run(Date.now(), other.review_id);
  assert.equal((await pending.send(pending.forms[0])).status, 409);
  assert.equal((await open()).forms.length, 0);
});

for (const change of ['revoked', 'reassigned']) {
  test('evidence ' + change + ' between the review read and conditional write cannot record a claim', async t => {
    const site = await listingFixture(t);
    await site.launch();
    const row = site.review();
    const pending = await site.open();
    const { db, DB } = site.store;
    const prepare = DB.prepare;
    let injected = false;
    t.mock.method(DB, 'prepare', sql => {
      if (!injected && sql.includes('INSERT INTO listing_claims')) {
        injected = true;
        if (change === 'revoked') {
          db.prepare('UPDATE listing_claim_reviews SET revoked_at=? WHERE review_id=?').run(Date.now(), row.review_id);
        } else {
          db.prepare('UPDATE listing_claim_reviews SET claimant_ref=? WHERE review_id=?')
            .run('claimant_' + 'f'.repeat(16), row.review_id);
        }
      }
      return prepare(sql);
    });
    assert.equal((await pending.send(pending.forms[0])).status, 409);
    assert.ok(injected);
    assert.equal(db.prepare('SELECT count(*) n FROM listing_claims').get().n, 0);
    const fresh = await site.open();
    assert.equal(fresh.forms.length, change === 'revoked' ? 0 : 1);
    assert.ok(!fresh.html.includes(row.claimant_ref));
    assert.equal((await pending.send(pending.forms[0])).status, 409);
  });
}

test('while paused the owner can withdraw an inactive record without authorizing a replacement', async t => {
  const { launch, publish, review, open, store } = await listingFixture(t);
  await launch();
  review();
  const page = await open();
  assert.equal((await page.send(page.forms[0])).status, 303);
  review();
  await publish('pause');
  const paused = await open();
  assert.ok(paused.html.includes('Inactive claim') && !paused.html.includes('Claim verified'));
  assert.equal(paused.forms.length, 1);
  assert.equal(paused.forms[0].command, 'withdraw');
  assert.equal((await paused.send(paused.forms[0])).status, 303);
  assert.equal((await open()).forms.length, 0);
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM listing_claims WHERE withdrawn_at IS NOT NULL').get().n, 1);
});

test('expired evidence cannot create a claim from an already open form', async t => {
  const { launch, review, open, store } = await listingFixture(t);
  await launch();
  const expiry = Date.now() + 120000;
  review({ expires_at: expiry });
  const page = await open();
  const clock = t.mock.method(Date, 'now', () => expiry);
  assert.equal((await page.send(page.forms[0])).status, 409);
  assert.equal((await open()).forms.length, 0);
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM listing_claims').get().n, 0);
  clock.mock.restore();
});

for (const transition of ['pause and relaunch', 'replacement and rollback']) {
  test('a review form predating ' + transition + ' cannot record against the restored version', async t => {
    const site = await listingFixture(t);
    await site.launch();
    site.review();
    const original = await site.open();
    if (transition === 'pause and relaunch') {
      await site.publish('pause');
      await site.publish('launch');
    } else {
      await site.publish('article', { ...sample, editing: sample.slug, title: 'Replacement' });
      await site.publish('publish', { version: 3 });
      await site.publish('rollback', { version: 2 });
    }
    const stale = await original.send(original.forms[0]);
    assert.equal(stale.status, 409);
    assert.match(await stale.text(), /Review listing claims/);
    assert.equal(site.store.db.prepare('SELECT count(*) n FROM listing_claims').get().n, 0);
    const fresh = await site.open();
    assert.equal(fresh.forms.length, 1);
    assert.notEqual(fresh.forms[0].revision, original.forms[0].revision);
    assert.equal((await fresh.send(fresh.forms[0])).status, 303);
  });
}

function expireAfterReviewRead(t, site, expiry) {
  const clock = t.mock.method(Date, 'now', () => expiry - 1);
  afterReviewRead(t, site, () => clock.mock.mockImplementation(() => expiry));
}

test('evidence expiring during the queue read cannot be offered or described as verified', async t => {
  const site = await listingFixture(t);
  await site.launch();
  await site.publish('article', { ...sample, slug: 'other', title: 'Second listing' });
  await site.publish('publish', { version: 3 });
  const expiry = Date.now() + 60000;
  site.review({ expires_at: expiry });
  const pending = await site.open();
  assert.equal((await pending.send(pending.forms[0])).status, 303);
  const second = site.review({ expires_at: expiry, listing_slug: 'other' });
  expireAfterReviewRead(t, site, expiry);
  const page = await site.open();
  assert.equal(Date.now(), expiry);
  assert.deepEqual(page.forms.map(f => f.command), ['withdraw']);
  assert.match(page.html, /Inactive claim/);
  assert.doesNotMatch(page.html, /Claim verified/);
  assert.ok(!page.html.includes(second.claimant_ref));
  assert.equal((await page.send(page.forms[0])).status, 303);
});

async function queueScreen(site, url = '/claims', status = 200) {
  const response = await site.get(host + url);
  assert.equal(response.status, status);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.match(response.headers.get('x-robots-tag'), /noindex/);
  const html = await response.text();
  const forms = [...html.matchAll(/<form[^>]*>([\s\S]*?)<\/form>/g)].map(([, form]) =>
    Object.fromEntries([...form.matchAll(/name="([^"]+)" value="([^"]+)"/g)].map(([, k, v]) => [k, v])));
  const cookie = site.owner + '; ' + response.headers.get('set-cookie')?.split(';')[0];
  const post = (fields, target = '/claims') => site.run(host + target, {
    method: 'POST', headers: { cookie, origin }, body: new URLSearchParams(fields),
  });
  const links = new Map([...html.matchAll(/<a [^>]*href="(\/claims[^"]*)"[^>]*><div[^>]*><b>([^<]+)/g)]
    .map(([, href, label]) => [label, href.replaceAll('&amp;', '&').split('#')[0]]));
  for (const href of links.values()) assert.match(href,
    /^\/claims(?:\?(?:claims|reviews)=(?:older|newer)-\d+(?:&(?:claims|reviews)=(?:older|newer)-\d+)?)?$/);
  const records = command => forms.filter(form => form.command === command);
  return { html, post, links, claims: records('withdraw'), reviews: records('record') };
}

test('a pause during review cannot show old verified status or offer a new claim', async t => {
  const site = await listingFixture(t);
  await site.launch();
  await site.publish('article', { ...sample, slug: 'other', title: 'Second listing' });
  await site.publish('publish', { version: 3 });
  site.review();
  const first = await queueScreen(site);
  assert.equal((await first.post(first.reviews[0])).status, 303);
  site.review({ listing_slug: 'other' });
  afterReviewRead(t, site, () => site.publish('pause'));
  const stale = await queueScreen(site, '/claims', 409);
  assert.doesNotMatch(stale.html, /Claim verified|<form|claimant_|review_/);
  assert.equal(stale.links.get('Refresh listing claims'), '/claims');
  const fresh = await queueScreen(site, stale.links.get('Refresh listing claims'));
  assert.match(fresh.html, /Inactive claim/);
  assert.equal(fresh.reviews.length, 0);
  assert.equal(fresh.claims.length, 1);
  assert.equal((await fresh.post(fresh.claims[0])).status, 303);
});

test('restoring the same release during a queue read restarts only pending reviews', async t => {
  const site = await listingFixture(t);
  await site.launch();
  const expected = seedQueues(site, 9);
  const claims = (await queueScreen(site)).links.get('Older claims');
  const both = (await queueScreen(site, claims)).links.get('Older reviews');
  afterReviewRead(t, site, async () => {
    await site.publish('pause');
    await site.publish('launch');
  });
  const stale = await queueScreen(site, both, 409);
  assert.doesNotMatch(stale.html, /Claim verified|<form|claimant_|review_/);
  assert.equal(stale.links.get('Refresh listing claims'), claims);
  const fresh = await queueScreen(site, stale.links.get('Refresh listing claims'));
  assert.deepEqual(fresh.claims.map(row => row.id), expected.claims.slice(8));
  assert.deepEqual(fresh.reviews.map(row => row.id), expected.reviews.slice(0, 8));
});

test('an expired first page does not report an empty queue while older evidence awaits a decision', async t => {
  const site = await listingFixture(t);
  await site.launch();
  const expiry = Date.now() + 60000;
  const oldest = site.review({ approved_at: Date.now() - 10000 });
  for (let i = 0; i < 8; i++) site.review({ expires_at: expiry });
  expireAfterReviewRead(t, site, expiry);
  const stale = await queueScreen(site, '/claims', 409);
  assert.doesNotMatch(stale.html, /No claims to review|<form|claimant_|review_/);
  assert.equal(stale.links.get('Refresh listing claims'), '/claims');
  const fresh = await queueScreen(site, stale.links.get('Refresh listing claims'));
  assert.deepEqual(fresh.reviews.map(row => row.id), [oldest.review_id]);
});

test('expiry emptying an older review page restarts only reviews before showing any decisions', async t => {
  const site = await listingFixture(t);
  await site.launch();
  const expected = seedQueues(site, 9);
  const expiry = Date.now() + 60000;
  site.store.db.prepare('UPDATE listing_claim_reviews SET expires_at=? WHERE review_id=?')
    .run(expiry, expected.reviews[8]);
  const claims = (await queueScreen(site)).links.get('Older claims');
  const both = (await queueScreen(site, claims)).links.get('Older reviews');
  expireAfterReviewRead(t, site, expiry);
  const stale = await queueScreen(site, both, 409);
  assert.doesNotMatch(stale.html, /No claims to review|<form|claimant_|review_/);
  assert.equal(stale.links.get('Refresh listing claims'), claims);
  const fresh = await queueScreen(site, stale.links.get('Refresh listing claims'));
  assert.deepEqual(fresh.claims.map(row => row.id), expected.claims.slice(8));
  assert.deepEqual(fresh.reviews.map(row => row.id), expected.reviews.slice(0, 8));
});

test('a remaining review keeps its own decision form when the preceding review expires', async t => {
  const site = await listingFixture(t);
  await site.launch();
  const expiry = Date.now() + 60000;
  const current = site.review({ approved_at: Date.now() - 10000 });
  const expiring = site.review({ expires_at: expiry });
  expireAfterReviewRead(t, site, expiry);
  const page = await queueScreen(site);
  assert.deepEqual(page.reviews.map(row => row.id), [current.review_id]);
  assert.ok(!page.html.includes(expiring.claimant_ref));
  assert.equal((await page.post(page.reviews[0])).status, 303);
  assert.equal(site.store.db.prepare('SELECT review_id FROM listing_claims').get().review_id, current.review_id);
});

test('both queues traverse more than 50 tied rows without losing the other position or leaking references', async t => {
  const site = await listingFixture(t);
  await site.launch();
  const expected = seedQueues(site);
  // These sort ahead of every valid candidate but are ineligible.
  for (let i = 0; i < 60; i++) site.review({ approved_at: Date.now() - 100, listing_slug: 'unlisted-' + i });
  site.review({ approved_at: Date.now() - 100, manifest_sha256: 'f'.repeat(64) });
  site.review({ approved_at: Date.now() - 100, expires_at: 9000000000000000 });
  const ids = forms => forms.map(form => form.id);
  let page = await queueScreen(site);
  const checkPage = (key, index) => {
    assert.deepEqual(ids(page[key]), expected[key].slice(index * 8, index * 8 + 8));
    assert.equal(page.links.has('Older ' + key), index < 6);
    assert.equal(page.links.has('Newer ' + key), index > 0);
    assert.doesNotMatch(page.html, /unlisted-/);
  };
  for (const [key, other, position] of [['claims', 'reviews', 0], ['reviews', 'claims', 6]]) {
    for (let i = 0; i <= 6; i++) {
      if (i) page = await queueScreen(site, page.links.get('Older ' + key));
      checkPage(key, i);
      checkPage(other, position);
    }
  }
  const last = page;
  for (const [key, other, position] of [['claims', 'reviews', 6], ['reviews', 'claims', 0]]) {
    for (let i = 5; i >= 0; i--) {
      page = await queueScreen(site, page.links.get('Newer ' + key));
      checkPage(key, i);
      checkPage(other, position);
    }
  }
  assert.equal((await last.post(last.claims.at(-1))).status, 303);
  assert.equal((await last.post(last.claims.at(-1))).status, 409);
  assert.equal((await last.post(last.reviews.at(-1))).status, 303);
  assert.equal((await last.post(last.reviews[0])).status, 409);
  const db = site.store.db;
  assert.equal(db.prepare('SELECT claim_id FROM listing_claims WHERE withdrawn_at IS NOT NULL').get().claim_id,
    expected.claims.at(-1));
  assert.equal(db.prepare('SELECT review_id FROM listing_claims WHERE listing_slug=?').get(sample.slug).review_id,
    expected.reviews.at(-1));
});

test('new arrivals cannot shift older results and changed queues offer a scoped restart', async t => {
  const site = await listingFixture(t);
  await site.launch();
  const expected = seedQueues(site, 10);
  const first = await queueScreen(site);
  const older = first.links.get('Older claims');
  const second = await queueScreen(site, older);
  const combined = second.links.get('Older reviews');
  site.review({ approved_at: Date.now() });
  assert.equal((await first.post(first.claims[0])).status, 303);
  const unchanged = await queueScreen(site, combined);
  assert.deepEqual(unchanged.reviews.map(row => row.id), expected.reviews.slice(8));
  assert.deepEqual(unchanged.claims.map(row => row.id), expected.claims.slice(8));
  const head = await site.run(host + combined, { method: 'HEAD', headers: { cookie: site.owner } });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  site.store.db.prepare('UPDATE listing_claim_reviews SET revoked_at=? WHERE review_id=?')
    .run(Date.now(), expected.reviews[7]);
  const stale = await queueScreen(site, combined, 409);
  assert.doesNotMatch(stale.html, /<form|claimant_|review_/);
  assert.equal(stale.links.get('Refresh listing claims'), older);
  const restored = await queueScreen(site, stale.links.get('Refresh listing claims'));
  assert.deepEqual(restored.claims.map(row => row.id), expected.claims.slice(8));
  await site.publish('pause');
  const paused = await queueScreen(site, older);
  assert.equal(paused.reviews.length, 0);
  assert.equal((await paused.post(paused.claims[0])).status, 303);
  assert.equal((await paused.post(paused.claims[1])).status, 303);
  const emptied = await queueScreen(site, older, 409);
  assert.equal(emptied.links.get('Refresh listing claims'), '/claims');
});

test('page navigation rejects noncanonical inputs, foreign anchors and POST destinations', async t => {
  const site = await listingFixture(t);
  await site.launch();
  const row = site.review();
  site.review({ tenant_id: row.tenant_id + 1 });
  seedQueues(site, 9);
  for (const query of ['claims=older-0', 'reviews=older-01', 'reviews=older-1&reviews=newer-1',
    'reviews=', 'reviews=1', 'claims=older-9007199254740992', 'claims=%6Flder-1', 'claims=newer-1&',
    'claims=older-1&other=1', 'reviews=' + row.review_id, 'claims=earlier-2']) {
    assert.equal((await site.get(path + '?' + query)).status, 404, query);
  }
  for (const target of ['/claims?reviews=older-2', '/claims?claims=older-50000']) {
    const missing = await queueScreen(site, target, 409);
    assert.doesNotMatch(missing.html, /<form|claimant_|review_/);
  }
  const current = await queueScreen(site);
  const target = current.links.get('Older claims');
  assert.equal((await site.get(host + target, await site.signed('other@example.com'))).status, 403);
  assert.equal((await current.post(current.claims[0], target)).status, 404);
  assert.equal(site.store.db.prepare('SELECT count(*) n FROM listing_claims WHERE withdrawn_at IS NOT NULL').get().n, 0);
});

test('published holds exclude a directory listing even with fresh evidence for that exact revision', async t => {
  const x = await listingFixture(t);
  await x.launch();
  x.review();
  const before = await x.open();
  assert.equal((await x.send('hold', { slug:sample.slug }, x.editor + '/articles')).status, 303);
  assert.equal((await x.open()).forms.length, 1);
  await x.publish('publish', { version: 3 });
  x.review();
  assert.equal((await x.run('visitnorthwood.com/directory')).status, 404);
  assert.equal((await x.open()).forms.length, 0);
  assert.equal((await before.send(before.forms[0])).status, 409);
  assert.equal(x.store.db.prepare('SELECT count(*) n FROM listing_claims').get().n, 0);
});

test('public discovery follows editorial visibility and cannot disclose claim evidence or status', async t => {
  const x = await listingFixture(t);
  await x.launch();
  for (const fields of [
    { slug: 'unlisted-entry', title: 'Unlisted business', listing: 'unlisted' },
    { slug: 'future-entry', title: 'Scheduled business', release: '2096-02-27T12:00' },
    { slug: 'held-entry', title: 'Withheld business' },
    { slug: 'public-event', title: 'Public gathering', collection: 'event', subjectDate: '2096-02-29' },
  ]) await x.publish('article', { ...sample, ...fields });
  assert.equal((await x.send('hold',{slug:'held-entry'},x.editor+'/articles')).status,303);
  await x.publish('publish', { version: 7 });
  for (const listing_slug of ['unlisted-entry','future-entry','held-entry','public-event']) x.review({ listing_slug });
  x.review({ revoked_at: Date.now() });
  x.review({ expires_at: Date.now() - 100 });
  assert.deepEqual((await x.open()).forms, []);
  const publicPage = async route => {
    const page = await x.run('visitnorthwood.com' + route);
    assert.equal(page.status, 200, route);
    const text = await page.text();
    assert.doesNotMatch(text, /claimant_[a-f0-9]|review_[a-f0-9]|Claim verified|Inactive claim/);
    return text;
  };
  for (const route of ['/', '/articles', '/directory', '/events', '/sitemap.xml', '/feed.xml']) {
    const body = await publicPage(route);
    assert.doesNotMatch(body, /unlisted-entry|future-entry|held-entry|Unlisted business|Scheduled business|Withheld business/);
    if (route === '/events') {
      assert.match(body, /public-event/);
      assert.doesNotMatch(body, /test-listing/);
    } else {
      assert.match(body, /test-listing/);
      if (route === '/directory') assert.doesNotMatch(body, /public-event/);
    }
  }
  assert.match(await publicPage('/articles/unlisted-entry'), /<meta name="robots" content="noindex">/);
  for (const slug of ['future-entry', 'held-entry']) {
    assert.equal((await x.run('visitnorthwood.com/articles/' + slug)).status, 404);
  }
});
