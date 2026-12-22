import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { DESIRED_ZONE_TLS_SETTINGS, ensureZoneTls } from '../ensure-zone-tls.mjs';

function makeMockFetch({ zonesByName = {}, settingsByZone = {}, patchHandler = null } = {}) {
  const patches = [];
  const fetchImpl = async (urlStr, init = {}) => {
    const url = new URL(urlStr);
    const method = (init.method ?? 'GET').toUpperCase();
    const ok = (result) =>
      new Response(JSON.stringify({ success: true, result }), { status: 200 });

    if (method === 'GET' && url.pathname === '/client/v4/zones') {
      const name = url.searchParams.get('name');
      const id = zonesByName[name];
      return ok(id ? [{ id, name }] : []);
    }

    const settingMatch = /^\/client\/v4\/zones\/([^/]+)\/settings\/([^/]+)$/.exec(url.pathname);
    if (settingMatch) {
      const zoneId = decodeURIComponent(settingMatch[1]);
      const setting = decodeURIComponent(settingMatch[2]);
      if (method === 'GET') {
        const value = settingsByZone[zoneId]?.[setting];
        return ok({ id: setting, value });
      }
      if (method === 'PATCH') {
        const body = JSON.parse(init.body ?? '{}');
        patches.push({ zoneId, setting, value: body.value });
        if (patchHandler) {
          const custom = patchHandler({ zoneId, setting, value: body.value });
          if (custom) return custom;
        }
        return ok({ id: setting, value: body.value });
      }
    }

    return new Response(
      JSON.stringify({ success: false, errors: [{ code: 404, message: `unexpected ${method} ${url.pathname}` }] }),
      { status: 404 },
    );
  };
  return { fetchImpl, patches };
}

describe('tools/deploy/ensure-zone-tls.mjs', () => {
  it('makes zero PATCH calls when zones are already compliant', async () => {
    const { fetchImpl, patches } = makeMockFetch({
      zonesByName: { 'greenput.com': 'z-gp' },
      settingsByZone: {
        'z-gp': { ...DESIRED_ZONE_TLS_SETTINGS },
      },
    });
    const res = await ensureZoneTls({
      zones: ['greenput.com', 'GREENPUT.COM'],
      token: 'tok-test',
      fetchImpl,
      log: () => {},
    });
    assert.equal(patches.length, 0);
    assert.equal(res.updated.length, 0);
    assert.equal(res.alreadyCompliant.length, 3);
    assert.equal(res.skippedPermission.length, 0);
  });

  it('patches only drifted settings on non-compliant zones', async () => {
    const logs = [];
    const { fetchImpl, patches } = makeMockFetch({
      zonesByName: { 'boxsized.com': 'z-box' },
      settingsByZone: {
        'z-box': {
          always_use_https: 'off',
          ssl: 'full',
          min_tls_version: '1.2',
        },
      },
    });
    const res = await ensureZoneTls({
      zones: ['boxsized.com'],
      token: 'tok-test',
      fetchImpl,
      log: (m) => logs.push(m),
    });
    assert.deepEqual(patches, [
      { zoneId: 'z-box', setting: 'always_use_https', value: 'on' },
      { zoneId: 'z-box', setting: 'ssl', value: 'strict' },
    ]);
    assert.equal(res.updated.length, 2);
    assert.equal(res.alreadyCompliant.length, 1);
    assert.equal(res.skippedPermission.length, 0);
    assert.deepEqual(logs, [
      'updated boxsized.com always_use_https: off -> on',
      'updated boxsized.com ssl: full -> strict',
    ]);
  });

  it('logs warning and records skippedPermission on HTTP 403 or scope error codes', async () => {
    const logs = [];
    const { fetchImpl } = makeMockFetch({
      zonesByName: { 'hipowerinc.com': 'z-hp' },
      settingsByZone: {
        'z-hp': {
          always_use_https: 'off',
          ssl: 'full',
          min_tls_version: '1.0',
        },
      },
      patchHandler: ({ setting }) => {
        if (setting === 'always_use_https') {
          return new Response(
            JSON.stringify({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }),
            { status: 403 },
          );
        }
        return new Response(
          JSON.stringify({ success: false, errors: [{ code: 9109, message: 'Unauthorized to access requested resource' }] }),
          { status: 400 },
        );
      },
    });
    const res = await ensureZoneTls({
      zones: ['hipowerinc.com'],
      token: 'tok-test',
      fetchImpl,
      log: (m) => logs.push(m),
    });
    assert.equal(res.updated.length, 0);
    assert.equal(res.skippedPermission.length, 3);
    assert.ok(logs.every((l) => l.startsWith('::warning::ensure-zone-tls: lacking Zone Settings:Edit permission')));
  });

  it('fails closed on missing token, empty zones, unknown zone, and non-auth API errors', async () => {
    await assert.rejects(() => ensureZoneTls({ zones: [], token: 'tok' }), /non-empty list/);
    await assert.rejects(() => ensureZoneTls({ zones: ['a.com'], token: '' }), /CLOUDFLARE_API_TOKEN/);

    const missing = makeMockFetch({ zonesByName: {} });
    await assert.rejects(
      () => ensureZoneTls({ zones: ['missing.com'], token: 'tok', fetchImpl: missing.fetchImpl }),
      /Cloudflare zone not found: missing\.com/,
    );

    const boom = makeMockFetch({
      zonesByName: { 'warrenmd.com': 'z-wmd' },
      settingsByZone: {
        'z-wmd': { always_use_https: 'off', ssl: 'strict', min_tls_version: '1.2' },
      },
      patchHandler: () => new Response(
        JSON.stringify({ success: false, errors: [{ code: 500, message: 'internal failure' }] }),
        { status: 500 },
      ),
    });
    await assert.rejects(
      () => ensureZoneTls({ zones: ['warrenmd.com'], token: 'tok', fetchImpl: boom.fetchImpl }),
      /500:internal failure/,
    );
  });
});
