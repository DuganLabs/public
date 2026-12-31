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
const design = workspace + '/libs/shared/design';
const worker = marketing + '/src/worker/';
const brandArtwork = 'libs/basenative/src/marks/greenput.js';
const brandModule = design + '/src/brand.generated.ts';
const deploymentInputs = [marketing, ...['design', 'notifications', 'utils', 'models'].map(lib => workspace + '/libs/shared/' + lib),
  workspace + '/package.json',
  workspace + '/pnpm-lock.yaml', workspace + '/pnpm-workspace.yaml', workspace + '/tsconfig.json',
  '.nvmrc', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.github/workflows/greenput.yml',
  brandArtwork, 'libs/basenative/src/logo.js', 'libs/basenative/src/icon-reference.js'];
const bookingRevision = 'c1d1e6ba72ff2d96876c987c4574c32952c090a7';
const bookingInputs = new Set([design + '/src/bn-calendar-pipeline.ts',
  ...['index.ts', 'wire.ts', 'wire.spec.ts'].map(name => workspace + '/libs/shared/models/src/' + name)]);
const demoFixture = workspace + '/libs/shared/models/src/demo-workspace.ts';
const demoScreens = new Set(['invoicing', 'signup-confirmation', 'customer-portal', 'jobs', 'today', 'leads', 'customers', 'scheduling-week'].map(name => '/screens/' + name + '.webp'));
const brandModules = new Set(['chrome.ts', 'gp4-content.ts', 'gp4-pages.ts', 'page-data.ts',
  'gp4-shell.ts', 'gp4-sprite.ts', 'og-images.ts', 'geo/documents.ts', 'geo/entity.ts', 'geo/guides.ts',
  'geo/schema.ts', ...Array.from({ length: 6 }, (_, i) => 'og-images-' + (i + 1) + '.ts')]);
const spellingOnly = new Set(['contact.ts', 'env.ts', 'index.ts', 'templates.ts', 'geo/render.ts']);
// These specific inherited changes predate the first brand release. They may
// cross the old serving baseline only at the audited contents, not by name.
const auditedSharedRevision = '0290ce9ed559df860d758058f54cebf292d83904';
const auditedSharedInputs = new Set(['.github/workflows/greenput.yml',
  ...['bn-entry.ts', 'icons.ts', 'index.ts', 'platform-entry.ts', 'platform-sheet.spec.ts', 'platform.ts', 'tokens.ts']
    .map(name => design + '/src/' + name),
  ...['index.ts', 'slug.ts', 'workspace-slug.spec.ts', 'workspace-slug.ts']
    .map(name => workspace + '/libs/shared/utils/src/' + name),
  workspace + '/libs/shared/models/src/index.ts']);
const reviewedAssetRelease = {
  change: 'cea4cf594284f7df1c2231f69299478ae4824482',
  tree: '04f03e93aea740134a0fa0e83cc8d8cfe2fea1ab',
  // Retained marketing-worker-bundle from the successful #822 main build.
  source: '0357fa00d81f974bc2fd14aa03e6f7d3c02caffb',
  buildTree: 'a344819aa936a585b2f52b4f772273c08240f13b',
  run: '52838779554',
  archive: '1c225e036cf391cb0a698fa8e4d48af48cb7c667230b366b78055e8e2cd0421c',
  // Wrangler dry runs from the source and this control produced identical
  // Worker bytes and input inventories. The retained source remains fixed.
  equivalentControl: 'df04b18a21a5e7cb8001cc537e5f863904cc426c',
  previous: '30b5ba91-d854-4d02-a686-cbbb0c67b2bd',
  previousSource: '8f891f0bc23729308e6a7253ae40dede3930107a',
};
// These independent route/test paths do not feed the pinned marketing
// bundle. Shared dependencies, manifests, toolchain and controls stay guarded.
const reviewedControlPaths = [...buildInputs,
  ':(exclude)' + workspace + '/apps/api/src',
  ':(exclude)' + workspace + '/apps/platform/src',
  ':(exclude)' + workspace + '/e2e/src',
  ':(exclude)libs/basenative/src/record-detail.css',
  ':(exclude)apps/basenative-framework/workspace/tests/e2e/page-chrome.spec.js',
];
const sum = bytes => createHash('sha256').update(bytes).digest('hex');
const git = args => execFileSync('git', args, { timeout: 30000, stdio: ['ignore', 'pipe', 'ignore'] });
export const historicalMarketingSource = source => source === reviewedAssetRelease.source;

