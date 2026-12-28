import { createHash } from 'node:crypto';
import { verifyTenantSites } from './verify-tenant-sites.mjs';
import { verifyPublic } from './verify-pages.mjs';

// A correlation key for an authenticated owner attestation, never authorization by itself.
export function receipt(input) {
  const { project, run, phase, version, source } = input ?? {};
  if (!['gp-tenant-site', 't4bs'].includes(project) || !['pre', 'post'].includes(phase)
    || typeof run !== 'string' || !/^[1-9][0-9]{0,19}$/.test(run)
    || typeof version !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(version)
    || typeof source !== 'string' || !/^[a-f0-9]{40}$/.test(source)) {
    throw new Error('Invalid public proof coordinates');
  }
  const record = ['duganlabs-public-proof-v1', project, run, phase, version, source];
  if (project === 'gp-tenant-site' && phase === 'post') record.push('legal-pages-v1', 'portfolio-waitlist-v1');
  return createHash('sha256').update(JSON.stringify(record)).digest('hex');
}

export async function verifyExternal({ project, run, phase, version, source } = {}) {
  const digest = receipt({ project, run, phase, version, source });
  if (project === 'gp-tenant-site') await verifyTenantSites({ includeLegal: phase === 'post', waitlist: phase === 'post' });
  else await verifyPublic('t4bs');
  console.log(digest);
  return digest;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  try {
    if (args.length !== 5) throw new Error('Expected project, promotion run ID, pre or post, version UUID and source SHA');
    const [project, run, phase, version, source] = args;
    await verifyExternal({ project, run, phase, version, source });
  } catch (error) {
    // The public checkers return only fixed hosts, paths and sanitized reasons.
    console.error(error.message);
    process.exitCode = 1;
  }
}
