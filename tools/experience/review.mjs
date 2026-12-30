#!/usr/bin/env node
// Aggregate-only operational review. No device tracking, logs or artifacts.
import { collectExperienceHealth, EXPERIENCE_WINDOW } from '../../libs/greenput/src/experience-operations.js';
import { evaluateExperienceHealth } from '../../libs/greenput/src/experience-learning.js';

export async function reviewWindow(request, accountId, now = Date.now()) {
  // Let delayed logs settle. A repeated run in this interval selects the same
  // tumbling window, with no accumulator or double counting.
  const end = Math.floor((now - 900000) / EXPERIENCE_WINDOW) * EXPERIENCE_WINDOW;
  const aggregate = await collectExperienceHealth(request, accountId, end - EXPERIENCE_WINDOW, end);
  return evaluateExperienceHealth(aggregate);
}

export function verdict(report) {
  return {
    incomplete: report.missing.length > 0,
    review: report.learning.some(x => x.decision === 'investigate'),
  };
}

// Keep provider response bodies and request details out of public diagnostics.
export function coverageWarnings(missing, denied) {
  const warnings = [];
  for (const [group, keys] of [['Database', ['api']], ['Worker', ['sites','leads','contact']]]) {
    if (keys.some(key => missing.includes(key))) {
      warnings.push(group + ' aggregate ' + (denied.has(group) ? 'read denied.' : 'unavailable.'));
    }
  }
  return warnings;
}

if (import.meta.main) {
  try {
    const { CLOUDFLARE_API_TOKEN_READONLY: token, CLOUDFLARE_ACCOUNT_ID: account } = process.env;
    if (!token || !account || !/^[a-f0-9]{32}$/.test(account)) {
      console.error('::error::Read-only configuration unavailable.');
      throw Error();
    }
    const denied = new Set();
    const result = await reviewWindow(async ({ method, path, query, body }) => {
      const url = new URL('https://api.cloudflare.com/client/v4' + path);
      if (query) url.search = new URLSearchParams(query).toString();
      const response = await fetch(url, {
        method, redirect:'error', signal:AbortSignal.timeout(15000),
        headers: { authorization: 'Bearer ' + token, 'content-type':'application/json' },
        ...(body ? {body:JSON.stringify(body)} : {}),
      });
      if (response.status === 401 || response.status === 403) {
        denied.add(path.includes('/d1/') ? 'Database' : 'Worker');
      }
      if (!response.ok) throw Error();
      return response.json();
    }, account);
    // Keep public runs free of counts, paths, identifiers and exception text.
    if (!process.env.CI && !process.env.GITHUB_ACTIONS && process.argv[2] === '--private') {
      console.log(JSON.stringify(result, null, 2));
    }
    const status = verdict(result);
    if (status.review) {
      console.log('::warning::Experience Intelligence needs private review. Run the aggregate check in the owner environment.');
    }
    if (status.incomplete) {
      for (const warning of coverageWarnings(result.missing, denied)) console.error('::error::' + warning);
      throw Error();
    }
    console.log('Experience Intelligence review completed.');
  } catch {
    console.error('Aggregate log coverage unavailable. Verify read access and source health privately.');
    process.exitCode = 1;
  }
}
