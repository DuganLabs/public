// Explicit main-only preparation of the synthetic stores. No Worker upload,
// public ingress, secrets sync, registration, real identities or application seeds.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { account, targets, ledgerQuery } from './schema-rehearsal.mjs';
import { syntheticDDL } from './synthetic-ddl.mjs';
import { assertUnbound } from './isolated-binding-check.mjs';

export const fresh = Object.freeze([
  ['game', '0eb53af6-8f14-4fbb-be9e-c41f9536853a', 't4bs-game-synthetic-staging'],
  ['household', '26f40b38-0bbb-45b2-8a41-30398b9960ce', 'household-synthetic-staging'],
  ['treasury', '0a432c95-d8c1-4d73-84b8-31c672c20490', 'pendingbusiness-synthetic-staging'],
].map(Object.freeze));
export const kv = Object.freeze([
  ['OG_CACHE', 'b5b65a1b20e84b55981c69912555b259', 't4bs-og-synthetic-staging'],
  ['GREENPUT_SESSIONS', 'c73e6da7c4d14f95b68f5ae5f3ba15ee', 'greenput-sessions-synthetic-staging'],
].map(Object.freeze));
const ids = [...fresh, ...kv].map(([, id]) => id).concat(targets.map(t => t.id));
const schema = "SELECT sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf*' AND sql IS NOT NULL";
const digest = rows => createHash('sha256').update(JSON.stringify(rows.slice().sort())).digest('hex');
const path = id => '/d1/database/' + id;

export function authorizeStage(env, head) {
  assert.equal(env.GITHUB_ACTIONS, 'true');
  assert.equal(env.GITHUB_REPOSITORY, 'DuganLabs/public');
  assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch');
  assert.equal(env.GITHUB_REF, 'refs/heads/main');
  assert.equal(env.GITHUB_ACTOR_ID, '23459839');
  assert.equal(env.GITHUB_RUN_ATTEMPT, '1');
  assert.equal(env.CLOUDFLARE_ACCOUNT_ID, account);
  assert.match(head, /^[a-f0-9]{40}$/);
  assert.equal(env.GITHUB_SHA, head);
  assert.equal(env.STAGE_SOURCE, head);
  assert.equal(env.STAGE_SCOPE, 'prepare-empty-synthetic-stores');
}

// Expose no generic SQL or configurable endpoints to the workflow dispatcher.
// The two existing rehearsal stores are read-only and never receive schema SQL.
export async function prepareStage(request, receipt) {
  assert.equal(new Set(ids).size, 7);
  const get = url => request(url);
  const query = async (id, sql) => {
    const { result } = await request(path(id) + '/query', sql);
    assert.ok(Array.isArray(result) && result.length > 0 && result.every(r => r.success === true), 'D1 query failed');
    return result.flatMap(r => {
      assert.ok(Array.isArray(r.results), 'Missing D1 results');
      return r.results;
    });
  };
  const identity = async (id, name) => {
    const { result } = await get(path(id));
    assert.ok(result?.uuid === id && result.name === name, 'Unexpected D1 identity');
  };
  receipt.status = 'preflight';
  receipt.inventory = await assertUnbound(get, ids);
  assert.ok(receipt.inventory.workers > 0 && receipt.inventory.pages > 0, 'Account inventory unavailable');
  const list = await get('/storage/kv/namespaces?per_page=100&page=1');
  assert.equal(list.result_info.total_count, list.result.length, 'KV inventory incomplete');
  for (const [, id, title] of kv) {
    assert.ok(list.result.some(x => x.id === id && x.title === title), 'Unexpected KV identity');
  }
  receipt.namespaces = kv.map(([binding]) => binding);
  receipt.ledgers = {};
  for (const t of targets) {
    await identity(t.id, t.name);
    const names = (await query(t.id, ledgerQuery(t))).map(x => x.name);
    assert.equal(names.length, t.count + t.files.length);
    assert.equal(new Set(names).size, names.length);
    assert.ok(t.files.every(file => names.includes(file)), 'Incomplete rehearsal ledger');
    receipt.ledgers[t.name] = names.length;
  }

  const inspect = async id => (await query(id, schema)).map(row => row.sql.replace(/\s+/g, ' ').trim());
  const checkEmpty = async (id, sql) => {
    const probes = sql.filter(s => s.startsWith('CREATE TABLE ')).map(s => {
      const table = /^CREATE TABLE ([a-z_]+) /.exec(s)[1];
      return 'EXISTS (SELECT 1 FROM "' + table + '" LIMIT 1)';
    });
    // D1 allows at most five compound SELECT terms. Use a single scalar
    // projection even for the ten game and thirteen treasury tables.
    assert.ok(probes.length > 0);
    const rows = await query(id, 'SELECT ' + probes.join(' + ') + ' AS populated');
    assert.ok(rows.length === 1 && rows[0].populated === 0, 'Expected empty synthetic tables');
  };
  const plans = [];
  receipt.databases = {};
  for (const [key, id, name] of fresh) {
    const sql = syntheticDDL(key);
    assert.ok(sql.every(s => /^CREATE (?:TABLE|(?:UNIQUE )?INDEX) [a-z_]+ [^;]+$/.test(s)));
    await identity(id, name);
    const observed = await inspect(id);
    const sha256 = digest(sql);
    // An ambiguous reply may leave an already-complete store. Reconcile
    // exactly on a new reviewed run, never replay DDL or repair partials.
    assert.ok(!observed.length || digest(observed) === sha256, 'Unrecognized or partial synthetic schema');
    if (observed.length) await checkEmpty(id, sql);
    const entry = { objects: sql.length, sha256, status: observed.length ? 'matched' : 'empty' };
    receipt.databases[name] = entry;
    plans.push({ id, name, sql, entry });
  }

  receipt.status = 'preparing';
  for (const { id, name, sql, entry } of plans) {
    if (entry.status === 'empty') {
      await identity(id, name);
      assert.equal((await inspect(id)).length, 0);
      entry.status = 'unconfirmed';
      await query(id, sql.join(';\n') + ';');
    }
    assert.equal(digest(await inspect(id)), entry.sha256, 'D1 schema differs from reviewed CREATE statements');
    await checkEmpty(id, sql);
    entry.status = entry.status === 'matched' ? 'already prepared' : 'prepared';
  }
  await assertUnbound(get, ids);
  receipt.status = 'verified unbound';
}

