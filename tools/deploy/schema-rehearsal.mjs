import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

export const account = '046964627ae7e0f1c9182b7bc76a96b0';
const reviewed = '17af914d9ca607dd222705c29b86eb5401e82523';
export const targets = Object.freeze([
  Object.freeze({ id: '2730a41d-381a-4095-8d0d-ee006db1a40b', name: 'dl-leads-schema-rehearsal',
    base: 'f80015246276cd699bb39cdf5e40e41ce600682f', dir: 'services/leads/migrations', ledger: 'd1_migrations', count: 23,
    files: ['0024_tenant_publication.sql', '0025_tenant_preparation.sql', '0026_project_inquiries.sql', '0027_archive_publications.sql'] }),
  Object.freeze({ id: '7e37da6f-9d32-4193-8e7d-508404756d93', name: 'greenput-schema-rehearsal',
    base: '855afa82f2d35dab48140f9038009ab8430aa4a2', dir: 'apps/greenput-platform/workspace/migrations', ledger: 'schema_migrations', count: 43,
    schema: 'apps/greenput-platform/workspace/schema.sql',
    files: ['049-consumer-governance.sql', '050-tenant-memberships.sql', '051-business-projects.sql', '052-service-authoring.sql', '053-tenant-handoffs.sql', '054-consumer-requests.sql', '055-tenant-admin-decisions.sql', '056-listing-claims.sql', '057-consumer-hold-events.sql', '058-reader-choices.sql', '059-service-requests.sql'] }),
]);
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const hash = value => createHash('sha256').update(value).digest('hex');
const sqlText = value => "'" + value.replaceAll("'", "''") + "'";
const blob = (rev, path) => git('show', rev + ':' + path);
export const schemaQuery = "SELECT name,type,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf%' ORDER BY name,type";
export const ledgerQuery = t => "SELECT name FROM " + t.ledger + " ORDER BY name";

export function plan(t, source) {
  assert(targets.includes(t), 'Unknown scratch target');
  assert.match(source, /^[a-f0-9]{40}$/);
  const paths = git('ls-tree', '-r', '--name-only', t.base, t.dir).trim().split(/\r?\n/).filter(p => p.endsWith('.sql')).sort();
  const names = paths.map(p => p.split('/').at(-1));
  assert.equal(names.length, t.count, 'Unexpected baseline ledger');
  const candidates = t.files.map(name => {
    const path = t.dir + '/' + name;
    const sql = blob(reviewed, path);
    assert.equal(hash(blob(source, path)), hash(sql), 'Candidate differs from reviewed SQL: ' + path);
    return { name, sql, digest: hash(sql) };
  });
  const ledger = t.schema
    ? 'CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);'
    : 'CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP);';
  const insert = name => 'INSERT INTO ' + t.ledger + '(name) VALUES (' + sqlText(name) + ');';
  const baseline = t.schema
    ? [{ name: 'baseline-schema.sql', sql: blob(t.base, t.schema) }, { name: 'baseline-ledger', sql: ledger + '\n' + names.map(insert).join('\n') }]
    : [{ name: 'baseline-ledger', sql: ledger }, ...paths.map((p, i) => ({ name: names[i], sql: blob(t.base, p) + '\n' + insert(names[i]) }))];
  return { baseline, names, candidates: candidates.map(c => ({ ...c, sql: c.sql + '\n' + insert(c.name) })) };
}

