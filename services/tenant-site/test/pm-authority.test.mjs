// Offline contract for the handoff, never installed by a Worker or migration.
// #750's mode/epoch describe the legacy import format. Only phase/generation
// below grant a simulated writer. No real Git or D1 permission is acquired.
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { parseCard, pmUpstream, serializeCard } from '@duganlabs/pm';
import { importPmMirror } from '../src/pm-mirror.js';
import { fixture, regression } from './_pm-fixture.mjs';

const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const by = key => (a, b) => a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0;
// Independently pin the reviewed Git definitions, including empty boards.
function definitions(boards) {
  return boards.map(({ app, pm }) => ({
    app, tasks: pm.project.backlog.map(({ id, title, status, props }) => ({
      id, title, status, props: Object.fromEntries(Object.entries(props).sort(by(0))),
    })).sort(by('id')),
  })).sort(by('app'));
}

async function rehearsal(t) {
  const { db, DB, context, seed, open, at } = await fixture(t);
  // Clone the generated portfolio before simulating a change.
  context.boards = structuredClone(context.boards);
  const tenant = context.entry.tenantId;
  const owner = boards => boards.find(b => b.app === 'duganlabs').pm;
  const card = { id: 'T999999999', kind: 'task', title: 'Synthetic proposal', status: 'proposed', props: {} };
  owner(context.boards).project.backlog.push(card);
  context.boards.push({ app: 'empty', pm: { app: 'empty', project: { backlog: [] } } });
  await seed();

  // Model a bound request generation at statement execution, including
  // attempts already queued when authority changes. Missing tokens fail closed.
  const request = new AsyncLocalStorage();
  db.function('request_generation', () => request.getStore() ?? null);
  db.exec(`
    ALTER TABLE pm_authority ADD COLUMN phase TEXT NOT NULL DEFAULT 'git';
    ALTER TABLE pm_authority ADD COLUMN generation INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE pm_authority ADD COLUMN git_sha TEXT;
    ALTER TABLE pm_authority ADD COLUMN git_digest TEXT;
    ALTER TABLE pm_ei_task ADD COLUMN claim_generation INTEGER;

    CREATE TEMP TRIGGER final_import BEFORE INSERT ON pm_task_event
    WHEN NOT EXISTS (SELECT 1 FROM pm_authority WHERE tenant_id=NEW.tenant_id
      AND phase='frozen' AND generation=request_generation()
      AND git_sha=NEW.source_sha AND git_digest=NEW.provenance_digest)
    BEGIN SELECT RAISE(ABORT,'import fenced'); END;

    CREATE TEMP TRIGGER ei_observe BEFORE INSERT ON pm_ei_task
    WHEN NOT EXISTS (SELECT 1 FROM pm_authority WHERE tenant_id=NEW.tenant_id
      AND phase='d1' AND generation=request_generation())
    BEGIN SELECT RAISE(ABORT,'writer fenced'); END;
    CREATE TEMP TRIGGER ei_write BEFORE UPDATE ON pm_ei_task
    WHEN NOT EXISTS (SELECT 1 FROM pm_authority WHERE tenant_id=NEW.tenant_id
      AND phase='d1' AND generation=request_generation()
      AND (NEW.completed_at IS NULL OR OLD.claim_generation=generation))
    BEGIN SELECT RAISE(ABORT,'writer fenced'); END;
    CREATE TEMP TRIGGER ei_claim AFTER UPDATE OF fence ON pm_ei_task
    BEGIN UPDATE pm_ei_task SET claim_generation=request_generation()
      WHERE tenant_id=NEW.tenant_id AND task_key=NEW.task_key; END;
  `);

  db.prepare('UPDATE pm_authority SET git_sha=?,git_digest=? WHERE tenant_id=?')
    .run('a'.repeat(40), digest(definitions(context.boards)), tenant);
  const read = () => db.prepare('SELECT * FROM pm_authority WHERE tenant_id=?').get(tenant);
  const pin = 'tenant_id=? AND phase=? AND generation=? AND version=? AND git_sha=? AND git_digest=?';
  const args = p => [tenant, p.phase, p.generation, p.version, p.git_sha, p.git_digest];

  // Recheck at the simulated ref update. A PR admitted before the freeze
  // must not be able to commit after it, even when Git later resumes.
  function merge(p, proposed, sha) {
    const updated = db.prepare(`UPDATE pm_authority SET git_sha=?,git_digest=?
      WHERE phase='git' AND ${pin}`).run(sha, digest(definitions(proposed)), ...args(p));
    if (updated.changes) context.boards = structuredClone(proposed);
    return updated.changes;
  }

  async function propose(p, action = 'accept') {
    const proposed = structuredClone(context.boards);
    const handle = pmUpstream({
      content: { name: 'Synthetic', domain: 'owner.invalid' }, pm: owner(proposed),
      openPr: ({ plan }) => {
        if (!db.prepare(`SELECT 1 FROM pm_authority WHERE phase='git' AND ${pin}`).get(...args(p))) {
          return { ok: false, status: 409 };
        }
        const { doc, errors } = parseCard(plan.content, { file: card.id + '.md' });
        assert.deepEqual(errors, []);
        const backlog = owner(proposed).project.backlog;
        backlog[backlog.findIndex(c => c.id === card.id)] = doc;
        return { ok: true, dryRun: true };
      },
    });
    const { status } = await handle(new Request('https://owner.invalid/pm/actions', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: card.id, action }),
    }), {}, { role: 'owner' });
    return { status, commit: sha => status === 201 ? merge(p, proposed, sha) : 0 };
  }

  // Read both the projection and the immutable import. Preserve empty
  // boards separately since they have no individual Markdown files.
  function exportCards(p) {
    assert.ok(p.phase === 'export' || p.phase === 'frozen');
    assert.deepEqual(p, read(), 'stale export pin');
    assert.equal(p.import_sha, p.git_sha, 'wrong final revision');
    assert.equal(p.import_digest, p.git_digest, 'wrong final digest');
    const event = db.prepare(`SELECT snapshot_json FROM pm_task_event
      WHERE tenant_id=? AND new_version=? AND source_sha=? AND provenance_digest=?`)
      .get(tenant, p.version, p.git_sha, p.git_digest);
    const snapshot = JSON.parse(event.snapshot_json);
    assert.equal(digest(snapshot), p.git_digest);
    assert.deepEqual(JSON.parse(p.apps_json), snapshot.map(b => b.app));
    const rows = db.prepare(`SELECT app,id,version,definition_json FROM pm_task
      WHERE tenant_id=? ORDER BY app,id`).all(tenant);
    let index = 0;
    const files = snapshot.map(({ app, tasks }) => ({ app, cards: tasks.map(task => {
      const row = rows[index++];
      assert.deepEqual([row.app, row.id, row.version, JSON.parse(row.definition_json)],
        [app, task.id, p.version, task], 'projection drift');
      return { file: task.id + '.md', md: serializeCard(task) };
    }) }));
    assert.equal(index, rows.length, 'unexpected projection rows');
    return files;
  }

  function restore(files, expected) {
    const boards = files.map(({ app, cards }) => {
      const backlog = cards.map(({ file, md }) => {
        const { doc, errors } = parseCard(md, { file });
        assert.deepEqual(errors, []);
        return doc;
      });
      return { app, pm: { app, project: { backlog } } };
    });
    assert.equal(digest(definitions(boards)), expected, 'restore mismatch');
    return boards;
  }

  function advance(p, files) {
    const next = { git: 'frozen', frozen: 'd1', d1: 'export', export: 'git' }[p.phase];
    if (next === 'd1' || next === 'git') restore(exportCards(p), p.git_digest);
    const restored = next === 'git' && restore(files, p.git_digest);
    const updated = db.prepare(`UPDATE pm_authority SET phase=?, generation=generation+1
      WHERE ${pin} RETURNING *`).get(next, ...args(p));
    if (updated && restored) context.boards = restored;
    return updated;
  }

  const finalImport = (p, boards = context.boards) => request.run(p.generation, () =>
    importPmMirror(DB, { ...context, boards }, { sourceSha: p.git_sha, expectedVersion: p.version }));
  const worker = async p => {
    const task = await open('synthetic-a');
    return {
      observe: () => request.run(p.generation, () => task.observe(regression())),
      claim: fence => request.run(p.generation, () => task.claim(fence)),
      complete: fence => request.run(p.generation, () => task.complete(fence)),
    };
  };
  return { db, read, advance, propose, merge, finalImport, exportCards, worker, at, context };
}

