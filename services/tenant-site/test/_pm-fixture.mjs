import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { buildHiPowerFixture } from '../../../libs/greenput/scripts/experience-learning-fixture.mjs';
import { HIPOWER_EXPERIMENT as plan } from '../../../libs/greenput/src/experience-learning.js';
import { buildSeedSql } from '../../../tools/greenput/seed-all-domains.mjs';
import { d1 } from '../../leads/test/_d1.mjs';
import { createD1TenantConfigStore } from '../src/index.js';
import { engineeringBoardsFor } from '../src/private-hosts.js';
import { importPmMirror } from '../src/pm-mirror.js';
import { openSyntheticEiTask } from '../src/pm-ei-task.js';
import { openPmQueue } from '../src/pm-queue.js';

export function regression() {
  const batch = buildHiPowerFixture();
  // Keep the treatment keyboard issue while removing the baseline issue.
  batch.events = batch.events.filter(e => e.kind !== 'accessibilityIssue' || e.revision !== plan.baseline);
  return batch;
}

export async function fixture(t) {
  const { db, DB } = d1();
  t.after(() => db.close());
  t.mock.method(globalThis, 'fetch', () => assert.fail('unexpected network request'));
  db.exec(buildSeedSql());
  for (const name of ['0001-authority', '0002-synthetic-ei', '0003-queue']) {
    db.exec(readFileSync(new URL('../migrations/pm/' + name + '.sql', import.meta.url), 'utf8'));
  }
  const tenant = TENANT_EXPERIENCES.duganlabs;
  const entry = await createD1TenantConfigStore(DB).getActiveByHostname(tenant.domain);
  const ownerId = 'synthetic-owner';
  const principal = { verified: true, owner: true, subject: ownerId,
    memberships: [{ siteId: tenant.siteId, role: 'owner', active: true }] };
  const context = { tenant, entry, principal, ownerId, boards: engineeringBoardsFor(tenant, principal, ownerId) };
  let time = 1_000;
  const open = (worker, scope = context, generation = 3) =>
    openSyntheticEiTask(DB, scope, { enabled: true, worker, generation, clock: () => time });
  const queue = (generation, scope = context) => openPmQueue(DB, scope, { enabled: true, generation });
  const enter = async (generation, sha) => {
    await (await queue(generation)).freeze(sha);
    await (await queue(generation + 1)).importFinal();
    await (await queue(generation + 1)).activate();
  };
  const seed = async ({ activate = true } = {}) => {
    const sourceSha = 'a'.repeat(40);
    const result = await importPmMirror(DB, context, { sourceSha, expectedVersion: 0 });
    if (activate) await enter(1, sourceSha);
    return result;
  };
  return { db, DB, context, open, seed, queue, enter, at: value => { time = value; } };
}
