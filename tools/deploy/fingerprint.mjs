// Deploy fingerprint: one sha256 per app that changes whenever anything deploy.sh would
// upload or apply changes. CI compares it with the fingerprint recorded after the last
// successful deploy of the same stage and skips the deploy when they match
// (tools/deploy/plan.mjs, .github/workflows/ci.yml, standards/ci.md).
//
// Inputs hashed (paths from the app's deploy.json, found by tools/deploy/app-dir.mjs):
//   artifact          the prebuilt file (worker) or directory (pages) that gets uploaded
//   assets            any [assets] directory configured in wrangler.toml (static files)
//   config            the wrangler.toml (bindings, vars, routes, D1 ids)
//   deploy.json       stages, secrets list, D1 settings
//   migrations + seed D1 migrations dir and seed file, applied after every deploy
//   deploy.sh         the deploy logic itself
// NOT hashed: secret values (Doppler -> GitHub sync). A rotated secret reaches a Worker
// only on a deploy, so rotate with the force_deploy override (standards/ci.md).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { appDir } from './app-dir.mjs';

// Bump to invalidate every recorded fingerprint (forces one full redeploy).
export const FP_VERSION = 'v1';

const sha = (buf) => createHash('sha256').update(buf).digest('hex');

// Pages Functions compile to _worker.js with per-build random names: the id in
// init_functionsRoutes_<n>_<random>, and the temp path in comments and module keys
// (.wrangler/tmp/pages-<random>/functionsRoutes-<n>.<random>.mjs). Strip them so
// identical sources hash identically. Everything else stays byte-exact.
export function normalizeJs(buf) {
  return Buffer.from(
    buf.toString('utf8')
      .replace(/(init_functionsRoutes_\d+)_\d+/g, '$1_N')
      .replace(/(\.wrangler\/tmp\/pages-)[A-Za-z0-9]+(\/functionsRoutes-\d+\.)\d+(\.mjs)/g, '$1X$2N$3'),
    'utf8',
  );
}

function fileHash(path) {
  const buf = readFileSync(path);
  return sha(/\.(?:m?js|cjs)$/.test(path) ? normalizeJs(buf) : buf);
}

function* walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    if (name === 'node_modules' || name === '.git') continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) yield* walk(p);
    else if (st.isFile()) yield p;
  }
}

function listFiles(path) {
  if (!existsSync(path)) return [];
  return statSync(path).isDirectory() ? [...walk(path)] : [path];
}

function assetDirs(root, cfg) {
  const configPath = resolve(root, cfg.config);
  const dirs = new Set();
  if (existsSync(configPath)) {
    const toml = readFileSync(configPath, 'utf8');
    for (const block of toml.matchAll(/^\s*\[assets\]\s*$([\s\S]*?)(?=^\s*\[|(?![\s\S]))/gm)) {
      const m = block[1].match(/^\s*directory\s*=\s*["']([^"']+)["']/m);
      if (m) dirs.add(m[1]);
    }
  }
  return [...dirs].map((d) => resolve(dirname(configPath), d));
}

function migrationDirs(root, cfg) {
  const configPath = resolve(root, cfg.config);
  const dirs = new Set();
  if (existsSync(configPath)) {
    const toml = readFileSync(configPath, 'utf8');
    for (const m of toml.matchAll(/^\s*migrations_dir\s*=\s*["']([^"']+)["']/gm)) dirs.add(m[1]);
    if (dirs.size === 0 && /d1_databases/.test(toml)) dirs.add('migrations');
  }
  return [...dirs].map((d) => resolve(dirname(configPath), d));
}

function seedFiles(root, cfg) {
  const names = new Set();
  if (cfg.d1?.seed) names.add(cfg.d1.seed);
  for (const s of Object.values(cfg.stages ?? {})) if (s?.d1?.seed) names.add(s.d1.seed);
  return [...names].map((n) => resolve(dirname(resolve(root, cfg.config)), n));
}

// Returns a 64-char hex fingerprint, or null when it cannot be computed (missing
// artifact or unreadable config). null means "uncertain", and callers must deploy.
export function fingerprint(app, root = process.cwd()) {
  try {
    const deployJson = resolve(root, appDir(app, root), 'deploy.json'); // apps/<app>, apps/<stem>/www or apps/<stem>/private after the F27 moves
    const cfg = JSON.parse(readFileSync(deployJson, 'utf8'));
    const artifact = resolve(root, cfg.artifact);
    const artifactFiles = listFiles(artifact);
    if (artifactFiles.length === 0) return null;
    const lines = [`fp ${FP_VERSION}`, `kind ${cfg.kind}`];
    const add = (label, base, files) => {
      for (const f of files) lines.push(`${label} ${relative(base, f).split('\\').join('/') || '.'} ${fileHash(f)}`);
    };
    add('artifact', artifact, artifactFiles);
    for (const [label, p] of [
      ['config', resolve(root, cfg.config)],
      ['deploy.json', deployJson],
      ['deploy.sh', resolve(root, 'tools/deploy/deploy.sh')],
    ]) {
      if (!existsSync(p)) return null;
      add(label, dirname(p), [p]);
    }
    if (app === 'tenant-site-worker') {
      const guard = resolve(root, 'tools/deploy/stage-public-preview.mjs');
      if (!existsSync(guard)) return null;
      add('public-stage', dirname(guard), [guard]);
    }
    for (const d of assetDirs(root, cfg)) add('asset', d, listFiles(d));
    for (const d of migrationDirs(root, cfg)) add('migration', d, listFiles(d));
    for (const s of seedFiles(root, cfg)) add('seed', dirname(s), listFiles(s));
    return sha(lines.join('\n'));
  } catch {
    return null;
  }
}
