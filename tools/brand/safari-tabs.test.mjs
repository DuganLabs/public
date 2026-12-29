import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { inflateSync } from 'node:zlib';
import { faviconSvg } from '../../libs/basenative/src/logo.js';
import { startFixture, withAppearance } from './safari-tabs.mjs';

test('the strip fixture serves the exact public BaseNative icon bytes in the site link order', async t => {
  const folder = 'services/tenant-site/tenants/basenative/';
  const tenant = JSON.parse(readFileSync(folder + 'content.json', 'utf8'));
  const generated = readFileSync(folder + 'brand/assets.generated.js', 'utf8');
  const assets = JSON.parse(generated.split('export default ')[1].trim().replace(/;$/, ''));
  const expected = {
    '/favicon.svg': Buffer.from(faviconSvg(tenant)),
    '/favicon-light.png': Buffer.from(assets.faviconLight, 'base64'),
    '/favicon-dark.png': Buffer.from(assets.faviconDark, 'base64'),
    '/favicon.ico': Buffer.from(assets.faviconIco, 'base64'),
    '/apple-touch-icon.png': Buffer.from(assets.appleTouchIcon, 'base64'),
  };
  const fixture = await startFixture();
  t.after(fixture.close);
  for (const name of ['one', 'two']) {
    const response = await fetch(fixture.origin + '/' + name);
    assert.equal(response.status, 200);
    const page = await response.text();
    assert.ok(page.includes(fixture.tag + ' ' + name));
    assert.deepEqual([...page.matchAll(/href="([^"]+)"/g)].map(m => m[1]), Object.keys(expected));
    assert.doesNotMatch(page, /https?:|src=|fetch\(|window\.open/);
    const code = page.match(/<script>([^<]+)<\/script>/)[1];
    const sha = createHash('sha256').update(code).digest('base64');
    assert.ok(response.headers.get('content-security-policy').includes("script-src 'sha256-" + sha + "'"));
  }
  for (const [name, bytes] of Object.entries(expected)) {
    const res = await fetch(fixture.origin + name);
    assert.equal(res.status, 200);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes);
    assert.equal(fixture.icons[name], createHash('sha256').update(bytes).digest('hex'));
  }
  assert.equal(fixture.requested.size, 5);
});

test('the separate probe has a distinct color for each resource and SVG scheme', async t => {
  const f = await startFixture('probe');
  t.after(f.close);
  const svg = await (await fetch(f.origin + '/favicon.svg')).text();
  assert.match(svg, /#0000ff.*dark.*#00ffff/);
  for (const [name, rgb] of Object.entries({
    'favicon-light.png': [0, 255, 0], 'favicon-dark.png': [255, 0, 255],
    'favicon.ico': [255, 0, 0], 'apple-touch-icon.png': [255, 128, 0],
  })) {
    const bytes = Buffer.from(await (await fetch(f.origin + '/' + name)).arrayBuffer());
    const png = name.endsWith('.ico') ? bytes.subarray(bytes.readUInt32LE(18)) : bytes;
    assert.equal(png.subarray(1, 4).toString(), 'PNG');
    const pos = png.indexOf('IDAT');
    const row = inflateSync(png.subarray(pos + 4, pos + 4 + png.readUInt32BE(pos - 4)));
    assert.deepEqual([...row.subarray(0, 5)], [0, ...rgb, 255]);
  }
});

test('the loopback server denies other origins, writes and paths', async t => {
  const f = await startFixture();
  t.after(f.close);
  assert.equal((await fetch(f.origin + '/one', { method: 'POST' })).status, 403);
  assert.equal((await fetch(f.origin + '/favicon.svg?other')).status, 404);
  assert.equal((await fetch(f.origin + '/content.json')).status, 404);
  const status = await new Promise((ok, fail) => {
    request(f.origin + '/one', { headers: { Host: 'example.invalid' } }, res => {
      res.resume();
      ok(res.statusCode);
    }).on('error', fail).end();
  });
  assert.equal(status, 403);
  assert.equal(f.pages.size + f.requested.size, 0);
});

test('manual hosted capture has no permission requests or desktop fallback', () => {
  const workflow = readFileSync('.github/workflows/safari-tab-strip.yml', 'utf8');
  const helper = readFileSync('tools/brand/safari-strip.swift', 'utf8');
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /runs-on: macos-15/);
  assert.match(workflow, /inputs.source == github.sha/);
  assert.match(helper, /CGPreflightScreenCaptureAccess\(\)/);
  assert.match(helper, /including: \[window\]/);
  assert.match(helper, /config.sourceRect = strip/);
  assert.match(helper, /AEDeterminePermissionToAutomateTarget\(target.aeDesc, typeWildCard, typeWildCard, false\)/);
  assert.doesNotMatch(workflow + helper, /self-hosted|sudo |osascript|tccutil|CGRequestScreenCaptureAccess/);
});

test('native appearance changes follow preflight and restore the exact prior setting after capture failure', async () => {
  for (const original of ['absent', 'Light', 'Dark']) {
    const calls = [];
    const previous = original === 'absent' ? 'Light' : original;
    let style = previous;
    const execute = async (file, args) => {
      calls.push([file, ...args]);
      if (args[0] === 'set-style') return { stdout: 'unavailable' };
      if (args[0] === 'effective') return { stdout: style };
      if (args[0] === 'write') style = args.at(-1);
      if (args[0] === 'delete') style = 'Light';
      return { stdout: original + '\n' };
    };
    const desired = original === 'Dark' ? 'Light' : 'Dark';
    const report = { requestedAppearance: desired };
    await assert.rejects(withAppearance(execute, 'helper', report, async () => {
      calls.push(['launch']);
      throw new Error('fixture unavailable');
    }), /fixture unavailable/);
    const key = ['NSGlobalDomain', 'AppleInterfaceStyle'];
    const write = value => ['/usr/bin/defaults', 'write', ...key, '-string', value];
    const notify = ['helper', 'appearance-changed'];
    assert.deepEqual(calls, [
      ['helper', 'preflight'], ['helper', 'effective'], ['helper', 'set-style', desired],
      write(desired), notify, ['helper', 'effective'], ['launch'],
      original === 'absent' ? ['/usr/bin/defaults', 'delete', ...key] : write(original), notify,
      ['helper', 'effective'],
    ]);
    assert.equal(report.restored, true);
  }
});

test('a permitted system switch is reversed before restoring an absent preference', async () => {
  const applied = [];
  let style = 'Light';
  const run = async (file, args) => {
    if (args[0] === 'preflight') return { stdout: 'absent' };
    if (args[0] === 'effective') return { stdout: style };
    if (args[0] === 'set-style') {
      style = args[1];
      applied.push(style);
      return { stdout: 'applied' };
    }
    return { stdout: '' };
  };
  const report = { requestedAppearance: 'Dark' };
  await withAppearance(run, 'helper', report, () => assert.equal(style, 'Dark'));
  assert.deepEqual(applied, ['Dark', 'Light']);
  assert.equal(report.effectiveAppearance, 'Dark');
  assert.equal(report.restored, true);
});

test('default light is untouched and failed preflight prevents launch or preference writes', async () => {
  for (const allowed of [true, false]) {
    const calls = [];
    const attempt = withAppearance(async (file, args) => {
      calls.push([file, ...args]);
      if (!allowed) throw new Error('permission unavailable');
      return { stdout: args[0] === 'effective' ? 'Light' : 'absent' };
    }, 'helper', { requestedAppearance: 'Light' }, () => 'observed');
    if (allowed) assert.equal(await attempt, 'observed');
    else await assert.rejects(attempt, /permission unavailable/);
    assert.deepEqual(calls, allowed ? [['helper', 'preflight'], ['helper', 'effective']] : [['helper', 'preflight']]);
  }
});