export function marketingCopyOnly(files) {
  const prefix = marketing + '/src/worker/';
  const snapshots = workspace + '/e2e/responsive/marketing-visual.spec.ts-snapshots/';
  const isCopy = file => file.startsWith(prefix) && copyModule.test(file.slice(prefix.length));
  return files.some(isCopy) && files.every(file => isCopy(file)
    || (file.startsWith(prefix) && /^(?:geo\/)?[a-z0-9-]+\.spec\.ts$/.test(file.slice(prefix.length)))
    || (file.startsWith(snapshots) && /^[a-z0-9-]+-chromium-linux\.png$/.test(file.slice(snapshots.length))));
}

// The reviewed build can predate the promoter itself, but never a change to its build inputs.
function verifiedMarketingChange(source, control, readGit) {
  if (!commit.test(source) || !commit.test(control) || readGit(['rev-parse', 'HEAD']).toString().trim() !== control)
    throw new Error('Unverified marketing promotion checkout');
  const read = args => readGit(args).toString();
  const pinned = source === reviewedAssetRelease.source;
  const baseline = pinned ? reviewedAssetRelease.equivalentControl : source;
  try {
    readGit(['merge-base', '--is-ancestor', source, control]);
    if (pinned) readGit(['merge-base', '--is-ancestor', baseline, control]);
  } catch {
    throw new Error('Marketing build must be on the verified main history');
  }
  const paths = pinned ? reviewedControlPaths : buildInputs;
  if (read(['diff', '--name-only', '-z', baseline, control, '--', ...paths]))
    throw new Error('Marketing build inputs changed after the verified archive');
  return read(['log', '-1', '--first-parent', '--format=%H', source, '--', marketing]).trim();
}

function readMarketingAssets(source, readGit) {
  const entries = readGit(['ls-tree', '-rz', source, '--', assetRoot]).toString().split('\0').filter(Boolean);
  if (!entries.length) throw new Error('Missing marketing assets');
  return entries.map(entry => {
    const match = /^100644 blob ([a-f0-9]{40})\t(.+)$/.exec(entry);
    const file = match?.[2];
    const path = file?.slice(assetRoot.length);
    const extension = /^(?:css|fonts|screens)\/[a-zA-Z0-9-]+\.(css|ttf|webp)$/.exec(path ?? '')?.[1];
    if (!extension || !file.startsWith(assetRoot)) throw new Error('Unexpected marketing asset');
    const bytes = readGit(['cat-file', 'blob', match[1]]);
    return { path: '/' + path, type: assetTypes[extension], size: bytes.length, sha256: sum(bytes), bytes };
  });
}


function assetProbes(assets) {
  return assets.map(({ path, type, size, sha256 }) => ({ path, type, size, sha256 }));
}

function copyOnlyAssets(source, change, readGit) {
  if (!commit.test(change) || !marketingCopyOnly(readGit(['diff', '--name-only', '-z', change + '^', change])
    .toString().split('\0').filter(Boolean)))
    throw new Error('Latest marketing change is outside the reviewed copy scope');
  return assetProbes(readMarketingAssets(source, readGit));
}

export function marketingAssets(source, control, readGit = git) {
  return copyOnlyAssets(source, verifiedMarketingChange(source, control, readGit), readGit);
}

