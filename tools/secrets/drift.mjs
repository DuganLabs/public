#!/usr/bin/env node
/**
 * Compare Cloudflare Worker and Pages secret *names* to tools/secrets/manifest.json.
 * Never prints values. Fails if a Worker or Pages project has a name that is not
 * in its Doppler config list and is not in manifest.waiting.
 *
 * Env: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID
 * Usage: node tools/secrets/drift.mjs
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const manifest = JSON.parse(readFileSync(join(root, 'tools/secrets/manifest.json'), 'utf8'));
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!account || !token) {
  console.error('drift: CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required');
  process.exit(2);
}

const waiting = new Set(Object.keys(manifest.waiting || {}));

async function cf(path) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const body = await res.json();
  if (!res.ok || body.success === false) {
    const msg = (body.errors || []).map((e) => e.message).join('; ') || res.statusText;
    throw new Error(`Cloudflare GET ${path}: ${msg}`);
  }
  return body;
}

async function listWorkers() {
  const names = [];
  let page = 1;
  for (;;) {
    const body = await cf(`/accounts/${account}/workers/scripts?per_page=100&page=${page}`);
    for (const s of body.result || []) names.push(s.id || s.name);
    const info = body.result_info || {};
    if (page >= (info.total_pages || 1) || !(body.result || []).length) break;
    page += 1;
  }
  return names;
}

async function workerSecretNames(script) {
  const body = await cf(`/accounts/${account}/workers/scripts/${encodeURIComponent(script)}/secrets`);
  return (body.result || []).map((s) => s.name).sort();
}

async function listPages() {
  const body = await cf(`/accounts/${account}/pages/projects`);
  return (body.result || []).map((p) => p.name);
}

async function pagesSecretNames(project) {
  const body = await cf(`/accounts/${account}/pages/projects/${encodeURIComponent(project)}`);
  const names = new Set();
  const env = body.result?.deployment_configs || {};
  for (const kind of ['production', 'preview']) {
    const ev = env[kind]?.env_vars || env[kind]?.envVars || {};
    for (const [k, meta] of Object.entries(ev)) {
      if (meta && (meta.type === 'secret_text' || meta.type === 'secret')) names.add(k);
    }
  }
  return [...names].sort();
}

const issues = [];
const workers = await listWorkers();
for (const name of workers) {
  const have = await workerSecretNames(name);
  const entry = manifest.workers?.[name];
  if (!entry) {
    if (have.length) issues.push(`${name}: not in manifest, has secret names ${have.join(', ')}`);
    continue;
  }
  const allowed = new Set([...(entry.secrets || []), ...waiting]);
  const unexpected = have.filter((n) => !allowed.has(n));
  if (unexpected.length) {
    issues.push(`${name}: secret names not in Doppler config ${entry.config || '(none)'} or waiting list: ${unexpected.join(', ')}`);
  }
}

const pages = await listPages();
for (const name of pages) {
  const have = await pagesSecretNames(name);
  const entry = manifest.pages?.[name] || { secrets: [] };
  const allowed = new Set([...(entry.secrets || []), ...waiting]);
  const unexpected = have.filter((n) => !allowed.has(n));
  if (unexpected.length) {
    issues.push(`pages/${name}: secret names not in Doppler config ${entry.config || '(none)'} or waiting list: ${unexpected.join(', ')}`);
  }
}

if (issues.length) {
  console.error('secrets drift (names only):');
  for (const i of issues) console.error(`  - ${i}`);
  process.exit(1);
}
console.log(`secrets drift: ok (${workers.length} workers, ${pages.length} pages projects)`);
