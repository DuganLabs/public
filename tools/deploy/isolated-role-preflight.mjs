import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { assertUnbound } from './isolated-binding-check.mjs';
import { fresh, kv } from './isolated-product-stage.mjs';
import { account, targets } from './schema-rehearsal.mjs';

// Proposed names occupy a separate namespace from live and public-preview code.
const reservedWorkers = ['gp-role-proof-runner', 'gp-role-proof-tenant', 'gp-role-proof-game',
  'gp-role-proof-leads', 'gp-role-proof-treasury'];
const reservedPages = ['gp-role-proof-game'];
const databases = [...fresh.map(([, id, name]) => ({ id, name })), ...targets];
const ids = [...databases.map(({ id }) => id), ...kv.map(([, id]) => id)];
const missing = [
  'approved writable synthetic account and site D1 identities',
  'deployed isolated product and evidence Workers with independently verified configuration',
  'authenticated rehearsal invocation and synthetic identity fixtures',
];

export function authorizeRolePreflight(env, source) {
  assert.match(source, /^[a-f0-9]{40}$/);
  assert.ok(env.GITHUB_ACTIONS === 'true' && env.GITHUB_REPOSITORY === 'DuganLabs/public'
    && env.GITHUB_EVENT_NAME === 'workflow_dispatch' && env.GITHUB_REF === 'refs/heads/main'
    && env.GITHUB_ACTOR_ID === '23459839' && env.GITHUB_RUN_ATTEMPT === '1'
    && env.GITHUB_SHA === source && env.STAGE_SOURCE === source, 'Unexpected role preflight context');
}

// Metadata only. No application rows, queries, KV values or token material.
// Once a proof Worker exists this first-apply preflight must stop. A post-apply
// verifier needs an exact expected binding set and active version for each target.
export async function checkRolePreflight(get) {
  assert.equal(new Set(ids).size, ids.length, 'Stage resource IDs must be distinct');
  const inventory = await assertUnbound(get, ids, { reservedWorkers, reservedPages });
  assert.ok(inventory.workers > 0 && inventory.pages > 0, 'Account inventory unavailable');
  for (const { id, name } of databases) {
    const { result, success = true } = await get('/d1/database/' + id);
    assert.ok(success === true && result?.uuid === id && result.name === name, 'Unexpected D1 identity');
  }
  for (const [, id, title] of kv) {
    const { result, success = true } = await get('/storage/kv/namespaces/' + id);
    assert.ok(success === true && result?.id === id && result.title === title, 'Unexpected KV identity');
  }
  return {
    scope: 'isolated-role-metadata-only',
    state: 'unbound',
    preparedD1: fresh.map(([, , name]) => name),
    schemaOnlyD1: targets.map(({ name }) => name),
    dedicatedKV: kv.map(([, , name]) => name),
    inventory,
    hostedProof: 'pending',
    missing: [...missing],
  };
}

async function main() {
  const env = process.env;
  const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  authorizeRolePreflight(env, source);
  assert.ok(env.CLOUDFLARE_ISOLATED_ROLE_READ_TOKEN, 'Missing isolated role metadata credential');
  const root = 'https://api.cloudflare.com/client/v4/accounts/' + account;
  const get = async path => {
    const response = await fetch(root + path, {
      method: 'GET', redirect: 'error', signal: AbortSignal.timeout(30_000),
      headers: { Authorization: 'Bearer ' + env.CLOUDFLARE_ISOLATED_ROLE_READ_TOKEN },
    });
    assert.ok(response.ok, 'Metadata request failed');
    const json = await response.json();
    assert.equal(json.success, true, 'Metadata request unconfirmed');
    return json;
  };
  try {
    const receipt = await checkRolePreflight(get);
    writeFileSync(env.GITHUB_STEP_SUMMARY, [
      '### Isolated role preflight',
      '',
      `Source \`${source}\`. Current settings checked for ${receipt.inventory.workers} Workers and ${receipt.inventory.pages} Pages projects.`,
      '',
      'The five D1 databases and two KV namespaces are unbound. Hosted role evidence is pending.',
      ...receipt.missing.map(item => '- ' + item),
      '',
    ].join('\n'), { flag: 'a' });
    writeFileSync('isolated-role-preflight.json', JSON.stringify({ version: 1, source, ...receipt }, null, 2) + '\n');
  } catch {
    // Never emit response payloads, headers, or resource and operator identities.
    console.error('Isolated role preflight stopped before verification.');
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
