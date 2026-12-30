import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { parseCard, pmUpstream } from '@duganlabs/pm';
import { importPmMirror } from '../src/pm-mirror.js';
import { openPmQueue } from '../src/pm-queue.js';
import { fixture, regression } from './_pm-fixture.mjs';

const A = 'a'.repeat(40), B = 'b'.repeat(40), C = 'c'.repeat(40);
const app = 'duganlabs', id = 'T999999999';
const by = key => (a, b) => a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0;
// Independent from the production snapshot and export functions.
function digest(boards) {
  const data = boards.map(({ app, pm }) => ({
    app, tasks: pm.project.backlog.map(({ id, title, status, props }) => ({
      id, title, status, props: Object.fromEntries(Object.entries(props).sort(by(0))),
    })).sort(by('id')),
  })).sort(by('app'));
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

function restore(files) {
  return files.map(({ app, cards }) => {
    const backlog = cards.map(({ file, md }) => {
      const { doc, errors } = parseCard(md, { file });
      assert.deepEqual(errors, []);
      return doc;
    });
    return { app, pm: { app, project: { backlog } } };
  });
}

const owner = boards => boards.find(b => b.app === app).pm;
const proposal = boards => owner(boards).project.backlog.find(c => c.id === id);

async function setup(t, activate = true) {
  const f = await fixture(t);
  const { context, db } = f;
  context.boards = structuredClone(context.boards);
  owner(context.boards).project.backlog.push({ id, kind: 'task', title: 'Synthetic proposal', status: 'proposed', props: {} });
  context.boards.push({ app: 'empty', pm: { app: 'empty', project: { backlog: [] } } });
  const seed = await f.seed({ activate });
  assert.equal(seed.digest, digest(context.boards));
  const read = () => db.prepare('SELECT * FROM pm_authority WHERE tenant_id=?').get(context.entry.tenantId);
  const changes = () => db.prepare('SELECT total_changes() n').get().n;
  return { ...f, read, changes };
}

test('only the frozen portfolio can import and activate once at the exact generation', async t => {
  const { db, DB, context, queue, read, changes, open } = await setup(t, false);
  const original = structuredClone(context);
  const git = await queue(1);
  await assert.rejects(openPmQueue(DB, context), /disabled/);
  for (const token of [undefined, null, 0, '1', 2]) await assert.rejects(queue(token), /fenced/);
  await assert.rejects(queue(1, { ...context, principal: { ...context.principal, owner: false } }), /owner required/);
  await assert.rejects(queue(1, { ...context, boards: context.boards.filter(b => b.app !== 'empty') }), /scope/);
  await assert.rejects(open('synthetic-a', context, 1), /Matching EI board/);
  // The client supplies the final change as an input. Hosted ref enforcement
  // is external to this adapter and is not exercised by this test.
  const handle = pmUpstream({
    content: { name: 'Synthetic', domain: 'owner.invalid' }, pm: owner(context.boards),
    openPr: ({ plan }) => {
      const { doc, errors } = parseCard(plan.content, { file: id + '.md' });
      assert.deepEqual(errors, []);
      Object.assign(proposal(context.boards), doc);
      return { ok: true, dryRun: true };
    },
  });
  const response = await handle(new Request('https://owner.invalid/pm/actions', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, action: 'accept' }),
  }), {}, { role: 'owner' });
  assert.equal(response.status, 201);
  const delayedImport = db.prepare(`INSERT INTO pm_task_event
    (tenant_id,event_id,epoch,expected_version,new_version,actor,event_type,source_sha,provenance_digest,snapshot_json)
    SELECT tenant_id,?,1,1,2,actor,'import',?,provenance_digest,snapshot_json FROM pm_task_event`);
  const contenders = await Promise.all([queue(1), queue(1)]);
  const attempts = await Promise.allSettled(contenders.map(q => q.freeze(B)));
  assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(read().git_digest, digest(context.boards));
  const frozen = await queue(2);
  const before = changes();
  assert.throws(() => delayedImport.run('d'.repeat(64), C), /import fenced/);
  await assert.rejects(git.freeze(A), /fenced/);
  await assert.rejects(frozen.activate(), /final import/);
  for (const [generation, sourceSha] of [[undefined, B], [1, B], [2, C], [3, B]]) {
    await assert.rejects(importPmMirror(DB, context, { sourceSha, expectedVersion: 1, generation }), /fenced/);
  }
  await assert.rejects((await queue(2, original)).importFinal(), /fenced/);
  await assert.rejects(importPmMirror(DB, context, { sourceSha: B, expectedVersion: 0, generation: 2 }), /stale/);
  assert.equal(changes(), before);
  const final = await frozen.importFinal();
  assert.equal(final.version, 2);
  assert.equal(final.digest, digest(context.boards));
  assert.equal((await frozen.importFinal()).noOp, true);
  const ready = await queue(2);
  assert.equal((await ready.activate()).generation, 3);
  await assert.rejects(ready.activate(), /fenced/);
  await assert.rejects(ready.importFinal(), /fenced/);
  await assert.rejects(importPmMirror(DB, context, { sourceSha: C, expectedVersion: 2 }), /fenced/);
  assert.equal(read().version, 2);
});

