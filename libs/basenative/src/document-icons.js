import { iconSprite } from './icons.js';

// Only the server document owns the symbol inventory. Use the same paths as
// the component library, including controls mounted after initial render.
const symbols = source => Array.from(source.matchAll(/<symbol id="bn-icon-([a-z][a-z0-9-]*)"/g), m => m[1]);
const known = new Set(symbols(iconSprite()));

export function withIconSprite(source) {
  const names = new Set();
  for (const [, name] of source.matchAll(/<use href="#bn-icon-([a-z][a-z0-9-]*)"/g)) {
    if (known.has(name)) names.add(name);
  }
  if (!names.size) return source;

  // Consent can add references after initial render. Extend only an exact
  // BaseNative sprite and preserve symbols reserved for interactive controls.
  const start = source.lastIndexOf('<svg data-bn="icon-sprite"');
  if (start >= 0) {
    const end = source.indexOf('</svg>', start) + 6;
    const previous = source.slice(start, end);
    const retained = symbols(previous).filter(name => known.has(name));
    if (retained.length && iconSprite(retained) === previous) {
      return source.slice(0, start) + iconSprite([...retained, ...names]) + source.slice(end);
    }
  }
  return source.replace('</body>', () => iconSprite(names) + '</body>');
}