export async function rehearse({ source, request, receipt }) {
  const plans = targets.map(t => ({ t, p: plan(t, source) }));
  const meta = async t => {
    const r = await request(t, 'GET', '');
    assert.equal(r.uuid, t.id, 'Unexpected database UUID');
    assert.equal(r.name, t.name, 'Unexpected database name');
  };
  const query = async (t, sql) => {
    const r = await request(t, 'POST', '/query', { sql });
    assert(Array.isArray(r) && r.length && r.every(x => x.success === true), 'SQL batch did not succeed');
    return r.flatMap(x => x.results ?? []);
  };
  const bookmark = async t => {
    const result = await request(t, 'GET', '/time_travel/bookmark');
    assert.equal(typeof result.bookmark, 'string');
    assert.match(result.bookmark, /^[a-zA-Z0-9-]+$/);
    return result.bookmark;
  };
  const describe = async t => (await query(t, schemaQuery)).map(({ name, type, sql }) => ({ name, type, ddlSha256: hash(sql ?? '') }));
  const ledger = async t => (await query(t, ledgerQuery(t))).map(x => x.name);
  // Preflight *both* before writing either database, and refuse reruns on nonempty scratch.
  for (const { t } of plans) {
    await meta(t);
    assert.deepEqual(await describe(t), [], 'Scratch is not empty: ' + t.name);
    receipt.databases[t.name] = { id: t.id, emptyBookmark: await bookmark(t), baseline: t.base };
  }
  for (const { t, p } of plans) {
    const entry = receipt.databases[t.name];
    entry.baselineFiles = p.baseline.map(b => ({ name: b.name, sha256: hash(b.sql) }));
    for (const b of p.baseline) await query(t, b.sql);
    assert.deepEqual(await ledger(t), p.names, 'Baseline ledger mismatch');
    entry.baselineSchema = await describe(t);
    entry.baselineBookmark = await bookmark(t);
    entry.candidates = [];
    for (const c of p.candidates) {
      await query(t, c.sql);
      entry.candidates.push({ name: c.name, sha256: c.digest });
    }
    entry.finalLedger = await ledger(t);
    assert.deepEqual(entry.finalLedger, [...p.names, ...t.files].sort(), 'Final ledger mismatch');
    entry.finalSchema = await describe(t);
    entry.finalBookmark = await bookmark(t);
  }
}
export function authorize(env, runGit = git) {
  const source = env.REHEARSAL_SOURCE;
  assert.equal(env.GITHUB_ACTIONS, 'true');
  assert.equal(env.GITHUB_REPOSITORY, 'DuganLabs/public');
  assert.equal(env.GITHUB_REF, 'refs/heads/main');
  assert.equal(env.GITHUB_ACTOR_ID, '23459839');
  assert.equal(env.SYNTHETIC_CONFIRMED, 'true');
  assert.equal(source, env.GITHUB_SHA);
  assert.match(source, /^[a-f0-9]{40}$/);
  assert.equal(source, runGit('rev-parse', 'HEAD').trim());
  assert.equal(env.CLOUDFLARE_ACCOUNT_ID, account);
  if (env.GITHUB_EVENT_NAME === 'push') {
    const before = env.REHEARSAL_BEFORE;
    assert.match(before, /^[a-f0-9]{40}$/);
    assert.notEqual(before, '0'.repeat(40));
    runGit('merge-base', '--is-ancestor', before, source);
    assert(runGit('diff', '--name-only', before, source, '--', '.github/workflows/schema-rehearsal.yml', 'tools/deploy/schema-rehearsal.mjs').trim(), 'No rehearsal source path changed');
  } else {
    assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch');
  }
  return source;
}
async function main() {
  const source = authorize(process.env);
  const token = process.env.CLOUDFLARE_API_TOKEN;
  assert(token, 'Missing staging D1 API token');
  const request = async (t, method, suffix, body) => {
    assert(targets.includes(t));
    assert(['', '/query', '/time_travel/bookmark'].includes(suffix));
    assert.equal(method, suffix === '/query' ? 'POST' : 'GET');
    const url = 'https://api.cloudflare.com/client/v4/accounts/' + account + '/d1/database/' + t.id + suffix;
    const response = await fetch(url, { method, redirect: 'error', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const json = await response.json();
    assert(response.ok && json.success === true, 'D1 API failed: ' + response.status + ' (' + t.name + suffix + ')');
    return json.result;
  };
  const receipt = { source, baselineKind: 'synthetic rehearsal, no production records', databases: {}, complete: false };
  try {
    await rehearse({ source, request, receipt });
    receipt.complete = true;
  } finally {
    writeFileSync('schema-rehearsal-receipt.json', JSON.stringify(receipt, null, 2) + '\n');
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
