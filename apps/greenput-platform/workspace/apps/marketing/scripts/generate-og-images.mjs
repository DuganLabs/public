/**
 * generate-og-images.mjs — per-route Open Graph cards for greenput.com.
 *
 * Renders one 1200×630 PNG per marketing route from a single SVG template
 * using the BaseNative GreenPut mark and GreenPut marketing's local font.
 * It writes src/worker/og-images.ts and the parts that hold the PNGs.
 *
 * Why embedded base64 instead of files under apps/marketing/assets: the
 * change pipeline for this app is text-only, so binary assets cannot ride
 * along; the worker decodes and serves the bytes at /og/<slug>.png. The
 * cards are flat colour and type, so each PNG lands well under 60 KB.
 *
 * The repository's OpenType and resvg tools outline and rasterize the
 * checked-in Inter.ttf. No system fonts are needed. Inspect the loose
 * PNGs after changing a headline.
 *
 * From the GreenPut workspace:
 * node apps/marketing/scripts/generate-og-images.mjs . <pngOutDir>
 */
import { Resvg } from '@resvg/resvg-js';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import opentype from 'opentype.js';
import { deriveTheme } from '../../../../../../libs/basenative/src/brand.js';
import {
  glyphSvg,
  tileSvg,
} from '../../../../../../libs/basenative/src/logo.js';

const fontBytes = readFileSync(
  new URL('../assets/fonts/Inter.ttf', import.meta.url),
);
const font = opentype.parse(
  fontBytes.buffer.slice(
    fontBytes.byteOffset,
    fontBytes.byteOffset + fontBytes.byteLength,
  ),
);
const config = JSON.parse(
  readFileSync(
    new URL(
      '../../../../../../services/tenant-site/tenants/greenput/content.json',
      import.meta.url,
    ),
    'utf8',
  ),
);
const { accentDark: tint, accentInkDark: ink } = deriveTheme(
  config.brand.primary,
  config.brand.secondary,
);
const mark = tileSvg(config, { size: 72, fill: tint, ink });
const watermark = glyphSvg(config, { size: 430, color: tint });

/** slug → card. `lines` are measured to fit 1040px at `size`. */
export const CARDS = [
  {
    slug: 'home',
    path: '/',
    lines: ['The Operating System', 'for Trade Contractors'],
    size: 86,
    alt: 'GreenPut — the operating system for trade contractors',
  },
  {
    slug: 'features',
    path: '/features',
    lines: ['Everything You Need', 'to Run Your Business'],
    size: 86,
    alt: 'GreenPut features — lead management, scheduling, invoicing and the customer portal',
  },
  {
    slug: 'pricing',
    path: '/pricing',
    lines: ['Pass-through infra.', 'Outcome-tracked', 'lead delivery.'],
    size: 78,
    alt: 'GreenPut pricing — eligible messaging at cost and fees at confirmed booking',
  },
  {
    slug: 'about',
    path: '/about',
    lines: ['Built for the Trades,', 'by People Who', 'Respect the Work'],
    size: 78,
    alt: 'About GreenPut — built for the trades, by people who respect the work',
  },
  {
    slug: 'technology',
    path: '/technology',
    lines: ['We measured it, so you', "don't have to take", 'our word for it'],
    size: 72,
    alt: 'GreenPut technology — measured performance of a live reference site',
  },
  {
    slug: 'contact',
    path: '/contact',
    lines: ['Get in Touch'],
    size: 96,
    alt: 'Contact GreenPut — questions, demos or partnerships',
  },
  {
    slug: 'privacy',
    path: '/privacy',
    lines: ['Privacy Policy'],
    size: 96,
    alt: 'GreenPut privacy policy — what we collect on greenput.com and why',
  },
  {
    slug: 'terms',
    path: '/terms',
    lines: ['Terms of Service'],
    size: 96,
    alt: 'GreenPut terms of service for greenput.com',
  },
  {
    slug: 'ai',
    path: '/ai',
    lines: ['When a customer asks', 'an AI, the AI can', 'call GreenPut'],
    size: 78,
    alt: 'GreenPut for AI assistants — how ChatGPT and Claude find verified contractors, prices and bookings through GreenPut',
  },
  {
    slug: 'investors',
    path: '/investors',
    lines: ['For Investors', 'The Operating System', 'for Trade Contractors'],
    size: 78,
    alt: 'GreenPut for investors — the operating system for trade contractors; the pre-seed round, the model and the wedge',
  },
];

