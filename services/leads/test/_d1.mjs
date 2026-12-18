import { CURRENT_TERMS_VERSION } from '../src/compliance-register.js';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

// Real SQLite with the real migrations behind a D1-shaped shim.
export function d1() {
  const db = new DatabaseSync(':memory:');
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => { const r = db.prepare(sql).run(...args); return { meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; },
  });
  return { db, DB: { prepare: (sql) => stmt(sql) } };
}

export function acceptCurrentTerms(db, contractorId = 1, tenantId = 1) {
  db.prepare(
    "INSERT INTO contractor_terms_acceptances (contractor_id, tenant_id, terms_version, accepted_by_actor, tcpa_gate_ack, revocation_ack) VALUES (?, ?, ?, ?, 1, 1)"
  ).run(contractorId, tenantId, CURRENT_TERMS_VERSION, "test_contractor");
}