export function marketingRelease(source, control, previous, readGit = git) {
  const change = verifiedMarketingChange(source, control, readGit);
  const reviewed = reviewedAssetRelease;
  if (change !== reviewed.change) {
    const assets = copyOnlyAssets(source, change, readGit);
    return { before: assets, after: assets };
  }

  if (previous !== reviewed.previous)
    throw new Error('Unverified rollback version for the marketing asset release');
  if (source !== reviewed.source
    || readGit(['rev-parse', change + '^']).toString().trim() !== reviewed.previousSource
    || readGit(['rev-parse', source + ':' + marketing]).toString().trim() !== reviewed.tree
    || readGit(['rev-parse', source + '^{tree}']).toString().trim() !== reviewed.buildTree)
    throw new Error('Marketing asset release differs from the reviewed build');

  const assets = readMarketingAssets(source, readGit);
  return {
    before: assetProbes(readMarketingAssets(reviewed.previousSource, readGit)),
    after: assetProbes(assets),
    files: assets.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })),
  };
}

function content(readGit, revision, path) {
  return readGit(['show', revision + ':' + path]).toString().replaceAll('\r\n', '\n');
}

function changedInputs(readGit, from, source) {
  const entries = readGit(['diff', '--name-status', '--no-renames', '-z', from, source, '--', ...deploymentInputs])
    .toString().split('\0');
  if (entries.pop() !== '' || entries.length % 2 !== 0) throw new Error('Invalid marketing input diff');
  return Array.from({ length: entries.length / 2 }, (_, i) => [entries[i * 2], entries[i * 2 + 1]]);
}

function imageProof(readGit, revision) {
  const results = new Map();
  for (let part = 1; part <= 6; part++) {
    const text = content(readGit, revision, worker + 'og-images-' + part + '.ts');
    for (const [, slug, , base64] of text.matchAll(
      /^  ['"]?(home|features)['"]?:\s*\{\s*alt:[\s\S]{0,600}?base64:\s*(['"])([A-Za-z0-9+/=]+)\2/gm,
    )) {
      const image = Buffer.from(base64, 'base64');
      if (results.has(slug) || image.toString('base64') !== base64 || image.length < 33
        || image.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
        || image.subarray(12, 16).toString() !== 'IHDR'
        || image.readUInt32BE(16) !== 1200 || image.readUInt32BE(20) !== 630) throw new Error('Invalid marketing share card');
      results.set(slug, { path: '/og/' + slug + '.png', type: /^image\/png\b/i, size: image.length, sha256: sum(image) });
    }
  }
  if (results.size !== 2) throw new Error('Missing marketing share cards');
  return [...results.values()];
}

