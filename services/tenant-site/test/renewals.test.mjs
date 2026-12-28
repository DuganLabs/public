import test from 'node:test';
import assert from 'node:assert/strict';
import { renewalFixture, host, path, migration } from './_renewals.mjs';

const sample = { label: 'Example plan', date: '2028-02-29' };

test('the renewal calendar is disabled by default and limited to a distinct household database and primary owner', async t => {
  const { env, get, run, owner, signed, home, calendar, db, business } = await renewalFixture(t);
  calendar.exec(migration);
  for (const unrelated of [db, business.db]) {
    assert.equal(unrelated.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='household_renewals'").get().n, 0);
  }
  delete env.HOUSEHOLD_RENEWALS_ENABLED;
  assert.equal((await get(path)).status, 404);
  for (const icon of ['/favicon.svg','/favicon.ico','/favicon-light.png','/favicon-dark.png']) {
    const image=await get(host+icon);assert.equal(image.status,200);assert.match(image.headers.get('content-type'),/^image\//);assert.equal(image.headers.get('set-cookie'),null);
  }
  const projects=await get(host+'/projects');
  assert.equal(projects.status,200);
  assert.ok(!(await projects.text()).includes('href="/renewals"'));
  env.HOUSEHOLD_RENEWALS_ENABLED = 'true';
  assert.ok((await (await get(host+'/projects')).text()).includes('href="/renewals"'));
  assert.equal((await run(path)).headers.get('location'), '/owner/login');
  assert.equal((await get(path, await signed('other@example.com'))).status, 403);
  assert.equal((await run(path, { method: 'PUT', headers: { cookie: owner } })).status, 405);
  for (const url of ['admin.theduganhouse.com/renewals','theduganhouse.com/renewals','admin.greenput.com/renewals',
    path + '?id=anything', path + '?page=0', path + '?history=1&page=2']) assert.equal((await get(url)).status, 404);
  for (const source of [env.DB, env.GREENPUT_DB, undefined, { prepare() { throw new Error('private failure'); } }]) {
    env.HOUSEHOLD_DB = source;
    const response = await get(path);
    assert.equal(response.status, 503);
    assert.ok(!(await response.text()).includes('private failure'));
  }
  env.HOUSEHOLD_DB = home;
  env.ALLOW_PREVIEW_HOST = 'true';
  assert.equal((await get(path)).status, 403);
});

test('date changes, confirmations and terminal stop append history and reject stale forms', async t => {
  const { open, changes, env, get } = await renewalFixture(t);
  const entry = await open();
  assert.match(entry.response.headers.get('cache-control'), /no-store/);
  assert.match(entry.response.headers.get('x-robots-tag'), /noindex/);
  assert.match(entry.response.headers.get('set-cookie'), /HttpOnly; Secure; SameSite=Strict/);
  const created = await entry.submit('add', sample);
  assert.equal(created.status, 303);
  assert.equal(created.headers.get('location'), '/renewals');
  assert.equal((await entry.submit('add', sample)).status, 409);
  const first = await open();
  assert.ok(first.html.includes('2028-02-29'));
  const attempts = await Promise.all([first.submit('update', { date: '2028-03-12' }),
    first.submit('update', { date: '2028-03-13' })]);
  assert.deepEqual(attempts.map(r => r.status).sort(), [303,409]);
  assert.equal((await first.submit('stop')).status, 409);
  const edited = await open();
  assert.equal((await edited.submit('confirm')).status, 303);
  const confirmed = await open();
  assert.ok(confirmed.html.includes('Confirmed') && !confirmed.forms.some(row => row.command === 'confirm'));
  assert.equal((await confirmed.submit('update', { date: changes().at(-1).next_date })).status, 409);
  assert.equal((await confirmed.submit('stop')).status, 303);
  assert.equal((await confirmed.submit('update', { date: '2028-04-12' })).status, 409);
  assert.ok(!(await open()).html.includes(sample.label));
  const history = await open('?history=1');
  assert.ok(history.html.includes('Date confirmed') && history.html.includes('Tracking stopped'));
  assert.equal(history.forms.length, 0);
  const rows = changes();
  assert.deepEqual(rows.map(x => [x.revision,x.action]), [[1,'add'],[2,'update'],[3,'confirm'],[4,'stop']]);
  assert.ok(rows.every(row => row.owner_id === env.GREENPUT_OWNER_ID && row.entry_id === rows[0].entry_id));
  assert.ok(!history.html.includes(rows[0].entry_id) && !history.html.includes(env.GREENPUT_OWNER_ID));
  assert.ok(rows.slice(1).every(row => row.next_date === rows[1].next_date));
  for (const url of ['theduganhouse.com','admin.theduganhouse.com/projects','admin.duganlabs.com/projects']) {
    assert.ok(!(await (await get(url)).text()).includes(sample.label));
  }
});

test('forms require a matching origin and token, known fields, valid calendar days and short service labels', async t => {
  const { open, owner, changes } = await renewalFixture(t);
  const entry = await open();
  assert.equal((await entry.submit('add', sample, { origin: 'https://theduganhouse.com' })).status, 403);
  assert.equal((await entry.submit('add', sample, { cookie: owner })).status, 403);
  assert.equal((await entry.submit('add', { ...sample, csrf: 'other' })).status, 403);
  assert.equal((await entry.submit('add', { ...sample, amount: '1' })).status, 400);
  assert.equal((await entry.submit('add', { ...sample, label: 'x'.repeat(1300) })).status, 413);
  for (const label of ['<b>markup</b>','x@example.com','Plan 12345678',' '.repeat(3),'A'.repeat(61)]) {
    const rejected = await entry.submit('add', { ...sample, label });
    assert.equal(rejected.status, 422);
    assert.ok((await rejected.text()).includes('aria-invalid="true"'));
  }
  for (const date of ['0000-01-01','2027-02-29','2100-02-29','2028-04-31','2026-13-01',
    '2028-02-29T00:00:00Z','2028-02-29+03:00','2028-2-29']) {
    assert.equal((await entry.submit('add', { ...sample, date })).status, 422, date);
  }
  assert.equal(changes().length, 0);
  assert.equal((await entry.submit('add', { ...sample, date: '2000-02-29' })).status, 303);
  const current = await open();
  assert.equal((await current.submit('update', { date: '2027-02-29' })).status, 422);
  assert.equal(changes()[0].next_date, '2000-02-29');
  assert.equal(changes().length, 1);
});

test('owner scope, date order and history pagination stay private', async t => {
  const { env, open, changes } = await renewalFixture(t);
  for (let index = 12; index >= 1; index--) {
    const row = { label: 'Example ' + index, date: '2031-02-' + String(index).padStart(2,'0') };
    assert.equal((await (await open()).submit('add', row)).status, 303);
  }
  const first = await open();
  assert.ok(first.html.indexOf('2031-02-01') < first.html.indexOf('2031-02-02'));
  assert.ok(first.html.includes('?page=2') && !first.html.includes('2031-02-11'));
  assert.ok((await open('?page=2')).html.includes('2031-02-11'));
  assert.ok((await open('?history=1')).html.includes('?history=2'));
  assert.ok((await open('?history=2')).html.includes('2031-02-12'));
  env.GREENPUT_OWNER_ID = 'different-test-owner';
  assert.ok(!(await open()).html.includes('2031-02-01'));
  assert.ok(!(await open('?history=1')).html.includes('2031-02-01'));
  assert.equal((await first.submit('stop')).status, 409);
  assert.equal(changes().length, 12);
});

test('a correction, a rejected date and a confirmation follow the entry across pages', async t => {
  t.mock.method(Date, 'now', () => Date.parse('2028-02-29T00:01:00Z'));
  const { open, changes, env } = await renewalFixture(t);
  const add = async (label, date) => (await open()).submit('add', { label, date });
  for (let day = 1; day <= 10; day++) {
    assert.equal((await add('Past ' + day, '2028-01-' + String(day).padStart(2, '0'))).status, 303);
  }
  const added = await add('Today plan', '2028-02-29');
  assert.equal(added.headers.get('location'), '/renewals?page=2');
  const today = await open('?page=2');
  const first = await open();
  assert.match(first.html, /Review 2028-02-29 on page 2/);
  assert.ok(first.html.includes('href="/renewals?page=2#subscription-11"'));
  assert.doesNotMatch(today.html, /Review 2028-02-29/);
  assert.ok(today.html.includes('id="subscription-11" tabindex="-1">Today plan</span>'));
  const edited = await first.submit('update', { date: '2028-06-30' });
  assert.equal(edited.headers.get('location'), '/renewals?page=2');
  const corrected = await open();
  assert.match(corrected.html, /Today · 2028-02-29/);
  assert.ok(corrected.html.includes('href="#subscription-11"'));
  assert.doesNotMatch(corrected.html, /Review 2028-02-29 on page 2/);
  const second = await open('?page=2');
  assert.match(second.html, /Upcoming · 2028-06-30/);
  // The invalid attempt still came from the original page. Rediscover its
  // field on the new page, keeping the valid corrected date intact.
  const invalid = await first.submit('update', { date: '2028-06-31' });
  assert.equal(invalid.status, 422);
  const rejected = await invalid.text();
  assert.match(rejected, /Update date for Past 1"[\s\S]+?aria-invalid="true"/);
  assert.match(rejected, /value="2028-06-30"/);
  const confirmed = await second.submit('confirm');
  assert.equal(confirmed.headers.get('location'), '/renewals?page=2');
  const checked = await open('?page=2');
  assert.match(checked.html, /2028-06-30 · Confirmed/);
  assert.equal((await second.submit('confirm')).status, 409);
  assert.equal((await checked.submit('update', { date: '2028-01-01' })).headers.get('location'), '/renewals');
  assert.doesNotMatch((await open()).html, /Confirmed/);
  assert.equal((await today.submit('stop')).status, 303);
  const after = await open();
  assert.doesNotMatch(after.html, /Review 2028-02-29/);
  assert.equal(changes().length, 15);
  const history = await open('?history=1');
  assert.match(history.html, /From 2028-01-01 to 2028-06-30/);
  assert.match(history.html, /From 2028-06-30 to 2028-01-01/);
  env.GREENPUT_OWNER_ID = 'another-test-owner';
  assert.equal((await second.submit('confirm')).status, 409);
  for (const url of ['', '?page=2', '?history=1']) {
    assert.doesNotMatch((await open(url)).html, /Today plan|Past 1|2028-06-30|2028-02-29/);
  }
});

test('a stale confirmation finds the moved subscription among duplicate names without repeating the change', async t => {
  const { calendar, env, open, changes } = await renewalFixture(t);
  const seed = calendar.prepare("INSERT INTO household_renewals VALUES (?,?,1,'add','Sample plan','2028-02-29',?)");
  for (let n = 1; n <= 14; n++) seed.run(env.GREENPUT_OWNER_ID, String(n).padStart(32, '0'), n);
  const stale = await open();
  const current = await open();
  assert.equal((await current.submit('update', { date: '2028-03-12' })).status, 303);
  const expected = changes();
  const response = await stale.submit('confirm');
  assert.equal(response.status, 409);
  assert.match(response.headers.get('cache-control'), /no-store/);
  const conflict = await response.text();
  assert.match(conflict, /No change was saved/);
  assert.match(conflict, /href="\/renewals\?page=2#subscription-1"[^>]*>[\s\S]*?Review subscription 1<[^]*?Sample plan · 2028-03-12/);
  assert.doesNotMatch(conflict, /Review subscription (?:11|12|13|14)<|aria-invalid="true"/);
  assert.deepEqual(changes(), expected);
  const second = await open('?page=2');
  const target = second.forms.find(row => row.command === 'stop' && row.id === stale.forms[0].id);
  assert.ok(target);
  assert.equal((await second.submit('stop', target)).status, 303);
  const stopped = await stale.submit('confirm');
  assert.equal(stopped.status, 409);
  assert.doesNotMatch(await stopped.text(), /Review subscription 1<|#subscription-1"/);
  assert.equal(changes().length, expected.length + 1);
});

test('a stale action on a stopped renewal leads only to its history, never the next matching renewal', async t => {
  const { calendar, env, open, changes } = await renewalFixture(t);
  const seed = calendar.prepare('INSERT INTO household_renewals VALUES (?,?,?,?,?,?,?)');
  const id = n => String(n).padStart(32, '0');
  seed.run(env.GREENPUT_OWNER_ID, id(1), 1, 'add', 'Past service', '2000-01-01', 1);
  seed.run(env.GREENPUT_OWNER_ID, id(2), 1, 'add', 'Twin plan', '2099-03-11', 2);
  seed.run(env.GREENPUT_OWNER_ID, id(3), 1, 'add', 'Twin plan', '2099-03-11', 3);
  seed.run('other-owner', id(2), 1, 'add', 'Unrelated', '2098-01-01', 4);
  seed.run('other-owner', id(2), 2, 'stop', 'Unrelated', '2098-01-01', 5);
  const stale = await open();
  const current = await open();
  const target = (page, command) => page.forms.find(row => row.id === id(2) && row.command === command);
  assert.equal((await current.submit('stop', target(current, 'stop'))).status, 303);
  const saved = changes();
  for (const command of ['confirm', 'update', 'stop']) {
    const response = await stale.submit(command, { ...target(stale, command),
      ...(command === 'update' ? { date: '2099-04-11' } : {}) });
    assert.equal(response.status, 409);
    assert.match(response.headers.get('cache-control'), /no-store/);
    const html = await response.text();
    assert.match(html, /No change was saved\. Tracking has stopped for this subscription\./);
    assert.match(html, /href="\/renewals\?subscription=2"[^>]*>[^]*?View history for subscription 2<[^]*?Twin plan · 2099-03-11/);
    assert.doesNotMatch(html, /<form|#subscription-|Next renewal|try again|Unrelated|2098-01-01/);
    assert.ok(!html.includes(id(2)) && !html.includes(env.GREENPUT_OWNER_ID));
  }
  const review = await open('?subscription=2');
  assert.match(review.html, /Subscription 2 · Tracking stopped\. Last date 2099-03-11/);
  assert.doesNotMatch(review.html, /<form|Unrelated|2098-01-01/);
  assert.match((await open()).html, /href="#subscription-3"/);
  env.GREENPUT_OWNER_ID = 'no-such-entry';
  const unknown = await stale.submit('confirm', target(stale, 'confirm'));
  assert.equal(unknown.status, 409);
  assert.doesNotMatch(await unknown.text(), /View history for subscription|Twin plan|Unrelated|2099-03-11|Tracking has stopped/);
  assert.deepEqual(changes(), saved);
});

test('equal dates, stopped entries and matching private identifiers cannot change the owner’s page or history', async t => {
  const { calendar, env, open, changes } = await renewalFixture(t);
  const seed = calendar.prepare('INSERT INTO household_renewals VALUES (?,?,?,?,?,?,?)');
  const id = n => String(n).padStart(32, '0');
  for (let n = 11; n >= 1; n--) seed.run(env.GREENPUT_OWNER_ID, id(n), 1, 'add', 'Plan', '2096-01-01', n);
  seed.run('other-owner', id(11), 1, 'add', 'Different plan', '2000-05-01', 20);
  seed.run('other-owner', id(11), 2, 'confirm', 'Different plan', '2000-05-01', 21);
  // The addition order is the reverse of the initial calendar sort.
  const initial = await open();
  for (let n = 2; n <= 11; n++) {
    assert.ok(initial.html.includes('id="subscription-' + n + '" tabindex="-1">Plan · Subscription ' + n + '</span>'));
    for (const action of ['Update date', 'Confirm date', 'Stop tracking']) {
      assert.ok(initial.html.includes('aria-label="' + action + ' for Plan · Subscription ' + n + '"'));
      assert.ok(initial.html.includes('>' + action + ' for #' + n + '</button>'));
    }
    assert.ok(initial.html.includes('Next renewal date for #' + n + ' (required)'));
  }
  const second = await open('?page=2');
  assert.equal(second.forms[0].id, id(11));
  // No dates are past. The first entry by calendar order was added last.
  assert.ok(second.html.includes('href="/renewals#subscription-11"'));
  assert.match(second.html, /Plan · Subscription 1<\/span>/);
  assert.equal((await second.submit('confirm')).headers.get('location'), '/renewals?page=2#subscription-1');
  const confirmed = await open('?page=2');
  assert.equal((await confirmed.submit('update', { date: '2095-12-31' })).headers.get('location'), '/renewals#subscription-1');
  const history = await open('?history=1');
  assert.match(history.html, /From 2096-01-01 to 2095-12-31/);
  assert.doesNotMatch(history.html, /Different plan|2000-05-01/);
  const first = await open();
  assert.equal(first.forms[0].id, id(11));
  assert.ok((await open('?page=2')).html.includes('href="/renewals#subscription-1"'));
  assert.match(first.html, /id="subscription-1" tabindex="-1">Plan · Subscription 1<\/span>/);
  assert.match((await open('?subscription=1')).html, /href="\/renewals#subscription-1"[^>]*>Calendar/);
  assert.equal((await first.submit('stop')).status, 303);
  assert.match((await open('?subscription=1')).html, /href="\/renewals"[^>]*>Calendar/);
  assert.doesNotMatch((await open()).html, /\?page=2|2095-12-31/);
  assert.equal(changes().filter(row => row.owner_id === 'other-owner').length, 2);
});

test('an unavailable position lookup after commit still redirects without duplicating a save', async t => {
  const { home, open, changes } = await renewalFixture(t);
  const page = await open();
  const prepare = home.prepare;
  let interrupted = false;
  home.prepare = sql => {
    if (sql.includes('AS calendar_position')) {
      interrupted = true;
      throw new Error('unavailable');
    }
    return prepare(sql);
  };
  const response = await page.submit('add', sample);
  assert.ok(interrupted);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/renewals');
  assert.equal(changes().length, 1);
  assert.match((await open()).html, /Example plan/);
});

test('UTC date comparison changes on the day boundary without changing the recorded date', async t => {
  const before = Date.parse('2028-02-29T23:59:59.999Z');
  const clock = t.mock.method(Date, 'now', () => before);
  const { open, changes } = await renewalFixture(t);
  assert.equal((await (await open()).submit('add', sample)).status, 303);
  assert.ok((await open()).html.includes('Today · 2028-02-29'));
  clock.mock.mockImplementation(() => before + 1);
  assert.ok((await open()).html.includes('Past date · 2028-02-29'));
  assert.equal(changes()[0].next_date, '2028-02-29');
});

test('one subscription keeps its timeline across tied timestamps, page moves and a stop', async t => {
  const { calendar, env, open, get, changes } = await renewalFixture(t);
  const insert = calendar.prepare('INSERT INTO household_renewals VALUES (?,?,?,?,?,?,?)');
  const own = env.GREENPUT_OWNER_ID;
  const id = n => String(n).padStart(32, '0');
  const add = (n, date) => insert.run(own, id(n), 1, 'add', 'Plan', date, 100);
  insert.run('unrelated', id(1), 1, 'add', 'Separate plan', '2001-01-01', 100);
  add(1, '2030-02-01');
  for (let n = 2; n <= 11; n++) add(n, '2029-01-01');
  for (let n = 2; n <= 12; n++) {
    insert.run(own, id(1), n, 'update', 'Plan', '2030-02-' + String(n).padStart(2,'0'), 100);
  }
  insert.run('unrelated', id(1), 2, 'update', 'Separate plan', '2001-05-04', 100);
  const old = await open('?page=2');
  const selected = '?subscription=1';
  assert.match(old.html, /href="\/renewals\?subscription=1"/);
  const detail = await open(selected);
  assert.match(detail.html, /href="\/renewals\?page=2#subscription-1"/);
  assert.match(detail.html, /From 2030-02-02 to 2030-02-03/);
  assert.match(detail.html, /subscription=1&amp;older=3/);
  assert.equal((detail.html.match(/Date updated/g) ?? []).length, 10);
  assert.doesNotMatch(detail.html, /2029-01-01|Separate plan|2001-05-04|<form|<script/);
  assert.ok(!detail.html.includes(id(1)) && !detail.html.includes(own));
  assert.equal((await old.submit('update', { date: '2028-12-31' })).status, 303);
  assert.match((await open(selected)).html, /href="\/renewals#subscription-1"[^>]*>Calendar/);
  const moved = await open();
  assert.equal((await moved.submit('stop')).status, 303);
  assert.equal((await old.submit('confirm')).status, 409);
  const stopped = await open(selected);
  assert.match(stopped.html, /Tracking stopped/);
  assert.match(stopped.html, /From 2030-02-12 to 2028-12-31/);
  assert.doesNotMatch(stopped.html, /<form|Reopen|Confirm date|Update date/);

  // The first page captured before the move still leads to the next two
  // changes, even though another tab added two newer revisions.
  const tail = await open(selected + '&older=3');
  assert.match(tail.html, /From 2030-02-01 to 2030-02-02/);
  assert.match(tail.html, /Added/);
  assert.doesNotMatch(tail.html, /Date updated[\s\S]*Date updated/);
  assert.match(tail.html, /subscription=1&amp;newer=2/);
  const middle = await open(selected + '&newer=2');
  assert.equal((middle.html.match(/Date updated/g) ?? []).length, 10);
  assert.match(middle.html, /subscription=1&amp;newer=12/);
  assert.match(middle.html, /subscription=1&amp;older=3/);
  assert.match(middle.html, /Change 3 · Date updated[\s\S]*More changes[\s\S]*>Newer<[\s\S]*>Older</);
  assert.doesNotMatch(middle.html.split('</header>')[0], /&amp;(older|newer)=/);
  const latest = await open(selected + '&newer=12');
  assert.match(latest.html, /Tracking stopped/);
  assert.match(latest.html, /subscription=1&amp;older=13/);
  assert.doesNotMatch(latest.html, /&amp;newer=/);
  const feed = await open('?history=2');
  assert.match(feed.html, /subscription=1&amp;from=4"/);
  const from = selected + '&from=4';
  assert.match((await open(from)).html, /href="\/renewals\?history=2"/);
  for (let n = 12; n <= 21; n++) add(n, '2028-12-31');
  const later = await open(from);
  assert.match(later.html, /href="\/renewals\?history=3"/);
  assert.match(later.html, /subscription=1&amp;from=4&amp;older=5/);
  assert.match((await open(from + '&older=5')).html, /href="\/renewals\?history=3"/);
  assert.equal((await get(path + selected + '&from=15')).status, 404);
  assert.equal(changes().length, 36);
});

test('a change selected far back in History can be read directly while review still opens newest first', async t => {
  const { calendar, env, open, changes } = await renewalFixture(t);
  const insert = calendar.prepare('INSERT INTO household_renewals VALUES (?,?,?,?,?,?,?)');
  const append = n => insert.run(env.GREENPUT_OWNER_ID, '1'.repeat(32), n, n === 1 ? 'add' : 'update',
    'Sample service', '2031-04-' + String(n).padStart(2, '0'), 100);
  for (let n = 1; n <= 24; n++) append(n);
  const feed = await open('?history=3');
  assert.match(feed.html, /href="\/renewals\?subscription=1&amp;from=2"/);
  const selected = '?subscription=1&from=2';
  const first = await open(selected);
  assert.match(first.html, /Change 24 · Date updated[\s\S]*Change 15 · Date updated/);
  assert.match(first.html, /href="\/renewals\?subscription=1&amp;from=2&amp;older=3"[^>]*>[\s\S]*?Show change 2</);
  assert.match(first.html, /subscription=1&amp;from=2&amp;older=15/);
  assert.doesNotMatch((await open('?subscription=1&from=15')).html, /Show change/);
  assert.doesNotMatch((await open('?subscription=1')).html, /Show change|Selected in History/);
  // A newer correction does not move the link's target.
  append(25);
  const target = await open(selected + '&older=3');
  assert.match(target.html, /Next date 2031-04-25/);
  assert.match(target.html, /Change 2 · Date updated[\s\S]*Selected in History · From 2031-04-01 to 2031-04-02/);
  assert.doesNotMatch(target.html, /Show change|<form|<script/);
  assert.match(target.html, /href="\/renewals\?history=3"/);
  assert.match(target.html, /subscription=1&amp;from=2&amp;newer=2/);
  assert.equal(changes().length, 25);
});

test('focused reviews stay scoped to the current owner, host and store and reject invalid controls', async t => {
  const { calendar, env, open, get, run, owner, signed, changes } = await renewalFixture(t);
  const selected = '?subscription=1';
  const review = path + selected;
  assert.equal((await get(review)).status, 404);
  const initial = await open();
  assert.equal((await initial.submit('add', sample)).status, 303);
  const id = changes()[0].entry_id;
  calendar.prepare("INSERT INTO household_renewals VALUES (?,?,1,'add','Other plan','2004-01-20',10)").run('other', id);
  const head = await run(review, { method: 'HEAD', headers: { cookie: owner } });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.match(head.headers.get('cache-control'), /no-store/);
  assert.match(head.headers.get('x-robots-tag'), /noindex/);
  assert.equal((await run(review)).headers.get('location'), '/owner/login');
  assert.equal((await get(review, await signed('other@example.com'))).status, 403);
  assert.equal((await get('admin.theduganhouse.com/renewals' + selected)).status, 404);
  for (const query of ['?subscription=0','?subscription=2','?subscription=01','?subscription=' + id,
    selected + '&from=0', selected + '&older=1', selected + '&newer=1', selected + '&older=2',
    selected + '&page=1', selected + '&newer=1&older=1', selected + '&subscription=2']) {
    assert.equal((await get(path + query)).status, 404, query);
  }
  assert.equal((await run(review, { method: 'POST', headers: { cookie: owner } })).status, 404);
  assert.doesNotMatch((await open(selected)).html, /Other plan|2004-01-20/);
  env.GREENPUT_OWNER_ID = 'no-entries';
  assert.equal((await get(review)).status, 404);
  env.GREENPUT_OWNER_ID = 'other';
  const other = await open(selected);
  assert.match(other.html, /Other plan/);
  assert.doesNotMatch(other.html, /Example plan|2028-02-29/);
  assert.equal(changes().length, 2);
  env.HOUSEHOLD_DB = env.GREENPUT_DB;
  assert.equal((await get(review)).status, 503);
  env.HOUSEHOLD_RENEWALS_ENABLED = 'false';
  assert.equal((await get(review)).status, 404);
});
