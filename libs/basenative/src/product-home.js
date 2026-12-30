import { emitBrandCss } from './brand.js';
import { DOCS_HOME_CSS } from './docs-home.js';
import { GLASS_CSS, GLASS_FONTS } from './liquid-glass.js';
import { MARKETING_HOME_CSS } from './marketing-home.js';
import { TOKEN_CSS } from './styles.js';

// Both products bring their own layout and runtime. Load only the shared
// foundation and the relevant mapping after the product's original sheet.
const material = `
:root,:root[data-gp4]{
  color-scheme:light dark;
  --font-family-text:var(--glass-sans);--font-family-display:var(--glass-display);
  --font-family-mono:var(--glass-mono)
}
:root body{font-family:var(--glass-sans);background:var(--glass-canvas);color:var(--glass-ink)}
:root main h1{
  font:400 clamp(2.25rem,1.5rem + 3vw,3.75rem)/1.12 var(--glass-display);
  letter-spacing:var(--font-hero-tracking);text-wrap:balance;overflow-wrap:anywhere
}
:root :focus-visible{outline:2px solid var(--color-focus-ring);outline-offset:2px}
@media(forced-colors:active){:root :focus-visible{outline-color:Highlight}}
`;

export function productHomeCss({ brand, domain }, kind) {
  const mapping = kind === 'docs' ? DOCS_HOME_CSS : MARKETING_HOME_CSS;
  return TOKEN_CSS + GLASS_FONTS + GLASS_CSS + emitBrandCss(brand, domain) + material + mapping;
}