test('freeze gates queued and new Git changes, then requires the exact final import and epoch', async t => {
  const { read, advance, propose, merge, finalImport, context, db, worker } = await rehearsal(t);
  const initial = read();
  const proposal = await propose(initial);
  assert.equal(proposal.status, 201);
  const before = context.boards;
  assert.equal(proposal.commit('b'.repeat(40)), 1);
  assert.equal(advance(initial), undefined);
  const queued = read();
  const pending = await propose(queued, 'drop');
  assert.equal(pending.status, 201);
  const frozen = advance(queued);
  assert.equal(frozen.phase, 'frozen');
  assert.equal(advance(queued), undefined);
  assert.equal((await propose(frozen, 'drop')).status, 409);
  assert.equal(pending.commit('c'.repeat(40)), 0);
  assert.equal(merge(frozen, before, 'c'.repeat(40)), 0);
  assert.throws(() => advance(frozen), /wrong final revision/);
  await assert.rejects(finalImport(queued), /import fenced/);
  await assert.rejects(finalImport({ ...frozen, git_sha: 'c'.repeat(40) }), /import fenced/);
  await assert.rejects(finalImport(frozen, before), /import fenced/);
  await assert.rejects(finalImport({ ...frozen, version: 0 }), /stale import/);
  assert.deepEqual(read(), frozen);
  const imported = await finalImport(frozen);
  assert.equal(imported.version, 2);
  assert.equal(imported.digest, queued.git_digest);
  assert.equal((await finalImport(frozen)).noOp, true);
  assert.throws(() => advance(frozen), /stale export pin/);
  const ready = read();
  await assert.rejects((await worker(ready)).observe(), /writer fenced/);
  const active = advance(ready);
  assert.equal(active.phase, 'd1');
  assert.throws(() => advance(ready), /stale export pin/);
  assert.equal(merge(active, before, 'c'.repeat(40)), 0);
  await assert.rejects(finalImport({ ...active, git_sha: 'c'.repeat(40) }), /import fenced/);
  assert.equal(db.prepare('SELECT count(*) n FROM pm_task_event').get().n, 2);
});

