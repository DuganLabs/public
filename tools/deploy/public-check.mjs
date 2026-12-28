import { setTimeout as wait } from 'node:timers/promises';
import { receipt } from './external-proof.mjs';
import { tenantFailure } from './verify-tenant-sites.mjs';

const repo = 'DuganLabs/public';
const path = '.github/workflows/public-proof.yml';
const endpoint = 'https://api.github.com/repos/' + repo + '/actions/workflows/public-proof.yml/runs?branch=main&event=workflow_dispatch&per_page=20';
const owner = 23459839;

// Only a denied public probe is eligible. Transport failures, missing markup,
// changed redirects, wrong tenants and authorization regressions stay fatal.
export function denied(project, error) {
  if (project === 'gp-tenant-site') {
    const message = tenantFailure(error);
    return !!message && message.slice('Tenant verification failed for '.length)
      .split(', ').every(f => f.endsWith(' (HTTP 403)'));
  }
  return project === 't4bs' && error?.message === 'Pages public check failed for private.t4bs.com/login (HTTP 403)';
}

export function matches(record, digest, head, began) {
  return record?.repository?.full_name === repo && record.path === path
    && record.head_branch === 'main' && record.head_sha === head
    && record.actor?.id === owner && record.triggering_actor?.id === owner
    && record.event === 'workflow_dispatch' && record.run_attempt === 1
    && record.status === 'completed' && record.conclusion === 'success'
    && Date.parse(record.created_at) >= began && record.display_title === 'Verified public routes ' + digest;
}

async function runs() {
  const res = await fetch(endpoint, {
    redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + process.env.GH_TOKEN },
  });
  if (!res.ok) throw new Error('No public verification record');
  return (await res.json()).workflow_runs;
}

// The digest binds public coordinates. Authority comes from an authenticated
// owner dispatch on this main revision, not from knowing the digest.
// One bounded wait per phase. Never extend rollback deadlines on a retry.
export function publicChecks(project, source, verify, { list = runs, pause = wait,
  run = process.env.GITHUB_RUN_ID, head = process.env.GITHUB_SHA, now = Date.now } = {}) {
  const attempted = new Set();
  return async (phase, version) => {
    const began = Math.floor(now() / 1000) * 1000;
    try {
      return await verify(phase);
    } catch (error) {
      if (!denied(project, error) || attempted.has(phase)) throw error;
      attempted.add(phase);
      const pins = { project, run, phase, version, source };
      const digest = receipt(pins);
      console.log(error.message);
      console.log('Awaiting independent checks:', project, run, phase, version, source);
      for (let i = 0; i < 24 && now() - began < 150000; i++) {
        await pause(6000);
        let records;
        try { records = await list(); } catch { continue; }
        const record = records?.find(r => matches(r, digest, head, began));
        if (record) {
          console.log('Independent public checks confirmed by owner workflow', record.id, phase);
          return true;
        }
      }
      throw error;
    }
  };
}
