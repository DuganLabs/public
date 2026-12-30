// T940406. Disposable SQLite rehearsal for a sealed synthetic T4BS window.
// No new intake after sealing. Only the evidence file participates in restore.
// The independent fixture authority must remain current and available.
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const scope = 't4bs-signup-regression-v1';
const retention = 3600000;
const authority = root => join(root, 'permission.sqlite');
const evidence = root => join(root, 'evidence.sqlite');
const invalid = () => { throw new Error('Synthetic study unavailable'); };

// Fixture slots start at one. Persist neither request objects, form values,
// consent tokens nor raw event batches. Only the existing rehearsal may
// authorize the first summary, including its complementary-cell threshold.
export function sealWindow(root, study, slots) {
  const totals = study.syntheticCounts();
  if (!totals || !slots.length || slots.length > 1000 || totals.visits !== slots.length ||
      totals.codeSteps + totals.abandoned !== totals.visits ||
      slots.some(row => ![0, 1].includes(row.codeStep) || !Number.isSafeInteger(row.expiresAt) || row.expiresAt <= 0) ||
      slots.filter(row => row.codeStep).length !== totals.codeSteps) invalid();
  const id = randomUUID();
  using grants = new DatabaseSync(authority(root));
  using data = new DatabaseSync(evidence(root));
  grants.exec(`
    CREATE TABLE window (id TEXT PRIMARY KEY, purpose TEXT, size INTEGER, last_read INTEGER, closed INTEGER);
    CREATE TABLE eligible (slot INTEGER PRIMARY KEY, expires INTEGER NOT NULL);`);
  data.exec(`
    CREATE TABLE snapshot (id TEXT PRIMARY KEY, size INTEGER, remaining INTEGER);
    CREATE TABLE contributions (slot INTEGER PRIMARY KEY, code_step INTEGER CHECK(code_step IN (0,1)));
    CREATE TABLE derived (kind TEXT PRIMARY KEY, link TEXT UNIQUE, payload TEXT NOT NULL);`);
  grants.prepare('INSERT INTO window VALUES (?, ?, ?, 0, 0)').run(id, scope, totals.visits);
  data.prepare('INSERT INTO snapshot VALUES (?, ?, ?)').run(id, totals.visits, totals.visits);
  const insert = data.prepare('INSERT INTO contributions VALUES (?, ?)');
  const permit = grants.prepare('INSERT INTO eligible VALUES (?, ?)');
  for (const [index, row] of slots.entries()) {
    permit.run(index + 1, Math.min(row.expiresAt, retention));
    insert.run(index + 1, row.codeStep);
  }
  const refs = study.links();
  const links = {};
  if (refs) {
    const summary = study.resolve(refs.summary);
    if (!summary || study.resolve(refs.draft)?.evidence !== refs.summary || study.search()[0] !== refs.draft) invalid();
    const save = (kind, payload) => {
      links[kind] = randomUUID();
      data.prepare('INSERT INTO derived VALUES (?, ?, ?)').run(kind, links[kind], JSON.stringify(payload));
    };
    save('summary', summary);
    save('cache', summary);
    save('export', summary);
    save('draft', { evidence: links.summary });
    save('search', [links.draft]);
    save('recommendation', { draft: links.draft });
  }
  return { id, links };
}

// First commit the decision independently. A crash or lost acknowledgement
// here must never require the requester to repeat it before a safe read.
export function revokeSlot(root, id, slot) {
  if (!existsSync(authority(root)) || !Number.isSafeInteger(slot) || slot < 1) invalid();
  using grants = new DatabaseSync(authority(root));
  return grants.prepare(`DELETE FROM eligible WHERE slot=?
    AND EXISTS (SELECT 1 FROM window WHERE id=? AND purpose=?)`).run(slot, id, scope).changes === 1;
}

// Keep expiry and the high-water mark even if the evidence file is damaged
// and a purge later fails. Closing an uncommitted connection rolls it back.
function advanceClock(root, id, now) {
  using grants = new DatabaseSync(authority(root));
  grants.exec('BEGIN IMMEDIATE');
  const state = grants.prepare('SELECT last_read, closed FROM window WHERE id=? AND purpose=?').get(id, scope);
  if (!state) invalid();
  const closed = Number(state.closed || now < state.last_read || now >= retention);
  grants.prepare('UPDATE window SET last_read=max(last_read,?), closed=?').run(now, closed);
  grants.prepare('DELETE FROM eligible WHERE expires<=? OR ?').run(now, closed);
  grants.exec('COMMIT');
}

// Every lookup, including the first request after restoring a backup, holds
// the same write lock across reconciliation and resolution. No stale fallback.
export function readWindow(root, id, key, now = 0) {
  if (!existsSync(authority(root)) || !Number.isSafeInteger(now) || now < 0) invalid();
  advanceClock(root, id, now);
  if (!existsSync(evidence(root))) invalid();
  using db = new DatabaseSync(evidence(root));
  db.prepare('ATTACH DATABASE ? AS rights').run(authority(root));
  db.exec('BEGIN IMMEDIATE');
  try {
    const state = db.prepare(`SELECT s.size, s.remaining, w.last_read, w.closed
      FROM snapshot s JOIN rights.window w ON w.id=s.id AND w.size=s.size
      WHERE s.id=? AND w.purpose=?`).get(id, scope);
    if (!state || (!state.closed && state.last_read !== now)) invalid();
    const { n } = db.prepare('SELECT count(*) AS n FROM rights.eligible').get();
    if (n > state.remaining) invalid(); // an older authority cannot restore a grant
    db.exec('DELETE FROM contributions WHERE slot NOT IN (SELECT slot FROM rights.eligible)');
    const counts = db.prepare(`SELECT count(*) AS visits, coalesce(sum(code_step),0) AS codeSteps,
      count(*)-coalesce(sum(code_step),0) AS abandoned FROM contributions`).get();
    if (counts.visits !== n) invalid();
    // Permanently retire the entire release after any loss, even if the
    // remaining two cells would both qualify. No subtractive second summary.
    if (n !== state.size || counts.codeSteps < 10 || counts.abandoned < 10) db.exec('DELETE FROM derived');
    db.prepare('UPDATE snapshot SET remaining=?').run(n);
    let result = null;
    if (key === 'fixture-counts') result = state.closed ? null : { ...counts };
    else if (key === 'search') result = JSON.parse(db.prepare("SELECT payload FROM derived WHERE kind='search'").get()?.payload ?? '[]');
    else result = JSON.parse(db.prepare('SELECT payload FROM derived WHERE link=?').get(key)?.payload ?? 'null');
    db.exec('COMMIT');
    return result;
  } catch {
    db.exec('ROLLBACK');
    invalid();
  }
}
