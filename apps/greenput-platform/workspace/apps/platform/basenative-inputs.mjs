// Nx cannot see files above the GreenPut workspace. Fingerprint the external
// inputs actually used by the platform (including Vite's transitive imports)
// without loading a renderer, consulting Git or reading environment files.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const root = new URL('../../../../../', import.meta.url);
const fonts = 'apps/basenative-framework/workspace/packages/fonts';
const shared = ['icon-reference.js', 'record-detail.css', 'phone-input.js'];
const phone = 'apps/basenative-framework/workspace/packages/runtime/src/shared/phone-input.js';
const build = [
  'appearance.js', 'components.js', 'danger.js', 'escape.js', 'icons.js',
  'liquid-glass.js', 'native-controls.js', 'picker.js',
  'standalone-appearance.js', 'temporal-picker.js',
];

export function platformInputs(target, read = readFileSync) {
  if (target !== 'test' && target !== 'build' && target !== 'phone') {
    throw new Error('Expected build, test or phone inputs');
  }
  const sheets = target === 'build' ? build : [];
  const files = (target === 'phone' ? ['phone-input.js'] : [...shared, ...sheets]).map(name => 'libs/basenative/src/' + name);
  files.push(phone);
  if (target === 'build') {
    files.push(
      'libs/basenative/scripts/font-files.mjs',
      fonts + '/OFL.txt',
      fonts + '/src/alata-latin.woff2',
      fonts + '/src/instrument-sans-latin-variable.woff2',
      fonts + '/src/red-hat-mono-latin-variable.woff2',
    );
  }
  const hash = createHash('sha256');
  for (const name of files.sort()) {
    const bytes = read(new URL(name, root));
    hash.update(JSON.stringify([name, bytes.length])).update(bytes);
  }
  return hash.digest('hex');
}

if (import.meta.main) console.log(platformInputs(process.argv[2]));
