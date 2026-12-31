// T729415. The server exposes two blank documents and five reviewed public
// assets on an ephemeral loopback port. No arbitrary paths, cookies or logs.
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { crc32, deflateSync } from 'node:zlib';

const run = promisify(execFile);
const hash = (bytes, format = 'hex') => createHash('sha256').update(bytes).digest(format);
const types = {
  '/favicon.svg': 'image/svg+xml; charset=utf-8',
  '/favicon-light.png': 'image/png',
  '/favicon-dark.png': 'image/png',
  '/favicon.ico': 'image/x-icon',
  '/apple-touch-icon.png': 'image/png',
};

// Separate disposable jobs distinguish the selected resource from prefetches.
// No rasterizer, system font or package installation in the macOS job.
function solid(size, rgb) {
  function uint(n) { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; }
  function chunk(tag, data) {
    const payload = Buffer.concat([Buffer.from(tag), data]);
    return Buffer.concat([uint(data.length), payload, uint(crc32(payload))]);
  }
  const row = Buffer.concat([Buffer.of(0), Buffer.alloc(size * 4, Buffer.from([...rgb, 255]))]);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([uint(size), uint(size), Buffer.of(8, 6, 0, 0, 0)])),
    chunk('IDAT', deflateSync(Buffer.concat(Array(size).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}

function colorProbe(files) {
  files.set('/favicon.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
    '<style>rect{fill:#0000ff}@media(prefers-color-scheme:dark){rect{fill:#00ffff}}</style>' +
    '<rect width="32" height="32"/></svg>'));
  files.set('/favicon-light.png', solid(32, [0, 255, 0]));
  files.set('/favicon-dark.png', solid(32, [255, 0, 255]));
  files.set('/apple-touch-icon.png', solid(180, [255, 128, 0]));
  const icon = solid(32, [255, 0, 0]);
  const header = Buffer.from('00000100010020200000010020000000000016000000', 'hex');
  header.writeUInt32LE(icon.length, 14);
  files.set('/favicon.ico', Buffer.concat([header, icon]));
}

export async function startFixture(mode = 'original') {
  assert.ok(['original', 'probe'].includes(mode));
  const render = readFileSync('libs/basenative/src/render.js', 'utf8');
  const links = render.match(/export const siteIconLinks = html`([^`]+)`;/)?.[1];
  assert.ok(links && links.split(/\r?\n/).every(line => /^<link [^<>]+>$/.test(line)));
  assert.deepEqual([...links.matchAll(/href="([^"]+)"/g)].map(m => m[1]), Object.keys(types));
  const files = new Map(Object.keys(types).map(path =>
    [path, readFileSync('services/tenant-site/tenants/basenative/brand' + path)]));
  if (mode === 'probe') colorProbe(files);
  const tag = 'BN-' + randomBytes(5).toString('hex');
  const pages = new Set(), requested = new Set();
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.headers.host !== '127.0.0.1:' + server.address().port || req.method !== 'GET') {
      res.writeHead(403).end();
      return;
    }
    const path = req.url;
    if (path === '/one' || path === '/two') {
      pages.add(path);
      // Native tab title is also the allowlist for the window capture.
      const script = `const scheme=matchMedia("(prefers-color-scheme: dark)");const sync=()=>document.title="${tag} ${path.slice(1)} "+(scheme.matches?"Dark":"Light");scheme.addEventListener("change",sync);sync()`;
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': `default-src 'none'; img-src 'self'; script-src 'sha256-${hash(script,'base64')}'; base-uri 'none'; frame-ancestors 'none'`,
      });
      res.end(`<!doctype html><html lang="en"><head><title>Local fixture</title>${links}<script>${script}</script></head><body></body></html>`);
    } else if (files.has(path)) {
      requested.add(path);
      res.writeHead(200, {
        'Content-Type': types[path],
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
      });
      res.end(files.get(path));
    } else res.writeHead(404).end();
  });
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  return {
    origin: 'http://127.0.0.1:' + server.address().port, tag, pages, requested,
    icons: Object.fromEntries([...files].map(([path, bytes]) => [path, hash(bytes)])),
    close: () => server.close(),
  };
}

// Only collect() supplies a real command runner, after the hosted macOS gate.
export async function withAppearance(runCommand, capture, report, observe) {
  const execute = (file, args) => runCommand(file, args, { timeout: 10000 });
  const original = (await execute(capture, ['preflight'])).stdout.trim();
  assert.ok(['absent', 'Light', 'Dark'].includes(original));
  const desired = report.requestedAppearance;
  assert.ok(['Light', 'Dark'].includes(desired));
  const effective = async () => (await execute(capture, ['effective'])).stdout.trim();
  const previous = await effective();
  assert.ok(['Light', 'Dark'].includes(previous));
  report.initialAppearance = previous;
  if (previous === desired) return observe();

  async function apply(style) {
    const key = ['NSGlobalDomain', 'AppleInterfaceStyle'];
    const args = style === 'absent' ? ['delete', ...key] : ['write', ...key, '-string', style];
    await execute('/usr/bin/defaults', args);
    await execute(capture, ['appearance-changed']);
  }
  report.stage = 'runner appearance';
  report.restored = false;
  try {
    report.nativeSetting = (await execute(capture, ['set-style', desired])).stdout.trim();
    await apply(desired);
    for (let n = 0; n < 5; n++) {
      report.effectiveAppearance = await effective();
      if (report.effectiveAppearance === desired) break;
      await delay(600);
    }
    return await observe();
  } finally {
    if (report.nativeSetting === 'applied') {
      assert.equal((await execute(capture, ['set-style', previous])).stdout.trim(), 'applied');
    }
    // The system switch may have already removed the key for Light.
    if (original === 'absent' && report.nativeSetting === 'applied') {
      await execute('/usr/bin/defaults', ['write', 'NSGlobalDomain', 'AppleInterfaceStyle', '-string', 'Light']);
    }
    await apply(original);
    assert.equal(await effective(), previous);
    report.restored = true;
  }
}

async function collect() {
  const { SAFARI_RUNNER, GITHUB_ACTIONS, GITHUB_SHA, APPEARANCE, RUNNER_TEMP } = process.env;
  assert.ok(process.platform === 'darwin' && SAFARI_RUNNER === 'github-hosted'
    && GITHUB_ACTIONS === 'true' && ['Light', 'Dark'].includes(APPEARANCE));
  const capture = RUNNER_TEMP + '/safari-strip';
  const folder = RUNNER_TEMP + '/safari-result';
  mkdirSync(folder);
  const mode = process.env.ICON_MODE || 'original';
  const fixture = await startFixture(mode);
  const report = {
    commit: GITHUB_SHA, requestedAppearance: APPEARANCE, mode,
    assets: fixture.icons, status: 'inconclusive', stage: 'native preflight',
  };
  async function observe() {
    await delay(1000);
    report.stage = 'Safari launch';
    await run('/usr/bin/open', ['-n', '-a', 'Safari', fixture.origin + '/one',
      fixture.origin + '/two'], { timeout: 10000 });
    report.stage = 'local documents';
    for (let i = 0; i < 40 && fixture.pages.size < 2; i++) await delay(500);
    if (fixture.pages.size !== 2) return;
    await delay(4000);
    report.stage = 'identified Safari strip';
    const { stdout } = await run(capture, [fixture.tag, folder + '/strip.png'], { timeout: 15000 });
    const observed = JSON.parse(stdout);
    assert.ok(['Dark', 'Light'].includes(observed.pageScheme));
    report.pageScheme = observed.pageScheme;
    report.safariVersion = observed.safariVersion;
    report.stripSha256 = hash(readFileSync(folder + '/strip.png'));
    report.stage = 'visual review';
    report.status = observed.pageScheme === APPEARANCE ? 'inspect native tabs' : 'appearance mismatch';
  }
  try {
    await withAppearance(run, capture, report, observe);
  } catch {
    if (report.restored === false) {
      report.status = 'runner appearance restoration failed';
      process.exitCode = 1;
    }
    // No OS prompts, broad screenshots, alternate automation or unredacted output.
    console.warn('Native observation unavailable at ' + report.stage);
  } finally {
    fixture.close();
    report.documentCount = fixture.pages.size;
    report.requestedIcons = [...fixture.requested].sort();
    writeFileSync(folder + '/receipt.json', JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await collect();
