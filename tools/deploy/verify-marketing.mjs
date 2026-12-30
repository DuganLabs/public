import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const workspace = 'apps/greenput-platform/workspace';
const marketing = workspace + '/apps/marketing';
const assetRoot = marketing + '/assets/';
const origin = 'https://greenput-marketing.greenput.workers.dev';
const commit = /^[a-f0-9]{40}$/;
const digest = /^[a-f0-9]{64}$/;
const copyModule = /^(?:gp4-(?:content|pages)|og-images-2|page-data|geo\/(?:documents|entity|guides|schema))\.ts$/;
const assetTypes = { css: /^text\/css\b/i, ttf: /^(?:font\/ttf|application\/(?:octet-stream|x-font-ttf))\b/i, webp: /^image\/webp\b/i };
const buildInputs = [workspace, 'libs', 'apps/basenative-framework', '.nvmrc', 'package.json',
  'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.github/workflows/greenput.yml'];
const sum = bytes => createHash('sha256').update(bytes).digest('hex');
const git = args => execFileSync('git', args, { timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'] });

export function marketingCopyOnly(files) {
  const prefix = marketing + '/src/worker/';
  const snapshots = workspace + '/e2e/responsive/marketing-visual.spec.ts-snapshots/';
  const isCopy = file => file.startsWith(prefix) && copyModule.test(file.slice(prefix.length));
  return files.some(isCopy) && files.every(file => isCopy(file)
    || (file.startsWith(prefix) && /^(?:geo\/)?[a-z0-9-]+\.spec\.ts$/.test(file.slice(prefix.length)))
    || (file.startsWith(snapshots) && /^[a-z0-9-]+-chromium-linux\.png$/.test(file.slice(snapshots.length))));
}

// The reviewed build can predate the promoter itself, but never a change to its build inputs.
export function marketingAssets(source, control, readGit = git) {
  if (!commit.test(source) || !commit.test(control) || readGit(['rev-parse', 'HEAD']).toString().trim() !== control)
    throw new Error('Unverified marketing promotion checkout');
  const read = args => readGit(args).toString();
  try { readGit(['merge-base', '--is-ancestor', source, control]); } catch {
    throw new Error('Marketing build must be on the verified main history');
  }
  if (read(['diff', '--name-only', '-z', source, control, '--', ...buildInputs]))
    throw new Error('Marketing build inputs changed after the verified archive');
  const change = read(['log', '-1', '--first-parent', '--format=%H', source, '--', marketing]).trim();
  if (!commit.test(change) || !marketingCopyOnly(read(['diff', '--name-only', '-z', change + '^', change]).split('\0').filter(Boolean)))
    throw new Error('Latest marketing change is outside the reviewed copy scope');

  const entries = read(['ls-tree', '-rz', source, '--', assetRoot]).split('\0').filter(Boolean);
  if (!entries.length) throw new Error('Missing marketing assets');
  return entries.map(entry => {
    const match = /^100644 blob ([a-f0-9]{40})\t(.+)$/.exec(entry);
    const file = match?.[2];
    const path = file?.slice(assetRoot.length);
    const extension = /^(?:css|fonts|screens)\/[a-zA-Z0-9-]+\.(css|ttf|webp)$/.exec(path ?? '')?.[1];
    if (!extension || !file.startsWith(assetRoot)) throw new Error('Unexpected marketing asset');
    const bytes = readGit(['cat-file', 'blob', match[1]]);
    return { path: '/' + path, type: assetTypes[extension], size: bytes.length, sha256: sum(bytes) };
  });
}

export function verifyMarketingModule({ receipt, source, run, archive, bytes }) {
  const sha256 = sum(bytes);
  if (!bytes.length || !digest.test(archive) || !isDeepStrictEqual(receipt,
    { target: 'greenput-marketing', source, run, archive, sha256 })) throw new Error('Marketing module receipt mismatch');
  return sha256;
}

// Ordinary public GETs, independent of the Cloudflare API and without an owner session.
export function marketingPublicChecks(assets, fetcher = fetch) {
  if (!assets.length) throw new Error('Missing marketing asset checks');
  return async (phase, version) => {
    const candidate = phase === 'candidate';
    if (candidate && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(version))
      throw new Error('Invalid marketing candidate version');
    const host = candidate ? 'https://' + version.slice(0, 8) + '-greenput-marketing.greenput.workers.dev' : origin;
    const documents = [
      { path: '/pricing', label: /<title>[^<]*pricing/i, post: /Homeowners do not pay a booking deposit/i },
      { path: '/guides', label: /Guides for homeowners/i },
      { path: '/guides/why-ev-charger-quotes-vary', label: /Why EV charger quotes vary/i,
        post: /There is no homeowner booking deposit/i },
    ];
    await Promise.all([...documents, ...assets].map(async probe => {
      const response = await fetcher(host + probe.path, {
        method: 'GET', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(10000),
        headers: { 'Cache-Control': 'no-cache' },
      });
      const type = response.headers.get('content-type') ?? '';
      if (response.status !== 200 || !(probe.type ?? /^text\/html\b/i).test(type)) {
        await response.body?.cancel();
        throw new Error('Marketing public response mismatch');
      }
      if (probe.label) {
        const text = (await response.text()).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
        if (!probe.label.test(text) || ((candidate || phase === 'post') && probe.post && !probe.post.test(text)))
          throw new Error('Marketing public copy mismatch');
      } else {
        const hash = createHash('sha256');
        let size = 0;
        for await (const chunk of response.body) {
          size += chunk.byteLength;
          if (size > probe.size) throw new Error('Marketing public asset mismatch');
          hash.update(chunk);
        }
        if (size !== probe.size || hash.digest('hex') !== probe.sha256) throw new Error('Marketing public asset mismatch');
      }
    }));
    return true;
  };
}
