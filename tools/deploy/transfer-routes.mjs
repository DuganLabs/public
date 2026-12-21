#!/usr/bin/env node
// Atomically transfer existing Cloudflare Worker zone routes from an explicit
// allowlist of legacy Worker scripts to the target Worker before `wrangler deploy`.
// Fail-closed: refuses to reassign any route currently owned by a script outside
// `transferRoutesFrom` (so sibling apps like pending-business, greenput-tenant,
// greenput-api, and greenput-brand can never be touched).
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

/**
 * Parse top-level Worker `name` and zone routes (`{ pattern = "...", zone_name = "..." }`)
 * from a wrangler.toml file. Stops at the first `[env.*]` section and ignores
 * `custom_domain = true` entries and comments.
 */
export function parseZoneRoutes(tomlText) {
  const lines = String(tomlText).split(/\r?\n/);
  const topLines = [];
  for (const line of lines) {
    if (/^\s*\[env\./.test(line)) break;
    topLines.push(line);
  }
  const topText = topLines.join('\n');
  const nameMatch = /^name\s*=\s*"([^"]+)"/m.exec(topText);
  const targetScript = nameMatch ? nameMatch[1].trim() : '';

  const routes = [];
  const routesMatch = /^routes\s*=\s*\[([\s\S]*?)^\]/m.exec(topText);
  if (routesMatch) {
    for (const rawLine of routesMatch[1].split(/\r?\n/)) {
      const line = rawLine.replace(/#.*$/, '').trim();
      if (!line || /custom_domain\s*=\s*true/.test(line)) continue;
      const patternMatch = /\bpattern\s*=\s*"([^"]+)"/.exec(line);
      const zoneMatch = /\bzone_name\s*=\s*"([^"]+)"/.exec(line);
      if (patternMatch && zoneMatch) {
        routes.push({
          pattern: patternMatch[1].trim(),
          zoneName: zoneMatch[1].trim(),
        });
      }
    }
  }
  return { targetScript, routes };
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
  return body.result;
}

/**
 * Reassign matching zone routes in Cloudflare from `allowFrom` scripts to the
 * target Worker defined in `configPath`.
 */
export async function transferRoutes({
  configPath,
  allowFrom,
  token,
  fetchImpl = fetch,
  log = console.log,
}) {
  const allowSet = new Set(
    Array.from(allowFrom ?? [])
      .map((s) => String(s).trim())
      .filter(Boolean),
  );
  if (allowSet.size === 0) {
    throw new Error('transferRoutesFrom must be a non-empty list of Worker script names');
  }
  if (!token || !String(token).trim()) {
    throw new Error('CLOUDFLARE_API_TOKEN is required for transferRoutes');
  }

  const { targetScript, routes } = parseZoneRoutes(readFileSync(configPath, 'utf8'));
  if (!targetScript) {
    throw new Error(`Could not find top-level Worker name in ${configPath}`);
  }
  if (routes.length === 0) {
    return { transferred: [], alreadyAssigned: [], missing: [] };
  }

  const byZone = new Map();
  for (const r of routes) {
    if (!byZone.has(r.zoneName)) byZone.set(r.zoneName, []);
    byZone.get(r.zoneName).push(r.pattern);
  }

  const transferred = [];
  const alreadyAssigned = [];
  const missing = [];

  for (const [zoneName, patterns] of byZone.entries()) {
    const zones = await cfRequest(
      fetchImpl,
      token,
      `/zones?name=${encodeURIComponent(zoneName)}`,
    );
    const zoneId = zones?.[0]?.id;
    if (!zoneId) {
      throw new Error(`Cloudflare zone not found: ${zoneName}`);
    }
    const existingRoutes = (await cfRequest(
      fetchImpl,
      token,
      `/zones/${zoneId}/workers/routes`,
    )) ?? [];

    for (const pattern of patterns) {
      const existing = existingRoutes.find((r) => r.pattern === pattern);
      if (!existing) {
        missing.push({ zoneName, pattern });
        continue;
      }
      if (existing.script === targetScript) {
        alreadyAssigned.push({ zoneName, pattern, id: existing.id });
        continue;
      }
      if (!allowSet.has(existing.script)) {
        throw new Error(
          `Refusing to reassign route ${pattern}: currently assigned to "${existing.script}", not in transferRoutesFrom`,
        );
      }
      await cfRequest(
        fetchImpl,
        token,
        `/zones/${zoneId}/workers/routes/${existing.id}`,
        {
          method: 'PUT',
          body: JSON.stringify({ pattern, script: targetScript }),
        },
      );
      log(`transferred ${pattern} (${existing.script} -> ${targetScript})`);
      transferred.push({ zoneName, pattern, id: existing.id, from: existing.script, to: targetScript });
    }
  }

  return { transferred, alreadyAssigned, missing };
}

if (process.argv[1] && basename(process.argv[1]) === 'transfer-routes.mjs') {
  const deployCfgPath = process.argv[2];
  if (!deployCfgPath) {
    console.error('usage: transfer-routes.mjs <path/to/deploy.json>');
    process.exit(2);
  }
  const deployCfg = JSON.parse(readFileSync(deployCfgPath, 'utf8'));
  const allowFrom = deployCfg.transferRoutesFrom ?? [];
  const configPath = deployCfg.config;
  const token = process.env.CLOUDFLARE_API_TOKEN ?? '';
  const summary = await transferRoutes({ configPath, allowFrom, token });
  console.log(
    `route-transfer: transferred=${summary.transferred.length} alreadyAssigned=${summary.alreadyAssigned.length} missing=${summary.missing.length}`,
  );
}
