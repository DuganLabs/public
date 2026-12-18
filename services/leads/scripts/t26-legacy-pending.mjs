#!/usr/bin/env node
// duganlabs T26 (F24): dry run for migration 0014_t26_legacy_pending.sql. Counts only, never personal data, never writes.
//   node services/leads/scripts/t26-legacy-pending.mjs --db <sqlite file>
// Prints, per source, how many 'confirmed' email signups the migration would move to 'pending', plus the rows it
// deliberately leaves alone. Open the file read-only, so a dry run cannot change it.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';

export const MIGRATION = new URL('../migrations/0014_t26_legacy_pending.sql', import.meta.url);

// The migration's WHERE clause, reused so the dry run counts exactly the rows the migration updates.
export function legacyWhere(sql = readFileSync(MIGRATION, 'utf8')) {
  const body = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  const m = body.match(/\bWHERE\b([\s\S]*);\s*$/);
  if (!m || /\b(INSERT|DELETE|DROP|ALTER)\b/i.test(body) || (body.match(/\bUPDATE\b/gi) ?? []).length !== 1) throw new Error('0014 must be one UPDATE ... WHERE ...;');
  return m[1].trim();
}

export function dryRun(db) {
  const where = legacyWhere();
  const bySource = db.prepare(`SELECT source, COUNT(*) AS n FROM leads WHERE ${where} GROUP BY source ORDER BY source`).all();
  const one = (sql) => db.prepare(sql).get().n;
  return {
    wouldMoveToPending: bySource.reduce((s, r) => s + r.n, 0),
    bySource: Object.fromEntries(bySource.map((r) => [r.source, r.n])),
    keptConfirmedDoi: one("SELECT COUNT(*) AS n FROM leads WHERE status = 'confirmed' AND (confirmed_at IS NOT NULL OR EXISTS (SELECT 1 FROM consent_events e WHERE e.lead_id = leads.id AND e.event = 'confirm'))"),
    keptPilot: one("SELECT COUNT(*) AS n FROM leads WHERE status = 'confirmed' AND confirmed_at IS NULL AND (phone IS NOT NULL OR service IS NOT NULL OR zip IS NOT NULL)"),
    alreadyPending: one("SELECT COUNT(*) AS n FROM leads WHERE status = 'pending'"),
    unsubscribedOrSuppressed: one("SELECT COUNT(*) AS n FROM leads WHERE status IN ('unsubscribed', 'suppressed')"),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const i = process.argv.indexOf('--db');
  if (i < 0 || !process.argv[i + 1]) { console.error('usage: node services/leads/scripts/t26-legacy-pending.mjs --db <sqlite file>'); process.exit(2); }
  if (process.argv.includes('--apply')) { console.error('dry run only: the migration is applied by tools/deploy/deploy.sh'); process.exit(2); }
  const db = new DatabaseSync(process.argv[i + 1], { readOnly: true });
  console.log(JSON.stringify(dryRun(db), null, 2));
  db.close();
}
