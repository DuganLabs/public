import type { D1Like } from './store.ts';

/** For new vertical subscriptions only. A withdrawn first release has no
 * predecessor and must not resolve to a subsequently seeded legacy flow. */
export async function canonicalJoin(db: D1Like): Promise<string> {
  const ready = await db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='vertical_service_releases'",
    )
    .first();
  if (!ready) return 'v.id=f.current_version_id';
  return `v.id=(CASE WHEN EXISTS
    (SELECT 1 FROM vertical_service_releases WHERE fsm_id=f.id)
    THEN (SELECT fsm_version_id FROM vertical_service_releases
      WHERE fsm_id=f.id ORDER BY sequence DESC LIMIT 1)
    ELSE f.current_version_id END)`;
}