function textPath(text, x, y, size, weight, fill) {
  font.variation.set({ wght: weight });
  const path = font.getPath(text, x, y, size, {
    features: { liga: false, rlig: false },
  });
  if (path.getBoundingBox().x2 > 1120)
    throw new Error(`Open Graph line exceeds 1040px: ${text}`);
  return `<path d="${path.toPathData(2)}" fill="${fill}"/>`;
}

function cardSvg(card) {
  const lineHeight = Math.round(card.size * 1.06);
  const firstBaseline = 330;
  const headline = card.lines
    .map((line, i) =>
      textPath(
        line,
        80,
        firstBaseline + i * lineHeight,
        card.size,
        850,
        '#FFFFFF',
      ),
    )
    .join('');
  const url = `${config.domain}${card.path === '/' ? '' : card.path}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#0F0E0C"/>
  <g transform="translate(942,404)" opacity="0.05">${watermark}</g>
  <g transform="translate(80,68)">${mark}</g>
  ${textPath(config.name, 180, 120, 45, 700, '#FFFFFF')}
  <rect x="80" y="228" width="72" height="8" fill="${tint}"/>
  ${headline}
  ${textPath(url, 80, 560, 29, 700, '#A79E91')}
</svg>`;
}

const [workspace, pngOutDir] = process.argv.slice(2);
if (!workspace || !pngOutDir) {
  console.error(
    'usage: node apps/marketing/scripts/generate-og-images.mjs <workspace> <pngOutDir>',
  );
  process.exit(1);
}
mkdirSync(pngOutDir, { recursive: true });

const entries = [];
for (const card of CARDS) {
  const resvg = new Resvg(cardSvg(card), {
    font: { loadSystemFonts: false },
    fitTo: { mode: 'width', value: 1200 },
  });
  const png = resvg.render().asPng();
  writeFileSync(join(pngOutDir, `${card.slug}.png`), png);
  entries.push({ ...card, base64: Buffer.from(png).toString('base64') });
  console.log(`${card.slug}.png  ${png.length} bytes`);
}

// Keep the existing transport split: paired cards, then one per file.
const pairCount = 4;
const parts = Array.from({ length: pairCount }, (_, i) =>
  entries.slice(i * 2, i * 2 + 2),
);
parts.push(...entries.slice(pairCount * 2).map((entry) => [entry]));
const worker = join(workspace, 'apps/marketing/src/worker');
for (const [i, part] of parts.entries()) {
  const index = i + 1;
  writeFileSync(
    join(worker, `og-images-${index}.ts`),
    `/**
 * Per-route Open Graph images, generated — part ${index} of ${parts.length}.
 * See og-images.ts for the full note; regenerate with
 * apps/marketing/scripts/generate-og-images.mjs.
 */
import type { OgImage } from './og-images';

export const OG_IMAGES_PART_${index}: Record<string, OgImage> = {
${part
  .map(
    (e) => `  ${e.slug}: {
    alt: '${e.alt.replace(/'/g, "\\'")}',
    base64:
      '${e.base64}',
  },`,
  )
  .join('\n')}
};
`,
  );
}

const indexes = parts.map((_, i) => i + 1);
writeFileSync(
  join(worker, 'og-images.ts'),
  `/**
 * Per-route Open Graph images, generated — do not edit the base64 by hand.
 *
 * One 1200×630 card per marketing route with the BaseNative GreenPut mark.
 * The PNGs ride inside these modules as
 * base64 because the change pipeline for this app is text-only; the
 * worker decodes them and serves the bytes at /og/<slug>.png (see
 * index.ts). Regenerate with apps/marketing/scripts/generate-og-images.mjs.
 */
${indexes.map((i) => `import { OG_IMAGES_PART_${i} } from './og-images-${i}';`).join('\n')}

export interface OgImage {
  /** Base64-encoded PNG, 1200×630. */
  base64: string;
  /** og:image:alt for the route — what the card says, in words. */
  alt: string;
}

/** Route name → card. 'home' is the '/' route. */
export const OG_IMAGES: Record<string, OgImage> = {
${indexes.map((i) => `  ...OG_IMAGES_PART_${i},`).join('\n')}
};
`,
);
console.log('wrote apps/marketing/src/worker/og-images.ts');
