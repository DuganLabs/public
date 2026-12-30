// A queue record is evidence of an intended check only. Only the target's
// promotion code can record a serving version after its live postchecks.
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { parsePmRefs } from '../../libs/pm/src/merge.js';

export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const review = 'Review the cumulative diff, reconcile blocked inputs and obtain scoped owner approval. Use isolated verification when needed.';

export function receipt(env, { source, run }, mode, message = '') {
  return {
    schema: 1, source, run, buildAttempt: 1, mode,
    promotion: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT,
    cards: parsePmRefs(message), closure: 'pending independent serving and card acceptance evidence',
    status: 'failed', reason: 'Release checks did not finish. Inspect the failed step before retrying.',
  };
}

// Do not serialize credentials, raw event/commit text or provider errors.
export function publish(record, env = process.env) {
  record.recordedAt = new Date().toISOString();
  writeFileSync(join(env.RUNNER_TEMP, 'release.json'), JSON.stringify(record, null, 2) + '\n');
  const lines = [
    '### Release · ' + record.mode + ' · ' + record.status.toUpperCase(),
    record.reason,
    'Build [' + record.run + '](https://github.com/DuganLabs/public/actions/runs/' + record.run + ') · ' + record.source,
    ...Object.entries(record.artifacts ?? {}).map(([name, artifact]) =>
      '- Archive [' + name + '](https://github.com/DuganLabs/public/actions/runs/' + record.run + '/artifacts/' + artifact.id + ') · `' + artifact.sha256 + '`'),
    ...Object.entries(record.targets ?? {}).map(([target, item]) =>
      '- **' + target + '** · ' + item.status + ' · ' + item.reason +
      (item.phase ? ' · ' + item.phase : '') +
      (item.archive ? ' · Archive digest `' + item.archive + '`' : '') +
      (item.appliedSchema ? ' · [060–061 verified](https://github.com/DuganLabs/public/actions/runs/' + item.appliedSchema.run + ')' : '') +
      (item.previous ? ' · Previous pin `' + item.previous + '`' : '') +
      (item.deployment ? ' · Deployment `' + item.deployment + '`' : '') +
      (item.version ? ' · serving ' + item.version : '') +
      (item.smoke ? ' · Smoke checks ' + item.smoke : '') +
      (item.inputs?.length ? ' · ' + item.inputs.slice(0, 6).join(', ') : '') +
      (item.next ? '\n  ' + item.next : '')),
    'Card closure remains pending. See the retained JSON for scope, pins and evidence.',
  ];
  appendFileSync(env.GITHUB_STEP_SUMMARY, lines.join('\n\n') + '\n');
  if (['failed', 'held'].includes(record.status)) {
    console.error('::error::' + record.mode + ' ' + record.status + ' · ' + record.reason);
    process.exitCode = 1;
  }
}

export function serving(result) {
  const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  const version = result.version ?? result.deployment;
  if (!uuid.test(version) || !uuid.test(result.deployment)) throw new Error('Missing serving identity');
  return { version, deployment: result.deployment, status: 'verified', smoke: 'passed', reason: 'Serving identity and postchecks passed.' };
}

if (import.meta.main) {
  const env = process.env;
  const record = receipt(env, {
    source: /^[a-f0-9]{40}$/.test(env.SOURCE) ? env.SOURCE : env.GITHUB_SHA,
    run: /^[1-9]\d*$/.test(env.RUN_ID) ? env.RUN_ID : 'unknown',
  }, env.TARGET === 'gp-tenant-site-staging' ? 'staging' : 'production');
  record.target = env.TARGET;
  const archiveVerified = env.ARCHIVE_RESULT === 'success';
  record.reason = archiveVerified ? 'Manual promotion or postcheck failed.' : 'Manual build or archive verification incomplete.';
  record.targets = { [env.TARGET]: { status: record.status, reason: record.reason,
    phase: archiveVerified ? 'Manual promotion and smoke checks' : 'Archive verification',
    smoke: archiveVerified ? 'unconfirmed' : 'not run',
    ...(/^[a-f0-9]{64}$/.test(env.ARCHIVE) ? { archive: env.ARCHIVE } : {}),
    next: archiveVerified ? 'Check the active deployment and any rollback before retrying.' : 'Check the selected build run and its archive receipt.',
  } };
  publish(record);
}
