// duganlabs F33 / T58: new-app scaffolds a GreenPut tenant site that builds, passes the tenant
// contract, the boundary check and the PM sync check, with no manual edits. The throwaway app
// lives in a temp repo (never under apps/ of this checkout) and is removed at the end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, readdirSync, symlinkSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateContent } from '../../greenput/src/content.js';
import { validateTenant } from '../../greenput/src/tenant.js';
import { TURNSTILE_WIDGETS } from '../../greenput/src/signup.js';

const repo = fileURLToPath(new URL('../../..', import.meta.url));
const newApp = join(repo, 'tools/scripts/new-app.mjs');
const sync = join(repo, 'tools/pm/sync.mjs');
const boundary = join(repo, 'libs/basenative/scripts/check-boundaries.mjs');
const wrangler = join(repo, 'node_modules/wrangler/bin/wrangler.js');
const DOMAIN = 'zz-throwaway.example'; // reserved TLD: no real domain data
const NAME = 'zz-throwaway';

const run = (args, cwd) => spawnSync(process.execPath, args, { cwd, encoding: 'utf8', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });

function files(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (f === 'node_modules') continue;
    if (statSync(p).isDirectory()) files(p, out); else out.push(p);
  }
  return out;
}

test('new-app scaffolds a GreenPut tenant that builds and passes the contract, boundary and PM sync checks', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'new-app-tenant-'));
  try {
    mkdirSync(join(cwd, 'pm'), { recursive: true });
    writeFileSync(join(cwd, 'pm/EPICS.md'), '# Epics\n\n## Epics\n\n- [accepted] E1 — Product board and feature briefs on every app\n  - apps: all\n');

    const r = run([newApp, DOMAIN], cwd);
    assert.equal(r.status, 0, r.stderr + r.stdout);
    const app = join(cwd, 'apps', NAME);
    for (const f of ['content.json', 'src/index.js', 'wrangler.toml', 'deploy.json', 'project.json', 'package.json', 'pm/product.md', 'pm/cards/T1.md', 'pm/cards/T2.md', 'pm/briefs/.gitkeep', 'pm/pm.generated.js']) {
      assert.ok(existsSync(join(app, f)), f + ' is scaffolded');
    }
    assert.ok(existsSync(join(cwd, 'BOARD.md')), 'new-app ran pm sync (root BOARD.md)');

    // Tenant contract and kit content contract.
    const content = JSON.parse(readFileSync(join(app, 'content.json'), 'utf8'));
    assert.deepEqual(validateContent(content), []);
    // Signup vertical on with a real widget's public sitekey; the widget must still list the domain (a live step).
    assert.equal(content.signup.enabled, true);
    assert.ok(content.signup.turnstileSitekey in TURNSTILE_WIDGETS);
    const widgets = { ...TURNSTILE_WIDGETS, [content.signup.turnstileSitekey]: [...TURNSTILE_WIDGETS[content.signup.turnstileSitekey], DOMAIN] };
    assert.deepEqual(validateTenant(content, { widgets }), []);
    assert.deepEqual(validateTenant(content).map((e) => e.split(':')[0]), ['signup.turnstileSitekey']);
    const wr = readFileSync(join(app, 'wrangler.toml'), 'utf8').split(/^\[env\./m)[0];
    assert.match(wr, new RegExp('^TURNSTILE_SITE_KEY = "' + content.signup.turnstileSitekey + '"', 'm'));
    assert.equal(content.billing, undefined); // GreenPut bills duganlabs by default

    // createTenant Worker with the owner PM board; no retired coming-soon kit anywhere.
    const index = readFileSync(join(app, 'src/index.js'), 'utf8');
    assert.match(index, /import \{ createTenant \} from '@duganlabs\/greenput';/);
    assert.match(index, /mountPmBoard\(\{ content, pm, createSite: createTenant \}\)/);
    assert.doesNotMatch(index, /leadForm|form#lead|\/api\/lead/);
    const pkg = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'));
    assert.deepEqual(Object.keys(pkg.dependencies).sort(), ['@duganlabs/greenput', '@duganlabs/pm']);
    assert.deepEqual(JSON.parse(readFileSync(join(app, 'project.json'), 'utf8')).implicitDependencies, ['greenput-kit', 'pm']);
    const all = files(app).map((f) => [f, readFileSync(f, 'utf8')]);
    for (const [f, s] of all) {
      assert.doesNotMatch(s, /@duganlabs\/coming-soon|libs\/coming-soon/, f + ' must not import the retired coming-soon kit');
      // No secrets: no emails, no Turnstile keys, no tokens or key material.
      assert.doesNotMatch(s, /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[a-z]{2,}/, f + ' has no email');
      assert.doesNotMatch(s, /sk_(live|test)_|-----BEGIN|analyticsToken/, f + ' has no keys or tokens');
      for (const k of s.match(/0x[0-9A-Za-z_-]{10,}/g) ?? []) assert.ok(k in TURNSTILE_WIDGETS || k === '0x4AAAAAAGUyuK_Dx6XpaYx2', f + ': only public Turnstile sitekeys, not ' + k);
      // No real domain data: every hostname is the throwaway one or the shared workers.dev staging host.
      for (const h of s.match(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|dev|app|co|us)\b/g) ?? []) {
        assert.match(h, /\.workers\.dev$/, f + ': unexpected hostname ' + h);
      }
    }
    // Imports reach GreenPut and the PM kit only through their packages (ADR 0008 boundary).
    const specs = [...index.matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    assert.deepEqual(specs, ['@duganlabs/greenput', '@duganlabs/pm', '../content.json', '../pm/pm.generated.js']);
    const b = run([boundary], repo);
    assert.equal(b.status, 0, b.stderr);
    assert.match(b.stdout, /basenative boundary: ok/);

    // Production stays blocked until the live steps are done; staging is ready.
    const deploy = JSON.parse(readFileSync(join(app, 'deploy.json'), 'utf8'));
    assert.match(deploy.stages.production.blocked, /--checklist/);
    assert.equal(deploy.stages.staging.env, 'staging');

    // PM sync check passes with no manual edits.
    const s = run([sync, '--check'], cwd);
    assert.equal(s.status, 0, s.stderr + s.stdout);
    assert.match(readFileSync(join(cwd, 'BOARD.md'), 'utf8'), new RegExp('\\| ' + NAME + ' \\|'));

    // The checklist names every live step and who does it.
    for (const step of ['Cloudflare zone', 'DNS:', 'Worker route:', 'D1 tenant row:', 'Doppler config:', 'Turnstile:', 'Signup:']) {
      const line = r.stdout.split('\n').find((l) => l.includes(step));
      assert.ok(line, 'checklist names ' + step);
      assert.match(line, /\[owner: [^\]]+\]/, step + ' names its owner');
    }
    const c = run([newApp, DOMAIN, '--checklist'], cwd);
    assert.equal(c.status, 0);
    assert.match(c.stdout, /Live steps for zz-throwaway\.example/);

    // Builds: link the workspace packages as pnpm install would, then bundle like build-worker.mjs.
    mkdirSync(join(app, 'node_modules/@duganlabs'), { recursive: true });
    symlinkSync(join(repo, 'libs/greenput'), join(app, 'node_modules/@duganlabs/greenput'), 'junction');
    symlinkSync(join(repo, 'libs/pm'), join(app, 'node_modules/@duganlabs/pm'), 'junction');
    const out = join(cwd, 'dist/apps', NAME);
    const w = run([wrangler, 'deploy', '--dry-run', '--outdir', out, '--minify', '-c', join(app, 'wrangler.toml'), '--env='], cwd);
    assert.equal(w.status, 0, w.stderr + w.stdout);
    assert.ok(existsSync(join(out, 'index.js')), 'bundle written');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
  assert.equal(existsSync(cwd), false, 'the throwaway site is removed');
});
