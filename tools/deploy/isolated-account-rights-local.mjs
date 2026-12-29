// Exercise both exact compiled modules under local Workerd. Only the Workflow
// event and single no-retry step are simulated. Never accept remote bindings.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { priorReaders, rightsScope, sqlFiles } from './isolated-account-rights-contract.mjs';
import { rightsFixturePlan, verifyRightsPackage } from './isolated-account-rights-package.mjs';
import { fixtureAccount, fixtureKey, signup } from './isolated-reader-fixtures.mjs';

const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = require(require.resolve('miniflare', { paths: [dirname(require.resolve('wrangler'))] }));
const directory = resolve('dist/isolated-account-rights');

// SQLite parses the historical DDL, including compound trigger bodies. Copy
// only this in-memory catalog and its source-defined seed rows to local D1.
async function initialize(db, part) {
  using source = new DatabaseSync(':memory:');
  for (const entry of rightsFixturePlan(part).entries) source.exec(entry.sql);
  for (const item of sqlFiles.filter(item => item.part === part)) {
    source.exec(readFileSync(join(directory, item.file), 'utf8'));
  }
  const statements = [];
  for (const { name, type, sql } of source.prepare(
    "SELECT name,type,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND sql IS NOT NULL ORDER BY rowid"
  ).all()) {
    statements.push(db.prepare(sql));
    if (type !== 'table') continue;
    assert.match(name, /^[a-z][a-z0-9_]*$/i);
    for (const row of source.prepare('SELECT * FROM ' + name).all()) {
      const values = Object.values(row);
      statements.push(db.prepare('INSERT INTO ' + name + ' VALUES (' + values.map(() => '?').join(',') + ')').bind(...values));
    }
  }
  for (let start = 0; start < statements.length; start += 32) await db.batch(statements.slice(start, start + 32));
}

const driver = `
  import runner, { PrivateReaderProof } from './rights-runner.mjs';
  export default {
    async fetch(request, env, ctx) {
      if (request.method !== 'POST') return runner.fetch(request, env, ctx);
      const event = { instanceId: 'account-rights-' + env.EXPECTED_RUN,
        payload: { source: env.EXPECTED_SOURCE, scope: env.RIGHTS_SCOPE } };
      let steps = 0;
      const result = await new PrivateReaderProof(ctx, env).run(event, {
        do(name, options, run) {
          if (++steps !== 1 || options.retries.limit !== 0) throw new Error('Unexpected Workflow step');
          return run();
        },
      });
      return Response.json({ steps, result });
    },
  };
`;

const source = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const context = { source, run: process.env.GITHUB_RUN_ID, attempt: process.env.GITHUB_RUN_ATTEMPT };
const manifest = await verifyRightsPackage(directory, context);
const modules = ['rights-runner.mjs', 'leads.mjs'].map(file => ({ type: 'ESModule', path: join(directory, file) }));
let outbound = 0;
const common = {
  compatibilityDate: '2026-11-01', compatibilityFlags: ['nodejs_compat', 'fetch_redirect_error'],
  bindings: { RIGHTS_SCOPE: rightsScope, EXPECTED_SOURCE: source, EXPECTED_RUN: manifest.run },
  outboundService() { outbound++; return new Response(null, { status: 403 }); },
};
const mf = new Miniflare(convertV4MiniflareOptions({ host: '127.0.0.1', cf: false, d1Persist: false, workers: [
  { ...common, name: 'driver', d1Databases: { FIXTURE_ACCOUNT: 'local-account', FIXTURE_LEADS: 'local-leads' },
    serviceBindings: { RIGHTS_LEADS: { name: 'leads', entrypoint: 'PrivateAccountRightsLeads' } },
    modules: [{ type: 'ESModule', path: join(directory, 'local.mjs'), contents: driver }, ...modules] },
  { ...common, name: 'leads', d1Databases: { LEADS_DB: 'local-leads' }, modules },
] }));
try {
  const account = await mf.getD1Database('FIXTURE_ACCOUNT', 'driver');
  const leads = { DB: await mf.getD1Database('FIXTURE_LEADS', 'driver'),
    DSAR_SIGNING_SECRET: fixtureKey(), CONSENT_ENC_KEY: fixtureKey(), BOOKING_LINK_SECRET: fixtureKey() };
  await initialize(account, 'account');
  await initialize(leads.DB, 'leads');
  for (const subject of priorReaders) {
    const fixture = await fixtureAccount({ account, leads, subject, ownerSecret: fixtureKey() });
    await fixture.link();
    for (const tenant of ['boxsized', 'visitnorthwood']) await signup(leads, fixture.email, tenant);
  }
  const url = 'https://local.invalid/';
  assert.equal((await mf.dispatchFetch(url)).status, 404);
  assert.equal((await (await mf.getWorker('leads')).fetch(url)).status, 404);
  const response = await mf.dispatchFetch(url, { method: 'POST' });
  assert.equal(response.status, 200);
  const { steps, result } = await response.json();
  assert.equal(steps, 1);
  assert.deepEqual(result, { exportHttp: [200, 409], leadCommits: 1, accountCommits: 1, finalAudits: 1,
    heldCaseRefused: true, peerRetained: true });
  assert.equal(outbound, 0);
  const summary = [
    '### Local Workerd account rights rehearsal',
    'Source `' + source + '` · run ' + manifest.run + ' · two disposable D1 stores · no outbound requests',
    'Verified single-use export (HTTP 200 and 409), held-case refusal, account and audit rollback, exact retry and peer preservation.',
    'One Leads commit, one account commit and one final audit. Hosted access and delivery remain unverified.',
    ...manifest.files.map(({ file, sha256 }) => '- `' + file + '` SHA-256 `' + sha256 + '`'),
  ].join('\n\n') + '\n';
  console.log(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
} finally {
  await mf.dispose();
}