async function main() {
  const env = process.env;
  const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  authorizeStage(env, source);
  assert.ok(env.CLOUDFLARE_API_TOKEN, 'Missing staging credential');
  const root = 'https://api.cloudflare.com/client/v4/accounts/' + account;
  const receipt = { source, scope: 'isolated schema and storage metadata only' };
  const request = async (url, sql) => {
    const query = sql !== undefined;
    if (query) {
      const previous = targets.find(t => url === path(t.id) + '/query');
      const scratch = fresh.find(([, id]) => url === path(id) + '/query');
      if (previous) assert.equal(sql, ledgerQuery(previous));
      else {
        assert.ok(scratch, 'Unrecognized staging database');
        assert.ok(sql === schema || (sql.startsWith('SELECT EXISTS ') && !sql.includes(';')) ||
          sql === syntheticDDL(scratch[0]).join(';\n') + ';', 'Unrecognized staging statement');
      }
    } else assert.ok(/^\/(?:workers\/scripts(?:\/[a-zA-Z0-9_-]+\/settings)?|pages\/projects|storage\/kv\/namespaces|d1\/database\/[a-f0-9-]+)(?:\?[\d=&a-z_]+)?$/.test(url));
    const response = await fetch(root + url, {
      method: query ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { Authorization: 'Bearer ' + env.CLOUDFLARE_API_TOKEN, 'Content-Type': 'application/json' },
      body: query ? JSON.stringify({ sql }) : undefined,
    });
    assert.ok(response.ok, 'Stage metadata or query failed with HTTP ' + response.status);
    const json = await response.json();
    assert.equal(json.success, true, 'Stage API did not confirm success');
    return json;
  };
  try {
    await prepareStage(request, receipt);
  } catch (error) {
    // Never emit request objects, API responses, bindings, provider errors or row data.
    const reason = error.code === 'ERR_ASSERTION' && !error.generatedMessage && /^[A-Za-z0-9 .-]{1,100}$/.test(error.message) ? error.message : 'unconfirmed response';
    console.error('Synthetic stage stopped in ' + receipt.status + ' (' + reason + ')');
    process.exitCode = 1;
  } finally {
    writeFileSync('isolated-stage-receipt.json', JSON.stringify(receipt, null, 2) + '\n');
    console.log(JSON.stringify(receipt));
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