// The previous source comes from the pinned real Worker version/deployment.
// Keep unrelated history out of the case even when the latest commit looks safe.
export function marketingReleaseFromServing(source, control, servingSource, readGit = git) {
  const change = verifiedMarketingChange(source, control, readGit);
  if (!commit.test(servingSource ?? '') || servingSource === source)
    throw new Error('Missing distinct verified marketing serving source');
  try { readGit(['merge-base', '--is-ancestor', servingSource, source]); }
  catch { throw new Error('Marketing serving source is outside the retained build history'); }
  const changes = changedInputs(readGit, servingSource, source).filter(([, path]) => {
    const reviewed = bookingInputs.has(path) ? bookingRevision : auditedSharedInputs.has(path) ? auditedSharedRevision : null;
    return !reviewed || readGit(['rev-parse', source + ':' + path]).toString().trim()
      !== readGit(['rev-parse', reviewed + ':' + path]).toString().trim();
  });
  if (marketingCopyOnly(changes.map(([, path]) => path)) && changes.every(([status]) => /^[AM]$/.test(status))) {
    const assets = copyOnlyAssets(source, change, readGit);
    return { before: assets, after: assets };
  }
  const gallery = changes.some(([, path]) => path === demoFixture);
  const brandScreens = new Set(['/css/gp4.css', ...(gallery ? demoScreens : ['/screens/scheduling-week.webp'])]);
  const required = new Set([worker + 'gp4-shell.ts', worker + 'gp4-sprite.ts', brandModule,
    ...[...brandScreens].map(path => marketing + '/assets' + path)]);
  if (source !== control || changes.some(([status, path]) => {
    if (!/^[AM]$/.test(status)) return true;
    if (path.startsWith(assetRoot)) return status !== 'M' || !brandScreens.has(path.slice(assetRoot.length - 1));
    if (path === demoFixture) {
      // Only the public demo name can be added. The existing billing predicate stays byte-identical.
      return content(readGit, source, path) !== content(readGit, bookingRevision, path)
        .replace("export const DEMO_WORKSPACE_SLUG = 'demo';", "export const DEMO_WORKSPACE_SLUG = 'demo';\n// Display name only. Billing decisions must keep using the workspace slug.\nexport const DEMO_WORKSPACE_NAME = 'Rivertown Electric';");
    }
    if (path === design + '/src/index.ts') {
      return content(readGit, source, path)
        .replace("export { platformName, platformMark } from './brand.generated.js';\n", '')
        .replace('  platformSymbol,\n', '') !== content(readGit, auditedSharedRevision, path);
    }
    if ([brandModule, design + '/src/mark.ts', design + '/src/tokens.spec.ts',
      marketing + '/scripts/generate-og-images.mjs'].includes(path)) return false;
    if (!path.startsWith(worker)) return true;
    const module = path.slice(worker.length);
    if (brandModules.has(module) || /^(?:geo\/)?[a-z0-9-]+\.spec\.ts$/.test(module)) return false;
    if (!spellingOnly.has(module)) return true;
    // Keep request handling byte-identical. Only the static /ai description
    // may change in addition to the wordmark in the route definitions.
    const normalize = text => module === 'index.ts'
      ? text.replace(/(title: 'GreenPut for AI Assistants',\s*description:\s*)'[^'\\\r\n]{1,220}'/, "$1''")
      : text;
    return normalize(content(readGit, servingSource, path).replace(/\bGreenput\b/g, 'GreenPut'))
      !== normalize(content(readGit, source, path));
  }) || [...required].some(path => !changes.some(([, changed]) => changed === path))) {
    throw new Error('Marketing brand release has unreviewed cumulative inputs');
  }

  const pathData = /body:\s*`<path[^>]*\sd="([^"]+)"/.exec(content(readGit, source, brandArtwork))?.[1];
  if (!pathData || !content(readGit, source, brandModule).includes(pathData))
    throw new Error('Marketing brand does not use the canonical artwork');
  const before = readMarketingAssets(servingSource, readGit);
  const after = readMarketingAssets(source, readGit);
  const oldAssets = new Map(before.map(asset => [asset.path, asset.sha256]));
  if (oldAssets.size !== before.length || after.length !== before.length || after.some(({ path, sha256 }) =>
    !oldAssets.has(path) || (oldAssets.get(path) !== sha256) !== brandScreens.has(path))) {
    throw new Error('Marketing brand release changed unexpected static assets');
  }
  for (const { path, bytes } of after) {
    if (!brandScreens.has(path) || !path.endsWith('.webp')) continue;
    if (bytes.length < 20 || bytes.length > 240000 || bytes.toString('ascii', 0, 4) !== 'RIFF'
      || bytes.toString('ascii', 8, 12) !== 'WEBP' || bytes.readUInt32LE(4) !== bytes.length - 8)
      throw new Error('Invalid verified marketing screenshot');
  }
  const oldImages = imageProof(readGit, servingSource);
  const images = imageProof(readGit, source);
  if (images.some(image => oldImages.some(old => old.path === image.path && old.sha256 === image.sha256)))
    throw new Error('Marketing share images were not refreshed');
  return {
    before: assetProbes(before), after: assetProbes(after),
    files: after.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })),
    brand: { pathData, oldImages, images, oldMark: content(readGit, servingSource, worker + 'gp4-shell.ts').includes('#i-greenput')
      ? 'i-greenput' : 'i-leaf' },
  };
}

export function verifyMarketingModule({ receipt, source, run, archive, bytes }) {
  const sha256 = sum(bytes);
  const reviewed = reviewedAssetRelease;
  if (source === reviewed.source && (run !== reviewed.run || archive !== reviewed.archive))
    throw new Error('Marketing archive differs from the reviewed release');
  if (!bytes.length || !digest.test(archive) || !isDeepStrictEqual(receipt,
    { target: 'greenput-marketing', source, run, archive, sha256 })) throw new Error('Marketing module receipt mismatch');
  return sha256;
}

// Ordinary public GETs, independent of the Cloudflare API and without an owner session.
export function marketingPublicChecks(assets, fetcher = fetch, before = assets, brand) {
  if (!assets.length || !before.length) throw new Error('Missing marketing asset checks');
  return async (phase, version) => {
    const candidate = phase === 'candidate';
    const updated = candidate || phase === 'post';
    if (candidate && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(version))
      throw new Error('Invalid marketing candidate version');
    const host = candidate ? 'https://' + version.slice(0, 8) + '-greenput-marketing.greenput.workers.dev' : origin;
    const documents = [
      { path: '/pricing', label: /<title>[^<]*pricing/i, post: /Homeowners do not pay a booking deposit/i },
      { path: '/guides', label: /Guides for homeowners/i },
      { path: '/guides/why-ev-charger-quotes-vary', label: /Why EV charger quotes vary/i,
        post: /href="\/guides\/homeowner-pricing"/i },
      { path: '/guides/homeowner-pricing', label: /What an install costs/i,
        post: /There is no homeowner booking deposit/i },
    ];
    if (before !== assets) {
      documents.push(
        { path: '/', label: /<h1\b[^>]*\bid="home-s1-title"/i, screens: ['/screens/jobs.webp'] },
        { path: '/features', label: /<h1\b[^>]*\bid="features-s1-title"/i,
          screens: ['/screens/today.webp', '/screens/customer-portal.webp', '/screens/signup-confirmation.webp'] },
      );
    }
    if (brand) documents.push({ path: '/about', label: /<h1\b[^>]*\bid="about-s1-title"/i,
      screens: ['/screens/scheduling-week.webp'] });
    const inventory = phase === 'pre' || phase === 'rollback' ? before : assets;
    const shareCards = brand ? (updated ? brand.images : brand.oldImages) : [];
    await Promise.all([...documents, ...inventory, ...shareCards].map(async probe => {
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
        if (!probe.label.test(text) || (updated && probe.post && !probe.post.test(text)))
          throw new Error('Marketing public copy mismatch');
        if (brand && probe.path === '/') {
          const id = updated ? 'i-greenput' : brand.oldMark;
          const symbol = text.match(new RegExp('<symbol\\b[^>]*\\bid="' + id + '"[^>]*>[\\s\\S]*?<\\/symbol>'))?.[0];
          const uses = text.match(new RegExp('<use\\b[^>]*\\bhref="#' + id + '"', 'g')) ?? [];
          if (!symbol || uses.length < 2 || (id === 'i-greenput' && !symbol.includes(brand.pathData)))
            throw new Error('Marketing public brand does not match the verified markup');
        }
        if (updated && probe.screens) {
          const images = new Set(Array.from(text.matchAll(/<img\b[^>]*\ssrc="(\/screens\/[a-z0-9-]+\.webp)"/gi), match => match[1]));
          if (probe.screens.some(path => !images.has(path)))
            throw new Error('Marketing screenshot reference mismatch');
        }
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
