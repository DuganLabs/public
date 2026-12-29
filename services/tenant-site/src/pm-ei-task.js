// Internal synthetic rehearsal. No Worker route, queue dispatch or PM writer.
import { evaluateHiPowerLearning, HIPOWER_EXPERIMENT as plan } from '../../../libs/greenput/src/experience-learning.js';
import { comparePmMirror } from './pm-mirror.js';

// One accessibility finding per experiment variant, independent of delivery time.
const taskKey = [plan.tenant, plan.id, plan.treatment, 'accessibility-regression'].join('/');
const leaseMs = 30_000;
// Evaluate expiry inside the write, after any queuing delay. Tests can pin time.
const tick = "(SELECT COALESCE(?, CAST(unixepoch('subsec') * 1000 AS INTEGER)) AS ms)";
const activeOwner = `SELECT a.tenant_id FROM pm_authority a JOIN tenants t ON t.id = a.tenant_id
  WHERE a.tenant_id = ? AND t.slug = 'duganlabs' AND a.mode = 'legacy' AND a.epoch = 1
    AND a.version = ? AND a.import_sha = ?`;
const task = `task_key = ? AND tenant_id IN (${activeOwner})`;

export async function openSyntheticEiTask(db, context, { enabled, worker, clock } = {}) {
  if (enabled !== true) throw new Error('Synthetic EI disabled');
  if (typeof worker !== 'string' || !/^synthetic-[a-z0-9-]{1,32}$/.test(worker)) {
    throw new Error('Synthetic worker required');
  }
  const tenantId = context.entry?.tenantId;
  const mirror = await comparePmMirror(db, context);
  if (mirror.state !== 'matching' || !context.boards.some(b => b.app === plan.tenant)) {
    throw new Error('Matching EI board required');
  }
  const owner = [tenantId, mirror.version, mirror.sourceSha];
  const key = [taskKey, ...owner];
  const fixtureTime = () => {
    if (clock === undefined) return null;
    const time = clock();
    if (!Number.isSafeInteger(time) || time < 0 || !Number.isSafeInteger(time + leaseMs)) {
      throw new Error('Invalid synthetic clock');
    }
    return time;
  };

  return {
    current: () => db.prepare(`SELECT * FROM pm_ei_task WHERE ${task}`).bind(...key).first(),

    async observe(batch) {
      const result = evaluateHiPowerLearning(batch, { tenant: plan.tenant, mode: 'synthetic' });
      if (!result.evidence.accessibilityRegression) return null;
      return db.prepare(`INSERT INTO pm_ei_task (tenant_id, task_key, import_version, queued_at)
        SELECT tenant_id, ?, ?, ms FROM (${activeOwner}), ${tick} RETURNING *`)
        .bind(taskKey, mirror.version, ...owner, fixtureTime()).first();
    },

    async claim(expectedFence) {
      if (!Number.isSafeInteger(expectedFence) || expectedFence < 0) throw new Error('Invalid fence');
      return db.prepare(`UPDATE pm_ei_task
        SET worker = ?, claim_version = ?, claimed_at = ms, lease_until = ms + ?, fence = fence + 1
        FROM ${tick} WHERE ${task} AND completed_at IS NULL AND fence = ? AND queued_at <= ms
          AND (lease_until IS NULL OR lease_until <= ms) RETURNING *`)
        .bind(worker, mirror.version, leaseMs, fixtureTime(), ...key, expectedFence).first();
    },

    // The only simulated effect is this conditional receipt. A retry can read
    // current() but cannot execute again, even after the lease would expire.
    async complete(fence) {
      if (!Number.isSafeInteger(fence) || fence < 1) throw new Error('Invalid fence');
      return db.prepare(`UPDATE pm_ei_task SET completed_at = ms, receipt = 'retain-baseline'
        FROM ${tick} WHERE ${task} AND completed_at IS NULL AND worker = ? AND claim_version = ? AND fence = ?
          AND claimed_at <= ms AND lease_until > ms RETURNING *`)
        .bind(fixtureTime(), ...key, worker, mirror.version, fence).first();
    },
  };
}
