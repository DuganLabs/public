#!/usr/bin/env node
// Fail-closed retirement of legacy Cloudflare Worker scripts after a production
// `wrangler deploy`. Verifies zero attached Custom Domains, zero zone routes,
// zero active Worker service bindings, and zero Pages service bindings before
// issuing any DELETE. Never passes `?force=true`.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

/**
 * Parse top-level and `[env.*]` Worker `name` values from a wrangler.toml file.
 * All returned names are protected from accidental deletion.
 */
export function parseProtectedWorkerNames(tomlText) {
  const names = new Set();
  let inSection = true; // top-level before first [section]
  for (const rawLine of String(tomlText).split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const section = /^\[([^\]]+)\]$/.exec(line);
    if (section) {
      inSection = /^env\.[^.]+$/.test(section[1].trim());
      continue;
    }
    if (!inSection) continue;
    const m = /^name\s*=\s*"([^"]+)"/.exec(line);
    if (m && m[1].trim()) names.add(m[1].trim());
  }
  return names;
}

async function cfRequest(fetchImpl, token, path, init = {}) {
  const res = await fetchImpl(`https://api.cloudflare.com/client/v4${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.success) {
    const errs = Array.isArray(body?.errors)
      ? body.errors.map((e) => `${e.code ?? ''}:${e.message ?? ''}`).join(', ')
      : `HTTP ${res.status}`;
    throw new Error(`Cloudflare API ${init.method ?? 'GET'} ${path} failed: ${errs}`);
  }
  return body;
}

async function listPaginated(fetchImpl, token, basePath, perPage) {
  const out = [];
  let page = 1;
  for (;;) {
    const sep = basePath.includes('?') ? '&' : '?';
    const body = await cfRequest(fetchImpl, token, `${basePath}${sep}per_page=${perPage}&page=${page}`);
    const items = Array.isArray(body.result) ? body.result : [];
    out.push(...items);
    const totalPages = body.result_info?.total_pages ?? 1;
    if (page >= totalPages || items.length === 0) break;
    page += 1;
  }
  return out;
}

/**
 * Verify each present script in `scripts` is completely unattached, then delete
 * it from Cloudflare Workers without `?force=true`.
 */
export async function retireWorkers({
  configPath,
  scripts,
  accountId,
  token,
  fetchImpl = fetch,
  log = console.log,
}) {
  const targetList = [];
  const seen = new Set();
  for (const raw of scripts ?? []) {
    const name = String(raw ?? '').trim();
    if (name && !seen.has(name)) {
      seen.add(name);
      targetList.push(name);
    }
  }
  if (targetList.length === 0) {
    throw new Error('retireWorkers must be a non-empty list of Worker script names');
  }
  if (!accountId || !String(accountId).trim()) {
    throw new Error('CLOUDFLARE_ACCOUNT_ID is required for retireWorkers');
  }
  if (!token || !String(token).trim()) {
    throw new Error('CLOUDFLARE_API_TOKEN is required for retireWorkers');
  }

  const protectedNames = parseProtectedWorkerNames(readFileSync(configPath, 'utf8'));
  if (protectedNames.size === 0) {
    throw new Error(`Could not find top-level Worker name in ${configPath}`);
  }
  const collisions = targetList.filter((name) => protectedNames.has(name));
  if (collisions.length > 0) {
    throw new Error(`Refusing to retire protected target Worker(s): ${collisions.join(', ')}`);
  }

  const acct = encodeURIComponent(String(accountId).trim());
  const allScripts = await listPaginated(fetchImpl, token, `/accounts/${acct}/workers/scripts`, 100);
  const existingScripts = new Set(allScripts.map((s) => s.id ?? s.name).filter(Boolean));

  const toDelete = [];
  const alreadyDeleted = [];
  for (const name of targetList) {
    if (existingScripts.has(name)) {
      toDelete.push(name);
    } else {
      log(`already deleted ${name}`);
      alreadyDeleted.push(name);
    }
  }
  if (toDelete.length === 0) {
    return { deleted: [], alreadyDeleted };
  }

  const toDeleteSet = new Set(toDelete);

  // 1. Check Custom Domains.
  const domainsResp = await cfRequest(fetchImpl, token, `/accounts/${acct}/workers/domains`);
  const attachedDomains = (Array.isArray(domainsResp.result) ? domainsResp.result : [])
    .filter((d) => toDeleteSet.has(d.service))
    .map((d) => `${d.hostname} -> ${d.service}`);
  if (attachedDomains.length > 0) {
    throw new Error(`Refusing to retire workers with attached Custom Domains: ${attachedDomains.join(', ')}`);
  }

  // 2. Check zone routes across all zones.
  const zones = await listPaginated(fetchImpl, token, '/zones', 50);
  const attachedRoutes = [];
  for (const z of zones) {
    const routesResp = await cfRequest(fetchImpl, token, `/zones/${z.id}/workers/routes`);
    for (const r of Array.isArray(routesResp.result) ? routesResp.result : []) {
      if (toDeleteSet.has(r.script)) {
        attachedRoutes.push(`${z.name}: ${r.pattern} -> ${r.script}`);
      }
    }
  }
  if (attachedRoutes.length > 0) {
    throw new Error(`Refusing to retire workers with attached zone routes: ${attachedRoutes.join(', ')}`);
  }

  // 3. Check active Worker service bindings.
  const activeScripts = [...existingScripts].filter((s) => !toDeleteSet.has(s));
  const workerBindings = [];
  for (const s of activeScripts) {
    const settingsResp = await cfRequest(
      fetchImpl,
      token,
      `/accounts/${acct}/workers/scripts/${encodeURIComponent(s)}/settings`,
    );
    for (const b of Array.isArray(settingsResp.result?.bindings) ? settingsResp.result.bindings : []) {
      if (b.type === 'service' && toDeleteSet.has(b.service)) {
        workerBindings.push(`${s}.${b.name} -> ${b.service}`);
      }
    }
  }
  if (workerBindings.length > 0) {
    throw new Error(`Refusing to retire workers referenced by active Worker service bindings: ${workerBindings.join(', ')}`);
  }

  // 4. Check Pages service bindings.
  const pages = await listPaginated(fetchImpl, token, `/accounts/${acct}/pages/projects`, 10);
  const pagesBindings = [];
  for (const p of pages) {
    for (const envName of ['production', 'preview']) {
      const services = p.deployment_configs?.[envName]?.services ?? {};
      for (const [bName, cfg] of Object.entries(services)) {
        if (toDeleteSet.has(cfg?.service)) {
          pagesBindings.push(`pages/${p.name}[${envName}].${bName} -> ${cfg.service}`);
        }
      }
    }
  }
  if (pagesBindings.length > 0) {
    throw new Error(`Refusing to retire workers referenced by Pages service bindings: ${pagesBindings.join(', ')}`);
  }

  const deleted = [];
  for (const script of toDelete) {
    await cfRequest(
      fetchImpl,
      token,
      `/accounts/${acct}/workers/scripts/${encodeURIComponent(script)}`,
      { method: 'DELETE' },
    );
    log(`deleted retired worker ${script}`);
    deleted.push(script);
  }

  return { deleted, alreadyDeleted };
}

if (process.argv[1] && basename(process.argv[1]) === 'retire-workers.mjs') {
  const deployCfgPath = process.argv[2];
  if (!deployCfgPath) {
    console.error('usage: retire-workers.mjs <path/to/deploy.json>');
    process.exit(2);
  }
  const deployCfg = JSON.parse(readFileSync(deployCfgPath, 'utf8'));
  const scripts = deployCfg.retireWorkers ?? [];
  const configPath = deployCfg.config;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID ?? '';
  const token = process.env.CLOUDFLARE_API_TOKEN ?? '';
  const summary = await retireWorkers({ configPath, scripts, accountId, token });
  console.log(
    `retire-workers: deleted=${summary.deleted.length} alreadyDeleted=${summary.alreadyDeleted.length}`,
  );
}
