// Node build input for both Vite entry points and the single-file Worker.
import { readFileSync } from 'node:fs';
import { glassFonts } from '../src/liquid-glass.js';

const root = new URL('../../../apps/basenative-framework/workspace/packages/fonts/', import.meta.url);
export function fontFiles() {
  return [...glassFonts.map(([, name]) => name), 'OFL.txt'].map(name => {
    const license = name === 'OFL.txt';
    return [`_bn/fonts/${name}`, license ? 'text/plain' : 'font/woff2',
      readFileSync(new URL(license ? name : 'src/' + name, root))];
  });
}
