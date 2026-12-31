import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fontFiles } from '../../../../../libs/basenative/scripts/font-files.mjs';
import {
  GLASS_CSS,
  GLASS_FONTS,
} from '../../../../../libs/basenative/src/liquid-glass.js';
import {
  bnPickerSource,
  PICKER_CSS,
} from '../../../../../libs/basenative/src/picker.js';
import { bnAppearanceSource } from '../../../../../libs/basenative/src/appearance.js';
import { iconSprite } from '../../../../../libs/basenative/src/icons.js';
import { bnFooter } from '../../../../../libs/basenative/src/components.js';
import { APP_APPEARANCE_CSS } from '../../../../../libs/basenative/src/standalone-appearance.js';

const repoRoot = resolve(__dirname, '..', '..');

// Use the shared renderer at build time. Both dev and production serve the
// controller as an external script, before the application starts, under
// the existing application script policy.
// Only content-addressed assets can be immutable. Use the same paths for
// the HTML, dev server and production output, including picker-only releases.
function appearanceAsset(ext: 'js' | 'css', source: string) {
  const hash = createHash('sha256').update(source).digest('hex').slice(0, 16);
  const mime = ext === 'js' ? 'text/javascript' : 'text/css';
  return [`assets/bn-appearance-${hash}.${ext}`, mime, source] as const;
}
const appearance = [
  appearanceAsset('js', bnAppearanceSource() + bnPickerSource()),
  appearanceAsset(
    'css',
    GLASS_FONTS + APP_APPEARANCE_CSS + GLASS_CSS + PICKER_CSS,
  ),
  ...fontFiles(),
] as const;

export default defineConfig({
  // Load only the shared sheet at build time. Dev needs no file access
  // outside its own workspace and the controller adopts the CSS as usual.
  define: {
    __BN_RECORD_DETAIL_CSS__: JSON.stringify(
      readFileSync(
        resolve(
          __dirname,
          '../../../../../libs/basenative/src/record-detail.css',
        ),
        'utf8',
      ),
    ),
  },
  plugins: [
    {
      name: 'basenative-app-footer',
      generateBundle() {
        for (const [fileName, , source] of appearance)
          this.emitFile({ type: 'asset', fileName, source });
      },
      configureServer(server) {
        for (const [name, mime, source] of appearance) {
          server.middlewares.use('/' + name, (_req, res) => {
            res.setHeader('Content-Type', mime);
            res.end(source);
          });
        }
      },
      transformIndexHtml(html) {
        const footer = bnFooter({
          wrap: false,
          copyright: 'GreenPut',
          appearance: true,
          attrs: { 'data-bn-app-footer': true },
        });
        return {
          // The app replaces its mount on navigation. Keep symbols outside it.
          html: html
            .replace('<!-- app-footer -->', () => String(footer))
            .replace('</body>', () => iconSprite() + '</body>'),
          tags: [
            {
              tag: 'link',
              attrs: { rel: 'stylesheet', href: '/' + appearance[1][0] },
              injectTo: 'head',
            },
            {
              tag: 'script',
              attrs: { src: '/' + appearance[0][0] },
              injectTo: 'head',
            },
          ],
        };
      },
    },
  ],
  root: __dirname,
  publicDir: resolve(__dirname, 'public'),
  resolve: {
    alias: {
      '@greenput/shared/design': resolve(
        repoRoot,
        'libs/shared/design/src/index.ts',
      ),
      '@greenput/shared/models': resolve(
        repoRoot,
        'libs/shared/models/src/index.ts',
      ),
      '@greenput/shared/validators': resolve(
        repoRoot,
        'libs/shared/validators/src/index.ts',
      ),
      // Recovery normalises the phone number client-side before it is sent,
      // so the field can reject a typo without spending one of the five
      // requests a minute authRateLimit allows. Same helper the Worker uses.
      '@greenput/shared/utils': resolve(
        repoRoot,
        'libs/shared/utils/src/index.ts',
      ),
      '@greenput/shared/testing': resolve(
        repoRoot,
        'libs/shared/testing/src/index.ts',
      ),
      '@greenput/shared/notifications': resolve(
        repoRoot,
        'libs/shared/notifications/src/index.ts',
      ),
      '@greenput/shared/pricing': resolve(
        repoRoot,
        'libs/shared/pricing/src/index.ts',
      ),
      '@greenput/shared/scheduling': resolve(
        repoRoot,
        'libs/shared/scheduling/src/index.ts',
      ),
      '@greenput/shared/consent': resolve(
        repoRoot,
        'libs/shared/consent/src/index.ts',
      ),
      '@greenput/shared/documents': resolve(
        repoRoot,
        'libs/shared/documents/src/index.ts',
      ),
      '@greenput/shared/comms': resolve(
        repoRoot,
        'libs/shared/comms/src/index.ts',
      ),
      '@basenative/fetch': resolve(
        repoRoot,
        'libs/basenative/fetch/src/index.ts',
      ),
      '@basenative/auth-webauthn': resolve(
        repoRoot,
        'libs/basenative/auth-webauthn/src/index.ts',
      ),
    },
  },
  server: {
    port: 4200,
    strictPort: false,
    proxy: {
      '/api': {
        target: 'http://localhost:8787',
        changeOrigin: true,
        ws: true,
      },
    },
  },
  build: {
    outDir: resolve(repoRoot, 'dist/apps/platform'),
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: resolve(__dirname, 'index.html'),
    },
  },
});