test('read-only export and rollback reject a live lease even after returning to the same SHA and version', async t => {
  const { db, read, advance, propose, merge, exportCards, worker, at, context } = await rehearsal(t);
  const oldGit = read();
  const active = advance(advance(oldGit));
  const old = await worker(active);
  await old.observe();
  const lease = await old.claim(0);
  const locked = advance(active);
  await assert.rejects(old.complete(lease.fence), /writer fenced/);
  assert.equal((await propose(locked)).status, 409);
  const changes = () => db.prepare('SELECT total_changes() n').get().n;
  const before = changes();
  const files = exportCards(locked);
  assert.deepEqual(files.find(b => b.app === 'empty').cards, []);
  const partial = files.filter(b => b.app !== 'empty');
  assert.throws(() => advance(locked, partial), /restore mismatch/);
  const edited = structuredClone(files);
  const card = edited.find(b => b.app === 'duganlabs').cards.find(c => c.file === 'T999999999.md');
  card.md = card.md.replace('proposed', 'accepted');
  assert.throws(() => advance(locked, edited), /restore mismatch/);
  assert.equal(changes(), before);
  const resumed = advance(locked, files);
  assert.equal(resumed.phase, 'git');
  assert.equal((await propose(resumed)).status, 201);
  assert.equal(merge(oldGit, context.boards, 'c'.repeat(40)), 0);
  await assert.rejects(old.complete(lease.fence), /writer fenced/);
  const current = advance(advance(resumed));
  assert.equal(current.import_sha, active.import_sha);
  assert.equal(current.version, active.version);
  assert.equal(current.generation, active.generation + 4);
  const fresh = await worker(current);
  await assert.rejects(old.complete(lease.fence), /writer fenced/);
  await assert.rejects(fresh.complete(lease.fence), /writer fenced/);
  at(lease.lease_until);
  await assert.rejects(old.claim(lease.fence), /writer fenced/);
  const reclaimed = await fresh.claim(lease.fence);
  assert.equal((await fresh.complete(reclaimed.fence)).receipt, 'retain-baseline');
  assert.equal(await fresh.complete(reclaimed.fence), null);
  t.diagnostic(JSON.stringify({ boards: files.length, cards: files.flatMap(b => b.cards).length,
    from: active.generation, to: current.generation, sameVersion: active.version, fence: reclaimed.fence }));
});

test('a changed projection cannot activate a writer', async t => {
  const { db, read, advance } = await rehearsal(t);
  const frozen = advance(read());
  db.exec("UPDATE pm_task SET definition_json=json_set(definition_json,'$.title','Drift') WHERE id='T999999999'");
  assert.throws(() => advance(frozen), /projection drift/);
  assert.deepEqual(read(), frozen);
});
