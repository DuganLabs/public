#!/usr/bin/env node
// Idempotent Cloudflare zone TLS hardening after a production `wrangler deploy`.
// Verifies and sets always_use_https=on, ssl=strict, and min_tls_version=1.2.
// If the deploy token lacks Zone Settings:Edit on PATCH (HTTP 403 or codes
// 10000/9109), logs a ::warning:: annotation instead of failing the deploy.
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

export const DESIRED_ZONE_TLS_SETTINGS = Object.freeze({
  always_use_https: 'on',
  ssl: 'strict',
  min_tls_version: '1.2',
});

const AUTH_SCOPE_ERROR_CODES = new Set([10000, 9109]);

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
    const errors = Array.isArray(body?.errors) ? body.errors : [];
    const codes = errors.map((e) => Number(e.code)).filter((n) => Number.isFinite(n));
    const detail = errors.length > 0
      ? errors.map((e) => `${e.code ?? ''}:${e.message ?? ''}`).join(', ')
      : `HTTP ${res.status}`;
    const err = new Error(`Cloudflare API ${init.method ?? 'GET'} ${path} failed: ${detail}`);
    err.status = res.status;
    err.codes = codes;
    throw err;
  }
  return body.result;
}

function isPermissionError(err) {
  return err?.status === 403 || (Array.isArray(err?.codes) && err.codes.some((c) => AUTH_SCOPE_ERROR_CODES.has(c)));
}

/**
 * Ensure each zone in `zones` enforces always_use_https=on, ssl=strict, and
 * min_tls_version=1.2.
 */
export async function ensureZoneTls({
  zones,
  token,
  fetchImpl = fetch,
  log = console.log,
}) {
  const zoneList = [];
  const seen = new Set();
  for (const raw of zones ?? []) {
    const name = String(raw ?? '').trim().toLowerCase();
    if (name && !seen.has(name)) {
      seen.add(name);
      zoneList.push(name);
    }
  }
  if (zoneList.length === 0) {
    throw new Error('ensureZoneTls must be a non-empty list of Cloudflare zone names');
  }
  if (!token || !String(token).trim()) {
    throw new Error('CLOUDFLARE_API_TOKEN is required for ensureZoneTls');
  }

  const updated = [];
  const alreadyCompliant = [];
  const skippedPermission = [];

  for (const zone of zoneList) {
    const matched = await cfRequest(
      fetchImpl,
      token,
      `/zones?name=${encodeURIComponent(zone)}`,
    );
    const zoneId = matched?.[0]?.id;
    if (!zoneId) {
      throw new Error(`Cloudflare zone not found: ${zone}`);
    }

    for (const [setting, desired] of Object.entries(DESIRED_ZONE_TLS_SETTINGS)) {
      const currentResp = await cfRequest(
        fetchImpl,
        token,
        `/zones/${encodeURIComponent(zoneId)}/settings/${encodeURIComponent(setting)}`,
      );
      const current = currentResp?.value;
      if (current === desired) {
        alreadyCompliant.push({ zone, setting, value: current });
        continue;
      }
      try {
        await cfRequest(
          fetchImpl,
          token,
          `/zones/${encodeURIComponent(zoneId)}/settings/${encodeURIComponent(setting)}`,
          {
            method: 'PATCH',
            body: JSON.stringify({ value: desired }),
          },
        );
        log(`updated ${zone} ${setting}: ${String(current)} -> ${desired}`);
        updated.push({ zone, setting, from: current, to: desired });
      } catch (err) {
        if (isPermissionError(err)) {
          log(`::warning::ensure-zone-tls: lacking Zone Settings:Edit permission for ${zone}/${setting} (${err.message})`);
          skippedPermission.push({ zone, setting, current, desired, error: err.message });
          continue;
        }
        throw err;
      }
    }
  }

  return { updated, alreadyCompliant, skippedPermission };
}

if (process.argv[1] && basename(process.argv[1]) === 'ensure-zone-tls.mjs') {
  const deployCfgPath = process.argv[2];
  if (!deployCfgPath) {
    console.error('usage: ensure-zone-tls.mjs <path/to/deploy.json>');
    process.exit(2);
  }
  const deployCfg = JSON.parse(readFileSync(deployCfgPath, 'utf8'));
  const zones = deployCfg.ensureZoneTls ?? [];
  const token = process.env.CLOUDFLARE_API_TOKEN ?? '';
  const summary = await ensureZoneTls({ zones, token });
  console.log(
    `ensure-zone-tls: updated=${summary.updated.length} alreadyCompliant=${summary.alreadyCompliant.length} skippedPermission=${summary.skippedPermission.length}`,
  );
}
