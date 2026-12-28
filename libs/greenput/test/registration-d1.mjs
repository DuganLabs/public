import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

// Run GreenPut's SQL against real SQLite, including transactional D1 batches.
export function registrationDb(t, migrations = []) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const root = new URL('../../../apps/greenput-platform/workspace/', import.meta.url);
  for (const name of ['048-consumer-accounts', '050-tenant-memberships', ...migrations]) {
    db.exec(readFileSync(new URL('migrations/' + name + '.sql', root), 'utf8'));
  }
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    all: () => ({ results: db.prepare(sql).all(...args) }),
    first: () => db.prepare(sql).get(...args) ?? null,
    run: () => ({ meta: db.prepare(sql).run(...args) }),
  });
  const DB = {
    prepare: (sql) => statement(sql),
    batch(statements) {
      db.exec('BEGIN');
      try {
        const results = statements.map((item) => item.run());
        db.exec('COMMIT');
        return results;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const tokens = new Map();
  const SESSIONS = { get: (key) => tokens.get(key) ?? null };
  function account(subject, verified = true) {
    const token = crypto.randomUUID();
    const email = subject + '@example.com';
    db.prepare(`INSERT INTO consumer_accounts (id, email, email_verified_at, first_name, last_name)
                VALUES (?, ?, ?, '', '')`).run(subject, email, verified ? new Date().toISOString() : null);
    tokens.set('portal:' + token, JSON.stringify({ consumerId: subject, email }));
    return { subject, email, verified, token, cookie: 'gp_portal=' + token };
  }
  function assign(site, subject, role) {
    db.prepare(`INSERT INTO tenant_memberships (site_id, consumer_id, role, source, granted_at, granted_by)
                VALUES (?, ?, ?, 'assignment', ?, 'operator')`).run(site, subject, role, Date.now());
  }
  return { DB, SESSIONS, db, tokens, account, assign };
}