test('same SHA and version after rollback cannot revive stale queue or worker handles', async t => {
  const { db, read, queue, open, enter, context, at, changes } = await setup(t);
  const active = read();
  const editor = await queue(3);
  const old = await open('synthetic-a');
  const queued = await old.observe(regression());
  const lease = await old.claim(queued.fence);
  assert.equal(queued.queued_generation, 3);
  assert.equal(lease.claim_generation, 3);
  // Pre-migration SQL must not inherit a generation from an existing lease.
  assert.throws(() => db.exec(`UPDATE pm_ei_task SET worker='synthetic-b',claimed_at=lease_until,
    lease_until=lease_until+30000,fence=fence+1`), /lease fenced/);
  assert.throws(() => db.exec(`UPDATE pm_ei_task SET completed_at=claimed_at,receipt='retain-baseline'`), /lease fenced/);
  await editor.beginExport();
  const locked = await queue(4);
  const before = changes();
  const { files } = await locked.exportCards();
  assert.deepEqual(files.find(b => b.app === 'empty').cards, []);
  await assert.rejects(locked.resumeGit(A, files.filter(b => b.app !== 'empty')), /scope/);
  assert.equal(await old.complete(lease.fence), null);
  assert.equal(changes(), before);
  await locked.resumeGit(A, files);
  await enter(5, A);
  assert.equal(read().import_sha, active.import_sha);
  assert.equal(read().version, active.version);
  assert.equal(read().generation, 7);
  const fresh = await open('synthetic-a', context, 7);
  const after = changes();
  await assert.rejects(editor.rename(app, id, 'Late edit'), /fenced/);
  await assert.rejects(editor.beginExport(), /fenced/);
  await assert.rejects(locked.exportCards(), /fenced/);
  await assert.rejects(open('synthetic-a'), /Matching EI board/);
  assert.equal(await old.current(), null);
  assert.equal(await old.complete(lease.fence), null);
  assert.equal(await fresh.complete(lease.fence), null);
  at(lease.lease_until);
  assert.equal(await old.claim(lease.fence), null);
  assert.equal(changes(), after);
  const reclaimed = await fresh.claim(lease.fence);
  assert.equal(reclaimed.claim_generation, 7);
  const closes = await Promise.all([fresh.complete(reclaimed.fence), fresh.complete(reclaimed.fence)]);
  assert.equal(closes.filter(Boolean).length, 1);
  assert.equal((await fresh.current()).receipt, 'retain-baseline');
});

test('a conditional edit survives read-only export, verified restoration and a new import', async t => {
  const { db, DB, read, context, queue, enter, changes, open } = await setup(t);
  const old = await open('synthetic-a');
  const initial = await queue(3);
  await assert.rejects(initial.rename(app, id, 'bad\n- status: done'), /title/);
  await assert.rejects(initial.rename('empty', id, 'Other board'), /missing/);
  const titles = ['Synthetic edit A', 'Synthetic edit B'];
  const results = await Promise.allSettled(titles.map(title => initial.rename(app, id, title)));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.match(results.find(r => r.status === 'rejected').reason.message, /fenced/);
  const expected = structuredClone(context.boards);
  proposal(expected).title = titles[results.findIndex(r => r.status === 'fulfilled')];
  assert.equal(read().edit_digest, digest(expected));
  await assert.rejects(initial.beginExport(), /fenced/);
  const next = await queue(3);
  assert.equal((await next.beginExport()).generation, 4);
  const locked = await queue(4);
  const before = changes();
  assert.equal(await old.observe(regression()), null);
  await assert.rejects(next.rename(app, id, 'Delayed'), /fenced/);
  const { files, digest: exported, revision } = await locked.exportCards();
  assert.equal(revision, 1);
  assert.equal(exported, digest(expected));
  await assert.rejects(locked.resumeGit(B, files), /portfolio mismatch/);
  context.boards = restore(files);
  assert.equal(digest(context.boards), exported);
  assert.deepEqual(proposal(context.boards), proposal(expected));
  const restored = await queue(4);
  const changed = structuredClone(files);
  changed.find(b => b.app === app).cards.find(c => c.file === id + '.md').md += '- priority: P0\n';
  await assert.rejects(restored.resumeGit(B, changed), /export mismatch/);
  await assert.rejects(restored.resumeGit(A, files), /fenced/);
  assert.equal(changes(), before);
  await restored.resumeGit(B, files);
  await assert.rejects(importPmMirror(DB, context, { sourceSha: B, expectedVersion: 1 }), /fenced/);
  await enter(5, B);
  assert.equal(read().import_digest, exported);
  assert.equal(read().version, 2);
  assert.equal(read().revision, 1);
  assert.equal(read().edit_digest, null);
  assert.equal(db.prepare('SELECT count(*) n FROM pm_card_edit').get().n, 1);
  assert.throws(() => db.exec('UPDATE pm_card_edit SET actor=actor'), /immutable/);
  assert.throws(() => db.exec('DELETE FROM pm_card_edit'), /immutable/);
  assert.equal(await old.observe(regression()), null);
  assert.equal((await (await open('synthetic-a', context, 7)).observe(regression())).queued_generation, 7);
  t.diagnostic(JSON.stringify({ boards: files.length, cards: files.flatMap(b => b.cards).length,
    editAttempts: results.length, revision, restoredVersion: read().version, exported }));
});

test('a prior import with the same digest cannot strand Git in a frozen phase', async t => {
  const { DB, context, read, queue, changes } = await setup(t, false);
  await importPmMirror(DB, context, { sourceSha: B, expectedVersion: 1 });
  const git = await queue(1);
  const before = changes();
  await assert.rejects(git.freeze(A), /fenced/);
  assert.equal(changes(), before);
  assert.equal(read().phase, 'git');
  assert.equal((await git.freeze(B)).phase, 'frozen');
});

test('row drift after opening a handle cannot activate a writer', async t => {
  const { db, read, queue } = await setup(t, false);
  await (await queue(1)).freeze(A);
  const frozen = await queue(2);
  db.prepare("UPDATE pm_task SET definition_json=json_set(definition_json,'$.title','Drift') WHERE id=?").run(id);
  await assert.rejects(frozen.activate(), /digest mismatch/);
  assert.equal(read().phase, 'frozen');
});
