#!/usr/bin/env node
// Remove orphaned svc-test-owner passkeys from dl-leads owner_passkeys (tools/auth/test-owner.md).
// An orphan is a test-owner passkey the server registered but whose private key was never saved (an enrollment
// that failed half-way); it can never sign in. Only rows whose email is the test owner's AND whose rp_id is --rp,
// other than the one TEST_OWNER_CREDENTIALS keeps, are touched. The owner's real keys never match.
//
//   doppler run -p duganlabs -c repository -- node tools/auth/remove-orphan-test-owner.mjs --rp pendingbusiness.com [--expect N] [--apply] [--staging]
//
// Dry run by default: lists only short id prefixes and the count. --apply runs one DELETE scoped by id, email and
// rp_id, then re-reads to confirm. Prints no email, key or full credential id.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { planOrphanRemoval, deleteSql } from './test-owner-lib.mjs';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i === -1 ? undefined : args[i + 1]; };
const rpId = String(opt('--rp') || '').toLowerCase();
const expect = opt('--expect') === undefined ? undefined : Number(opt('--expect'));
const apply = args.includes('--apply');
const staging = args.includes('--staging');
if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(rpId)) { console.error('usage: --rp <domain> [--expect N] [--apply --expect N] [--staging]'); process.exit(2); }
if (expect !== undefined && (!Number.isInteger(expect) || expect < 0)) { console.error('--expect must be a non-negative integer'); process.exit(2); }
if (apply && expect === undefined) { console.error('REFUSED: --apply needs --expect N (the number of orphans the dry run showed)'); process.exit(2); }

const testEmail = (process.env.TEST_OWNER_EMAILS || '').split(',')[0];
let creds = {};
try { creds = JSON.parse(process.env.TEST_OWNER_CREDENTIALS || '{}'); } catch { console.error('TEST_OWNER_CREDENTIALS is not JSON'); process.exit(2); }
const keepId = creds[rpId]?.id;

const leadsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../services/leads');
const db = staging ? 'dl-leads-staging' : 'dl-leads';
function d1(sql) {
  const a = ['--yes', 'wrangler@4', 'd1', 'execute', db, '--remote', '--json', '--command', sql];
  if (staging) a.push('--env', 'staging');
  const r = spawnSync('npx', a, { cwd: leadsDir, encoding: 'utf8' });
  const out = r.stdout || '';
  try { return JSON.parse(out.slice(out.indexOf('[')))[0].results ?? []; } catch { console.error('wrangler d1 execute failed'); process.exit(1); }
}
const select = () => d1(`SELECT credential_id, email, rp_id FROM owner_passkeys WHERE rp_id = '${rpId}'`);

let plan;
try { plan = planOrphanRemoval(select(), { testEmail, keepId, rpId, expect }); } catch (e) { console.error(`REFUSED: ${e.message}`); process.exit(1); }
const short = (id) => id.slice(0, 6) + '…';
console.log(`${db} ${rpId}: keep ${short(plan.kept)}; ${plan.orphans.length} orphan(s): ${plan.orphans.map(short).join(', ') || 'none'}`);
if (!apply || !plan.orphans.length) { if (plan.orphans.length) console.log('dry run; add --apply to delete exactly these'); process.exit(0); }
d1(deleteSql({ orphans: plan.orphans, testEmail, rpId }));
const after = planOrphanRemoval(select(), { testEmail, keepId, rpId });
console.log(after.orphans.length === 0 ? `removed ${plan.orphans.length}; kept ${short(after.kept)}` : 'REMOVAL INCOMPLETE');
process.exit(after.orphans.length === 0 ? 0 : 1);
