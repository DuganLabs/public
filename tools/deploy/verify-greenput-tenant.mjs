import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const demo = 'https://demo.greenput.com';
const app = 'https://app.greenput.com';
const assets = new URL('../../apps/greenput-platform/workspace/apps/platform/public/', import.meta.url);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
// The former demo Worker served its inline leaf at /favicon.svg.
const leaf = '8b9b78f26196568474643613d138343d72e15d9d31f24094043912698d4a3fdc';
const svg = /^image\/svg\+xml(?:;|$)/i;
const ico = /^image\/(?:x-icon|vnd\.microsoft\.icon)(?:;|$)/i;

// A release tooling PR does not rebuild the product. Accept its retained main
// build only across control changes, never across a changed product or builder.
export function assertTenantSource(source, control, git = args => execFileSync('git', args, { encoding: 'utf8' })) {
  if (![source, control].every(s => /^[a-f0-9]{40}$/.test(s)) || git(['rev-parse', 'HEAD']).trim() !== control)
    throw new Error('Unexpected tenant release checkout');
  git(['merge-base', '--is-ancestor', source, control]);
  const files = git(['diff', '--name-only', '--no-renames', '-z', source, control]).split('\0').filter(Boolean);
  if (!files.every(path => path.startsWith('tools/deploy/') || /^\.github\/workflows\/(promote|production-schema)\.yml$/.test(path)))
    throw new Error('Tenant build is no longer current');
}

// Probe only fixed first-party URLs. Never follow an href from returned HTML.
export function tenantIconChecks({ fetcher = fetch } = {}) {
  const icons = [['ico', ico], ['svg', svg]].map(([ext, type]) => {
    const name = 'favicon-gp-v1.' + ext;
    return { path: '/' + name, legacy: '/favicon.' + ext, type, digest: hash(readFileSync(new URL(name, assets))) };
  });

  async function get(url, type) {
    try {
      const r = await fetcher(url, {
        method: 'GET', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (r.status === 200 && type.test(r.headers.get('content-type') ?? '')) return Buffer.from(await r.arrayBuffer());
      await r.body?.cancel();
    } catch {
      // Keep provider and transport details out of the release log.
    }
    throw new Error('GreenPut public response mismatch at ' + url);
  }

  async function page(origin, path) {
    const html = (await get(origin + path, /^text\/html(?:;|$)/i)).toString()
      .replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
    const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? '';
    const identity = origin === demo ? html.includes('Rivertown Electric')
      : /<title>GreenPut<\/title>/i.test(head) && /<div data-bn-app(?:="")?>/.test(html);
    const links = (head.match(/<link\b[^>]*>/gi) ?? []).filter(tag => /\srel="(?:alternate |shortcut )?icon"/i.test(tag));
    const paths = links.map(tag => !/\smedia=/i.test(tag) && tag.match(/\shref="([^"]+)"/i)?.[1]);
    if (identity && paths.length === 2 && icons.every(({ path }, i) => paths[i] === path)) return 'current';
    if (identity && origin === demo && paths.length === 1 && paths[0] === '/favicon.svg') return 'legacy';
    throw new Error('GreenPut page or icon links mismatch at ' + origin + path);
  }

  async function check(url, type, digest) {
    if (hash(await get(url, type)) !== digest) throw new Error('GreenPut icon mismatch at ' + url);
  }

  return async function verify(phase) {
    if (!['pre', 'post', 'rollback'].includes(phase)) throw new Error('Invalid GreenPut tenant check phase');
    const [home, quote] = await Promise.all([page(demo, '/'), page(demo, '/quote'), page(app, '/login')]);
    if (home !== quote || (phase === 'post' && home !== 'current')) throw new Error('Stale GreenPut demo links');
    const checks = [];
    if (home === 'legacy') checks.push(check(demo + '/favicon.svg', svg, leaf));
    for (const origin of home === 'legacy' ? [app] : [app, demo]) {
      for (const { path, legacy, type, digest } of icons) {
        checks.push(check(origin + path, type, digest));
        if (phase === 'post') checks.push(check(origin + legacy, type, digest));
      }
    }
    await Promise.all(checks);
    return true;
  };
}
