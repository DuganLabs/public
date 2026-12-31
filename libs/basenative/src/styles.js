import { NATIVE_CONTROL_CSS } from './native-controls.js';
import { PAGE_LIGHT_GUARD, PAGE_DARK_ROOT } from './appearance.js';
// BaseNative unified stylesheet (E18 / F17, ADR 0011, docs/design-system/).
// iOS-foundation visual language: Liquid Glass translucent chrome, grouped/inset surface hierarchy,
// 11 Dynamic Type styles, 0.5px hairlines, capsule buttons, segmented controls, 44px touch targets,
// spring motion presets collapsing under prefers-reduced-motion, light/dark + increased contrast parity.
// Zero retired prefixed tokens, zero hardcoded hex colors, zero web fonts, zero framework bloat.
// Omit documentation from inline styles once at module load. Only these static
// templates are processed, before any tenant content or brand values are added.
const tokenLayer = (guard = '', dark = '[data-theme="dark"]') => String.raw`@layer tokens{
:root{
  color-scheme:light dark;
  /* Font families (system UI stack, zero shipped font files) */
  --font-family-text:-apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",system-ui,sans-serif;
  --font-family-display:-apple-system,BlinkMacSystemFont,"SF Pro Display","Helvetica Neue",system-ui,sans-serif;
  --font-family-sans:var(--font-family-text);
  --font-family-mono:ui-monospace,SFMono-Regular,Menlo,monospace;
  /* Variable font weights */
  --font-weight-regular:400;
  --font-weight-medium:510;
  --font-weight-semibold:590;
  --font-weight-bold:700;
  --font-weight-heavy:800;
  /* 11 Dynamic Type styles (rem-scaled, default Large) */
  --font-large-title-size:2.125rem;--font-large-title-leading:1.2059;--font-large-title-weight:400;--font-large-title-tracking:-0.015em;--font-large-title:var(--font-large-title-weight) var(--font-large-title-size)/var(--font-large-title-leading) var(--font-family-display);
  --font-title-1-size:1.75rem;--font-title-1-leading:1.2143;--font-title-1-weight:400;--font-title-1-tracking:-0.012em;--font-title-1:var(--font-title-1-weight) var(--font-title-1-size)/var(--font-title-1-leading) var(--font-family-display);
  --font-title-2-size:1.375rem;--font-title-2-leading:1.2727;--font-title-2-weight:400;--font-title-2-tracking:-0.008em;--font-title-2:var(--font-title-2-weight) var(--font-title-2-size)/var(--font-title-2-leading) var(--font-family-display);
  --font-title-3-size:1.25rem;--font-title-3-leading:1.25;--font-title-3-weight:400;--font-title-3-tracking:-0.006em;--font-title-3:var(--font-title-3-weight) var(--font-title-3-size)/var(--font-title-3-leading) var(--font-family-display);
  --font-headline-size:1.0625rem;--font-headline-leading:1.2941;--font-headline-weight:600;--font-headline-tracking:-0.002em;--font-headline:var(--font-headline-weight) var(--font-headline-size)/var(--font-headline-leading) var(--font-family-text);
  --font-body-size:1.0625rem;--font-body-leading:1.2941;--font-body-weight:400;--font-body-tracking:-0.002em;--font-body:var(--font-body-weight) var(--font-body-size)/var(--font-body-leading) var(--font-family-text);
  --font-callout-size:1rem;--font-callout-leading:1.3125;--font-callout-weight:400;--font-callout-tracking:-0.001em;--font-callout:var(--font-callout-weight) var(--font-callout-size)/var(--font-callout-leading) var(--font-family-text);
  --font-subheadline-size:0.9375rem;--font-subheadline-leading:1.3333;--font-subheadline-weight:400;--font-subheadline-tracking:0em;--font-subheadline:var(--font-subheadline-weight) var(--font-subheadline-size)/var(--font-subheadline-leading) var(--font-family-text);
  --font-footnote-size:0.8125rem;--font-footnote-leading:1.3846;--font-footnote-weight:400;--font-footnote-tracking:0.004em;--font-footnote:var(--font-footnote-weight) var(--font-footnote-size)/var(--font-footnote-leading) var(--font-family-text);
  --font-caption-1-size:0.75rem;--font-caption-1-leading:1.3333;--font-caption-1-weight:400;--font-caption-1-tracking:0.008em;--font-caption-1:var(--font-caption-1-weight) var(--font-caption-1-size)/var(--font-caption-1-leading) var(--font-family-text);
  --font-caption-2-size:0.6875rem;--font-caption-2-leading:1.1818;--font-caption-2-weight:400;--font-caption-2-tracking:0.011em;--font-caption-2:var(--font-caption-2-weight) var(--font-caption-2-size)/var(--font-caption-2-leading) var(--font-family-text);
  /* Spacing, safe areas, hairlines, touch targets */
  --spacing-0:0;--spacing-1:0.25rem;--spacing-2:0.5rem;--spacing-3:0.75rem;--spacing-4:1rem;--spacing-5:1.25rem;--spacing-6:1.5rem;--spacing-7:2rem;--spacing-8:2.5rem;--spacing-12:3rem;--spacing-20:5rem;
  --spacing-margin:1rem;--spacing-margin-wide:1.25rem;
  --spacing-safe-top:env(safe-area-inset-top,0px);--spacing-safe-right:env(safe-area-inset-right,0px);--spacing-safe-bottom:env(safe-area-inset-bottom,0px);--spacing-safe-left:env(safe-area-inset-left,0px);
  --size-hairline:0.5px;--size-target-min:2.75rem;--size-target-floor:1.5rem;
  /* Radii (continuous rounded corners + capsules + sheets) */
  --size-radius-none:0;--size-radius-xs:0.25rem;--size-radius-sm:0.5rem;--size-radius-md:0.625rem;--size-radius-lg:0.75rem;--size-radius-xl:1rem;--size-radius-2xl:1.25rem;--size-radius-3xl:1.5rem;--size-radius-4xl:1.75rem;--size-radius-pill:9999px;
  --size-radius-container:var(--size-radius-xl);--size-radius-grouped:0.875rem;--size-radius-control:var(--size-radius-pill);--size-radius-sheet:2.375rem;--size-radius-alert:2.125rem;
  --radius-container:var(--size-radius-container);--radius-grouped:var(--size-radius-grouped);--radius-pill:var(--size-radius-pill);--radius-sheet:var(--size-radius-sheet);
  /* Layers */
  --layer-base:0;--layer-chrome:20;--layer-overlay:40;--layer-modal:60;
  /* Spring motion presets */
  --motion-spring-duration:550ms;--motion-spring-curve:cubic-bezier(0.32,0.72,0,1);--motion-spring:var(--motion-spring-duration) var(--motion-spring-curve);
  --motion-spring-bouncy-duration:700ms;--motion-spring-bouncy-curve:cubic-bezier(0.34,1.3,0.32,1);--motion-spring-bouncy:var(--motion-spring-bouncy-duration) var(--motion-spring-bouncy-curve);
  --motion-spring-stiff-duration:380ms;--motion-spring-stiff-curve:cubic-bezier(0.36,0.9,0.24,1);--motion-spring-stiff:var(--motion-spring-stiff-duration) var(--motion-spring-stiff-curve);
  --motion-fade-duration:250ms;--motion-fade-curve:cubic-bezier(0.25,0.1,0.25,1);--motion-fade:var(--motion-fade-duration) var(--motion-fade-curve);
  /* Light semantic surface hierarchy (plain + grouped) */
  --color-background:rgb(255 255 255);--color-background-2:rgb(242 242 247);--color-background-3:rgb(255 255 255);
  --color-background-grouped:rgb(242 242 247);--color-background-grouped-2:rgb(255 255 255);--color-background-grouped-3:rgb(242 242 247);
  /* Legacy coming-soon token aliases (kept for token-map.test.mjs and libs/greenput/src/admin.js compatibility) */
  --bg:#fbfbfa;--surface:#ffffff;--fg:#0b0c0e;--muted:#565a63;--faint:#656972;
  --line:rgba(12,14,18,.1);--line-strong:rgba(12,14,18,.22);--control-border:#71757f;
  --accent:#1d1d1f;--accent-ink:#ffffff;--accent-strong:#1d1d1f;--accent-soft:rgba(29,29,31,.08);
  --ok:#11743f;--err:#b4231b;--radius:14px;--shadow:0 1px 2px rgba(12,14,18,.04),0 8px 24px -12px rgba(12,14,18,.12);
  /* Light semantic labels (WCAG 2.2 AA balanced) */
  --color-text-label:rgb(0 0 0);--color-text-label-2:rgb(60 60 67 / 0.78);--color-text-label-3:rgb(60 60 67 / 0.72);--color-text-label-4:rgb(60 60 67 / 0.45);--color-text-label-placeholder:rgb(60 60 67 / 0.76);
  /* Light translucent fills & separators */
  --color-fill:rgb(120 120 128 / 0.2);--color-fill-2:rgb(120 120 128 / 0.16);--color-fill-3:rgb(118 118 128 / 0.12);--color-fill-4:rgb(116 116 128 / 0.08);
  --color-border-separator:rgb(60 60 67 / 0.22);--color-border-separator-opaque:rgb(113 117 127);
  --color-scrim:rgb(0 0 0 / 0.28);
  /* Status roles */
  --color-success-strong:rgb(17 116 63);--color-warning-strong:rgb(154 91 0);--color-danger-strong:rgb(180 35 27);--color-info-strong:rgb(29 78 216);
  /* Brand tint roles (bind dynamically to render.js themeVars or builder.js emitBrandCss) */
  --color-tint:var(--accent,rgb(29 29 31));--color-tint-ring:var(--accent-ring,transparent);--color-text-on-tint:var(--accent-ink,rgb(255 255 255));--color-tint-strong:var(--accent-strong,var(--color-tint));--color-tint-fill:var(--accent-soft,color-mix(in oklch,var(--color-tint) 12%,transparent));--color-focus-ring:var(--color-tint-strong);
  /* Shadows */
  --shadow-raised:0 1px 2px rgb(0 0 0 / 0.04),0 8px 24px -12px rgb(0 0 0 / 0.10);
  --shadow-float:0 12px 36px -12px rgb(0 0 0 / 0.16),0 2px 6px rgb(0 0 0 / 0.05);
  --shadow-focus:0 0 0 3px color-mix(in srgb,var(--color-focus-ring) 26%,transparent);
  --shadow-focus-ring:0 0 0 2px var(--color-focus-ring);
  /* Liquid Glass materials (ultra-thin, thin, regular, thick) */
  --material-ultra-thin-blur:8px;--material-ultra-thin-saturate:160%;--material-ultra-thin-tint:rgb(255 255 255 / 0.35);--material-ultra-thin-highlight:inset 0 1px 0 rgb(255 255 255 / 0.45);--material-ultra-thin-shadow:0 8px 24px rgb(0 0 0 / 0.08);
  --material-thin-blur:12px;--material-thin-saturate:170%;--material-thin-tint:rgb(255 255 255 / 0.45);--material-thin-highlight:inset 0 1px 0 rgb(255 255 255 / 0.5);--material-thin-shadow:0 10px 28px rgb(0 0 0 / 0.10);
  --material-regular-blur:20px;--material-regular-saturate:180%;--material-regular-tint:rgb(255 255 255 / 0.68);--material-regular-highlight:inset 0 1px 0 rgb(255 255 255 / 0.58);--material-regular-shadow:0 12px 32px rgb(0 0 0 / 0.12);
  --material-thick-blur:30px;--material-thick-saturate:190%;--material-thick-tint:rgb(249 249 249 / 0.84);--material-thick-highlight:inset 0 1px 0 rgb(255 255 255 / 0.62);--material-thick-shadow:0 16px 40px rgb(0 0 0 / 0.16);
}
@media (prefers-color-scheme:dark){:root{--bg:#0b0c0e;--surface:#131418;--fg:#f3f4f6;--muted:#a3a7b0;--faint:#9499a3;--line:rgba(255,255,255,.09);--line-strong:rgba(255,255,255,.22);--control-border:#8b909b;--shadow:0 1px 2px rgba(0,0,0,.4),0 12px 32px -16px rgba(0,0,0,.6);--ok:#5bd08f;--err:#ff8a80}}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"])${guard}{
  --color-background:rgb(0 0 0);--color-background-2:rgb(28 28 30);--color-background-3:rgb(44 44 46);
  --color-background-grouped:rgb(0 0 0);--color-background-grouped-2:rgb(28 28 30);--color-background-grouped-3:rgb(44 44 46);
  --color-text-label:rgb(255 255 255);--color-text-label-2:rgb(235 235 245 / 0.72);--color-text-label-3:rgb(235 235 245 / 0.65);--color-text-label-4:rgb(235 235 245 / 0.42);--color-text-label-placeholder:rgb(235 235 245 / 0.55);
  --color-fill:rgb(120 120 128 / 0.36);--color-fill-2:rgb(120 120 128 / 0.32);--color-fill-3:rgb(118 118 128 / 0.24);--color-fill-4:rgb(118 118 128 / 0.18);
  --color-border-separator:rgb(84 84 88 / 0.6);--color-border-separator-opaque:rgb(139 144 155);
  --color-scrim:rgb(0 0 0 / 0.54);
  --color-success-strong:rgb(91 208 143);--color-warning-strong:rgb(245 185 66);--color-danger-strong:rgb(255 138 128);--color-info-strong:rgb(96 165 250);
  --shadow-raised:0 1px 2px rgb(0 0 0 / 0.45),0 12px 32px -16px rgb(0 0 0 / 0.65);
  --shadow-float:0 16px 48px -12px rgb(0 0 0 / 0.72),0 2px 8px rgb(0 0 0 / 0.4);
  --material-ultra-thin-tint:rgb(28 28 30 / 0.38);--material-ultra-thin-highlight:inset 0 1px 0 rgb(255 255 255 / 0.12);--material-ultra-thin-shadow:0 8px 24px rgb(0 0 0 / 0.35);
  --material-thin-tint:rgb(28 28 30 / 0.52);--material-thin-highlight:inset 0 1px 0 rgb(255 255 255 / 0.15);--material-thin-shadow:0 10px 28px rgb(0 0 0 / 0.40);
  --material-regular-tint:rgb(30 30 32 / 0.68);--material-regular-highlight:inset 0 1px 0 rgb(255 255 255 / 0.18);--material-regular-shadow:0 12px 32px rgb(0 0 0 / 0.45);
  --material-thick-tint:rgb(28 28 30 / 0.86);--material-thick-highlight:inset 0 1px 0 rgb(255 255 255 / 0.22);--material-thick-shadow:0 16px 40px rgb(0 0 0 / 0.52);
}}
${dark}{
  --color-background:rgb(0 0 0);--color-background-2:rgb(28 28 30);--color-background-3:rgb(44 44 46);
  --color-background-grouped:rgb(0 0 0);--color-background-grouped-2:rgb(28 28 30);--color-background-grouped-3:rgb(44 44 46);
  --color-text-label:rgb(255 255 255);--color-text-label-2:rgb(235 235 245 / 0.72);--color-text-label-3:rgb(235 235 245 / 0.65);--color-text-label-4:rgb(235 235 245 / 0.42);--color-text-label-placeholder:rgb(235 235 245 / 0.55);
  --color-fill:rgb(120 120 128 / 0.36);--color-fill-2:rgb(120 120 128 / 0.32);--color-fill-3:rgb(118 118 128 / 0.24);--color-fill-4:rgb(118 118 128 / 0.18);
  --color-border-separator:rgb(84 84 88 / 0.6);--color-border-separator-opaque:rgb(139 144 155);
  --color-scrim:rgb(0 0 0 / 0.54);
  --color-success-strong:rgb(91 208 143);--color-warning-strong:rgb(245 185 66);--color-danger-strong:rgb(255 138 128);--color-info-strong:rgb(96 165 250);
  --shadow-raised:0 1px 2px rgb(0 0 0 / 0.45),0 12px 32px -16px rgb(0 0 0 / 0.65);
  --shadow-float:0 16px 48px -12px rgb(0 0 0 / 0.72),0 2px 8px rgb(0 0 0 / 0.4);
  --material-ultra-thin-tint:rgb(28 28 30 / 0.38);--material-ultra-thin-highlight:inset 0 1px 0 rgb(255 255 255 / 0.12);--material-ultra-thin-shadow:0 8px 24px rgb(0 0 0 / 0.35);
  --material-thin-tint:rgb(28 28 30 / 0.52);--material-thin-highlight:inset 0 1px 0 rgb(255 255 255 / 0.15);--material-thin-shadow:0 10px 28px rgb(0 0 0 / 0.40);
  --material-regular-tint:rgb(30 30 32 / 0.68);--material-regular-highlight:inset 0 1px 0 rgb(255 255 255 / 0.18);--material-regular-shadow:0 12px 32px rgb(0 0 0 / 0.45);
  --material-thick-tint:rgb(28 28 30 / 0.86);--material-thick-highlight:inset 0 1px 0 rgb(255 255 255 / 0.22);--material-thick-shadow:0 16px 40px rgb(0 0 0 / 0.52);
}
@media (prefers-contrast:more){
  :root{
    --color-text-label-2:rgb(28 28 32);--color-text-label-3:rgb(44 44 48);
    --color-border-separator:var(--color-border-separator-opaque);
    --color-fill:rgb(120 120 128 / 0.34);--color-fill-2:rgb(120 120 128 / 0.28);--color-fill-3:rgb(118 118 128 / 0.22);
    --material-regular-tint:var(--color-background-grouped-2);--material-thick-tint:var(--color-background-grouped-2);
  }
  @media (prefers-color-scheme:dark){:root:not([data-theme="light"])${guard}{
    --color-text-label-2:rgb(245 245 252);--color-text-label-3:rgb(228 228 238);
    --color-border-separator:var(--color-border-separator-opaque);
    --color-fill:rgb(120 120 128 / 0.56);--color-fill-2:rgb(120 120 128 / 0.48);--color-fill-3:rgb(118 118 128 / 0.38);
    --material-regular-tint:var(--color-background-grouped-2);--material-thick-tint:var(--color-background-grouped-2);
  }}
}
[data-contrast="more"]{
  --color-text-label-2:rgb(28 28 32);--color-text-label-3:rgb(44 44 48);
  --color-border-separator:var(--color-border-separator-opaque);
  --material-regular-tint:var(--color-background-grouped-2);--material-thick-tint:var(--color-background-grouped-2);
}
[data-theme="dark"][data-contrast="more"],[data-contrast="more"] [data-theme="dark"]{
  --color-text-label-2:rgb(245 245 252);--color-text-label-3:rgb(228 228 238);
  --color-border-separator:var(--color-border-separator-opaque);
  --material-regular-tint:var(--color-background-grouped-2);--material-thick-tint:var(--color-background-grouped-2);
}
}`;

// Mounted documents already own their layout and component resets.
export const TOKEN_CSS = tokenLayer().replace(/\/\*[\s\S]*?\*\//g, '');
const baseCss = (guard, dark) => String.raw`@layer tokens,layout,components,states;
${tokenLayer(guard, dark)}
@layer layout{
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%;scroll-behavior:smooth}
body{margin:0;min-height:100vh;min-height:100svh;overflow-x:clip;display:flex;flex-direction:column;font:var(--font-body);letter-spacing:var(--font-body-tracking);color:var(--color-text-label);background:var(--color-background-grouped);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
a{color:inherit}
main{flex:1 0 auto}
main:focus:not(:focus-visible){outline:none}
.app{flex:1 0 auto;min-height:100vh;min-height:100svh;display:flex;flex-direction:column}
/* Bridge emitBrandCss (--color-tint*) into --accent* for builder.js rendered pages */
[data-template]{--accent-fill:var(--color-tint);--accent-ring:var(--color-tint-ring);--accent-ink:var(--color-text-on-tint);--accent-strong:var(--color-tint-strong);--accent-soft:var(--color-tint-fill)}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
.skip{position:fixed;inset-block-start:max(var(--spacing-3),var(--spacing-safe-top));inset-inline-start:max(var(--spacing-3),var(--spacing-safe-left));background:var(--color-text-label);color:var(--color-background);padding:var(--spacing-2) var(--spacing-4);border-radius:var(--size-radius-pill);z-index:var(--layer-modal);text-decoration:none;font-weight:var(--font-weight-semibold);font-size:var(--font-subheadline-size)}
.skip:not(:focus):not(:focus-visible){position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
.wrap{width:100%;max-width:1120px;margin:0 auto;padding-inline:max(var(--spacing-4),var(--spacing-safe-left)) max(var(--spacing-4),var(--spacing-safe-right))}
@media (min-width:768px){.wrap{padding-inline:max(var(--spacing-8),var(--spacing-safe-left)) max(var(--spacing-8),var(--spacing-safe-right))}}
.center{min-height:100vh;min-height:100svh;display:grid;grid-template-columns:minmax(0,1fr);place-items:center;padding:var(--spacing-6) max(min(var(--spacing-4),4vw),var(--spacing-safe-right)) max(var(--spacing-6),var(--spacing-safe-bottom)) max(min(var(--spacing-4),4vw),var(--spacing-safe-left))}
.page{padding-block:var(--spacing-7) var(--spacing-12)}
.page h1{font:var(--font-title-1);font-weight:var(--font-weight-bold);letter-spacing:var(--font-title-1-tracking);margin:0}
.prose{max-width:680px;padding-block:var(--spacing-6) var(--spacing-20)}
.prose h1{font:var(--font-large-title);font-weight:var(--font-weight-bold);letter-spacing:var(--font-large-title-tracking);margin:0 0 var(--spacing-4)}
.prose h2{font:var(--font-title-2);font-weight:var(--font-weight-semibold);letter-spacing:var(--font-title-2-tracking);margin:var(--spacing-7) 0 var(--spacing-2)}
.prose p,.prose li{color:var(--color-text-label-2);font:var(--font-body);letter-spacing:var(--font-body-tracking);line-height:1.55}
.signin-main{display:flex;flex-direction:column;justify-content:center}
/* Scroll-edge fade + subtle brand atmosphere */
.glow{position:absolute;inset:-120px 0 auto 0;height:520px;z-index:-1;pointer-events:none;background:radial-gradient(65% 60% at 15% 15%,var(--glow-a,color-mix(in oklch,var(--color-tint) 11%,transparent)),transparent 70%),radial-gradient(45% 50% at 88% 10%,var(--glow-b,color-mix(in oklch,var(--color-tint) 6%,transparent)),transparent 70%)}
}
@layer components{
/* Translucent Liquid Glass top navigation bar */
.nav-chrome,.bar{position:sticky;top:0;z-index:var(--layer-chrome);padding-top:var(--spacing-safe-top);background:var(--material-regular-tint);-webkit-backdrop-filter:blur(var(--material-regular-blur)) saturate(var(--material-regular-saturate));backdrop-filter:blur(var(--material-regular-blur)) saturate(var(--material-regular-saturate));box-shadow:var(--material-regular-highlight),0 var(--size-hairline) 0 var(--color-border-separator)}
@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){.nav-chrome,.bar{background:var(--color-background-grouped-2)}}
@media (prefers-reduced-transparency:reduce){.nav-chrome,.bar{background:var(--color-background-grouped-2);-webkit-backdrop-filter:none;backdrop-filter:none}}
.nav,.bar .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;min-height:64px;padding-block:var(--spacing-2);gap:var(--spacing-2) var(--spacing-4)}
.nav-links{display:flex;flex-wrap:wrap;align-items:center;gap:var(--spacing-2)}
.nav .brand{max-inline-size:100%;overflow-wrap:anywhere}
.nav>*,.nav-links>*,.who,.foot .wrap>*,.foot nav>*{min-inline-size:0;max-inline-size:100%;overflow-wrap:anywhere}
.nav .brand>span:not(.mark){min-inline-size:0}
.nav-links .navlink{text-align:center}
@media(min-width:22.01em){html{scroll-padding-block-start:calc(64px + var(--spacing-safe-top) + var(--spacing-4))}}
.bar-inline{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--spacing-3);margin-bottom:var(--spacing-4)}
.brand{display:inline-flex;align-items:center;gap:var(--spacing-3);font:var(--font-headline);font-family:var(--font-family-wordmark,var(--font-family-display));font-size:1.225rem;font-weight:var(--font-wordmark-weight,700);letter-spacing:var(--font-wordmark-tracking,var(--font-headline-tracking));font-style:var(--font-wordmark-style,normal);text-decoration:none;min-height:var(--size-target-min)}
.mark{display:inline-grid;place-items:center;width:30px;height:30px;border-radius:var(--size-radius-sm);background:var(--color-tint);color:var(--color-text-on-tint);font-size:var(--font-footnote-size);font-weight:var(--font-weight-bold);letter-spacing:0;flex:none;box-shadow:inset 0 var(--size-hairline) 0 rgb(255 255 255 / 0.25)}
.mark.mark-svg{background:none;color:inherit;display:block;border-radius:0;font-size:0;box-shadow:none}
.mk{display:block;width:100%;height:100%}
.mk-t{fill:var(--color-tint)}
.mk-g{color:var(--color-text-on-tint)}
.navlink{display:inline-flex;align-items:center;justify-content:center;min-height:var(--size-target-min);font:var(--font-subheadline);font-weight:var(--font-weight-medium);color:var(--color-text-label);text-decoration:none;padding:0 var(--spacing-4);border-radius:var(--size-radius-pill);background:var(--color-fill-3);transition:background var(--motion-spring-stiff),transform var(--motion-spring-stiff)}
.who{display:flex;flex-wrap:wrap;align-items:center;gap:var(--spacing-2) var(--spacing-4);font:var(--font-footnote);color:var(--color-text-label-2)}
.who a{display:inline-flex;align-items:center;min-height:var(--size-target-min);color:var(--color-tint-strong,var(--color-tint));text-decoration:none;font-weight:var(--font-weight-medium)}
.back-link{display:inline-flex;align-items:center;min-height:var(--size-target-min);margin-bottom:var(--spacing-2);font:var(--font-subheadline);font-weight:var(--font-weight-medium);color:var(--color-tint-strong,var(--color-tint));text-decoration:none}
/* Badges, eyebrows, attribution */
.pill{display:inline-flex;align-items:center;gap:var(--spacing-1);font:var(--font-caption-1);font-weight:var(--font-weight-semibold);letter-spacing:var(--font-caption-1-tracking);padding:var(--spacing-1) var(--spacing-2);border-radius:var(--size-radius-pill);background:var(--color-tint-fill);color:var(--color-tint-strong,var(--color-tint))}
.pill-ok,.pill-success{background:color-mix(in srgb,var(--color-success-strong) 14%,transparent);color:var(--color-success-strong)}
.pill-warning{background:color-mix(in srgb,var(--color-warning-strong) 14%,transparent);color:var(--color-warning-strong)}
.pill-danger,.pill-err{background:color-mix(in srgb,var(--color-danger-strong) 14%,transparent);color:var(--color-danger-strong)}
.eyebrow{display:inline-flex;align-items:center;gap:var(--spacing-2);margin:0 0 var(--spacing-5);padding:var(--spacing-1) var(--spacing-3);border-radius:var(--size-radius-pill);background:var(--material-thin-tint);-webkit-backdrop-filter:blur(var(--material-thin-blur)) saturate(var(--material-thin-saturate));backdrop-filter:blur(var(--material-thin-blur)) saturate(var(--material-thin-saturate));box-shadow:var(--material-thin-highlight),0 0 0 var(--size-hairline) var(--color-border-separator),var(--shadow-raised);font:var(--font-footnote);font-weight:var(--font-weight-medium);letter-spacing:var(--font-footnote-tracking);color:var(--color-text-label-2)}
.dot{position:relative;width:8px;height:8px;border-radius:var(--size-radius-pill);background:var(--color-tint-strong,var(--color-tint));flex:none}
.dot::after{content:"";position:absolute;inset:-4px;border-radius:var(--size-radius-pill);background:var(--color-tint-fill);opacity:.9;pointer-events:none}
@media (prefers-reduced-motion:no-preference){.dot::after{animation:pulse 2.4s ease-in-out infinite}@keyframes pulse{0%,100%{transform:scale(1);opacity:.9}50%{transform:scale(1.55);opacity:0}}}
.num{display:inline-grid;place-items:center;width:30px;height:30px;border-radius:var(--size-radius-sm);background:var(--color-tint-fill);color:var(--color-text-label);font:var(--font-footnote);font-weight:var(--font-weight-bold);margin-bottom:var(--spacing-4)}
.src{display:inline-flex;align-items:center;font:var(--font-caption-1);font-weight:var(--font-weight-medium);padding:2px var(--spacing-2);border-radius:var(--size-radius-xs);background:var(--color-tint-fill);color:var(--color-tint-strong,var(--color-tint))}
.attrib{display:block;margin-top:var(--spacing-1);font:var(--font-caption-1);letter-spacing:var(--font-caption-1-tracking);color:var(--color-text-label-3)}
.attrib a{color:inherit;text-underline-offset:3px}
.gp-badge{display:inline-flex;align-items:center;gap:var(--spacing-1);color:var(--color-text-label-2)}
.gp-badge .gp-mark{flex:none;color:var(--color-text-label-2);width:14px;height:14px}
.gp-badge a{min-height:var(--size-target-floor);display:inline-flex;align-items:center;text-decoration:underline;color:var(--color-text-label)}
/* Hero */
.wrap,.brand,.hero,.points,.signup,.consent-text,.cmp-card{min-inline-size:0;overflow-wrap:anywhere}
.hero>*,.signup>*,.points>*{min-inline-size:0}
.hero .btn,.signup .btn{max-inline-size:100%;white-space:normal;text-align:center}
.hero{position:relative;padding:var(--spacing-8) 0 var(--spacing-7);display:grid;gap:var(--spacing-8);align-items:center}
@media (min-width:960px){.hero{grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr);gap:var(--spacing-12);padding:var(--spacing-20) 0 var(--spacing-12)}}
.hero.solo{grid-template-columns:minmax(0,1fr);max-width:720px;padding-top:var(--spacing-12)}
@media (min-width:960px){.hero.solo{padding-top:var(--spacing-20)}}
.hero.signin-hero,.hero.signin-hero.solo{max-width:640px;margin-inline:auto;padding:var(--spacing-12) 0;text-align:center}
.signin-hero .lede{margin-inline:auto}
.signin-hero .signup{margin-inline:auto;text-align:start}
.signin{margin:var(--spacing-5) 0 0}
.signin a{color:var(--color-tint-strong,var(--color-tint));text-decoration:underline;text-underline-offset:3px;display:inline-flex;align-items:center;min-height:var(--size-target-min);padding:0 var(--spacing-2);font-weight:var(--font-weight-medium)}
h1{margin:0;font-family:var(--font-family-display);font-size:clamp(2.125rem,1.4rem + 3.4vw,3.75rem);line-height:1.08;letter-spacing:-0.028em;font-weight:var(--font-weight-bold);text-wrap:balance}
h2{margin:0;font:var(--font-title-2);font-weight:var(--font-weight-semibold);letter-spacing:var(--font-title-2-tracking)}
h3{margin:0;font:var(--font-headline);letter-spacing:var(--font-headline-tracking)}
h2,h3,.hubcard b,.grouped-copy b{text-wrap:balance;overflow-wrap:anywhere}
.point p,.hubcard span span,.grouped-detail,.prose p{text-wrap:pretty}
.lede{margin:var(--spacing-4) 0 0;max-width:38em;font-family:var(--font-family-text);font-size:clamp(1.0625rem,1rem + .25vw,1.25rem);line-height:1.45;letter-spacing:-0.004em;color:var(--color-text-label-2);text-wrap:pretty}
.sub{margin:var(--spacing-1) 0 0;color:var(--color-text-label-2);font:var(--font-subheadline);letter-spacing:var(--font-subheadline-tracking)}
.nil{color:var(--color-text-label-3)}
.muted{color:var(--color-text-label-2)}
/* Forms & fields (iOS inset rounded inputs, 44px touch targets) */
.signup{margin:var(--spacing-6) 0 var(--spacing-12);max-width:520px}
.hero .hero-ctas{margin-block-end:0}
.hero-ctas{display:flex;flex-wrap:wrap;gap:var(--spacing-3);align-items:center}
.field{display:flex;gap:var(--spacing-2);padding:var(--spacing-1);border-radius:var(--size-radius-pill);background:var(--color-background-grouped-2);box-shadow:0 0 0 var(--size-hairline) var(--color-border-separator-opaque),var(--shadow-raised);transition:box-shadow var(--motion-spring-stiff)}
.field input{flex:1;min-width:0;border:0;background:transparent;color:var(--color-text-label);font:var(--font-body);letter-spacing:var(--font-body-tracking);padding:var(--spacing-2) var(--spacing-4);border-radius:var(--size-radius-pill);min-height:var(--size-target-min)}
.field input::placeholder{color:var(--color-text-label-placeholder)}
.lf{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--spacing-3)}
.lf-row label,.control label{display:block;margin:0 var(--spacing-1) var(--spacing-1);font:var(--font-footnote);font-weight:var(--font-weight-semibold);letter-spacing:var(--font-footnote-tracking);color:var(--color-text-label-2)}
.lf-row input,.lf-row select,.lf-row textarea,.control input,.control select,.control textarea{width:100%;min-height:var(--size-target-min);padding:var(--spacing-2) var(--spacing-4);border-radius:var(--size-radius-md);background:var(--color-background-grouped-2);border:var(--size-hairline) solid var(--color-border-separator-opaque);color:var(--color-text-label);font:var(--font-body);letter-spacing:var(--font-body-tracking);box-shadow:inset 0 1px 0 rgb(0 0 0 / 0.02);transition:border-color var(--motion-spring-stiff),box-shadow var(--motion-spring-stiff)}
.lf-row input::placeholder,.lf-row textarea::placeholder,.control input::placeholder{color:var(--color-text-label-placeholder)}
.lf-row [aria-invalid=true],.control [aria-invalid=true]{border-color:var(--color-danger-strong)}
.field-hint{display:block;margin:var(--spacing-1) var(--spacing-1) 0;font:var(--font-footnote);color:var(--color-text-label-3)}
.consent{display:flex;gap:var(--spacing-3);align-items:flex-start;margin:var(--spacing-3) var(--spacing-1) 0;font:var(--font-footnote);line-height:1.45;color:var(--color-text-label-2)}
.consent input{margin:0;width:24px;height:24px;min-width:24px;min-height:24px;accent-color:var(--color-tint-strong,var(--color-tint));flex:none;cursor:pointer}
.consent-text{padding-top:2px}
.consent-text label{cursor:pointer}
.consent a{color:var(--color-text-label);text-underline-offset:3px}
.lf .consent{margin-top:0}
.lf>.btn{width:100%}
.field .btn{width:auto;flex:none}
@media (max-width:520px){.field{flex-direction:column;border-radius:var(--size-radius-xl);padding:var(--spacing-2)}.field .btn{width:100%}}
/* Keep the consent and result legible alongside the field, even when the
   signup action stacks below it. Leave space for focus at the screen edge. */
#lead :is(.consent,.status){font-size:var(--font-subheadline-size);line-height:1.4}
#lead,#lead>.status{scroll-margin-block-end:var(--spacing-4)}
#lead.lf>#ts{margin-block-start:0}
#lead.lf>.status{margin-block-start:0}
#lead .field input{scroll-margin-block:var(--spacing-3)}
#lead fieldset.lf{margin:0;padding:var(--spacing-3);border:var(--size-hairline) solid var(--color-border-separator);border-radius:var(--size-radius-lg);gap:var(--spacing-2)}
#lead fieldset.lf legend{max-inline-size:100%;padding-inline:var(--spacing-1);font:var(--font-subheadline);font-weight:var(--font-weight-semibold)}
#lead fieldset.lf .sub{margin:0}
#lead fieldset.lf .consent{align-items:center}
#lead fieldset.lf .consent-text{flex:1;padding:0}
#lead fieldset.lf label{display:flex;align-items:center;min-block-size:var(--size-target-min)}
#ts{margin-top:var(--spacing-3)}
.status{min-height:1.5rem;margin:var(--spacing-3) var(--spacing-1) 0;font:var(--font-footnote);font-weight:var(--font-weight-medium)}
.status.ok{color:var(--color-success-strong)}
.status.err{color:var(--color-danger-strong)}
/* Capsule buttons (minimum 44x44px touch targets) */
.btn{appearance:none;border:1px solid var(--accent-ring,var(--color-tint-ring,transparent));cursor:pointer;font:var(--font-callout);font-weight:var(--font-weight-semibold);letter-spacing:var(--font-callout-tracking);padding:var(--spacing-2) var(--spacing-5);border-radius:var(--size-radius-pill);background:var(--accent-fill,var(--color-tint));color:var(--color-text-on-tint);white-space:nowrap;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:var(--spacing-2);min-height:var(--size-target-min);transition:transform var(--motion-spring-stiff),filter var(--motion-fade)}
.btn.ghost{background:var(--color-fill-3);color:var(--color-tint-strong,var(--color-tint));border-color:transparent}
.btn.borderless{background:transparent;color:var(--color-tint-strong,var(--color-tint));border-color:transparent;padding-inline:var(--spacing-3)}
.btn.glass{background:var(--material-thin-tint);color:var(--color-text-label);border-color:var(--color-border-separator);-webkit-backdrop-filter:blur(var(--material-thin-blur)) saturate(var(--material-thin-saturate));backdrop-filter:blur(var(--material-thin-blur)) saturate(var(--material-thin-saturate));box-shadow:var(--material-thin-highlight),var(--material-thin-shadow)}
.btn.glass-prominent{background:var(--accent-fill,var(--color-tint));color:var(--color-text-on-tint);border-color:var(--accent-ring,var(--color-tint-ring,transparent));box-shadow:var(--material-thin-highlight),var(--shadow-raised)}
.btn.destructive{background:color-mix(in srgb,var(--color-danger-strong) 14%,transparent);color:var(--color-danger-strong);border-color:transparent}
.btn[data-size="small"]{min-height:var(--size-target-min);padding:var(--spacing-1) var(--spacing-3);font:var(--font-footnote);font-weight:var(--font-weight-semibold)}
.btn[data-size="medium"]{min-height:var(--size-target-min);padding:var(--spacing-2) var(--spacing-4);font:var(--font-subheadline);font-weight:var(--font-weight-semibold)}
.btn.ok{background:var(--color-success-strong);border-color:transparent;color:rgb(255 255 255)}
.btn .spin{width:16px;height:16px;border:2px solid color-mix(in srgb,currentColor 30%,transparent);border-top-color:currentColor;border-radius:var(--size-radius-pill);animation:spin .7s linear infinite;flex:none}
@keyframes spin{to{transform:rotate(360deg)}}
/* Segmented control */
[data-bn="segmented"],fieldset[role="radiogroup"]{display:inline-flex;align-items:center;gap:2px;margin:0;padding:3px;border:0;min-height:var(--size-target-min);border-radius:var(--size-radius-pill);background:var(--color-fill-3)}
[data-bn="segmented"] label,fieldset[role="radiogroup"] label{position:relative;display:inline-flex;align-items:center;justify-content:center;min-height:calc(var(--size-target-min) - 6px);padding:var(--spacing-1) var(--spacing-4);border-radius:var(--size-radius-pill);font:var(--font-footnote);font-weight:var(--font-weight-semibold);color:var(--color-text-label-2);cursor:pointer;transition:background var(--motion-spring-stiff),color var(--motion-fade),box-shadow var(--motion-spring-stiff)}
[data-bn="segmented"] input[type="radio"],fieldset[role="radiogroup"] input[type="radio"]{position:absolute;appearance:none;width:1px;height:1px;opacity:0;margin:0}
[data-bn="segmented"] label:has(input:checked),fieldset[role="radiogroup"] label:has(input:checked),[data-bn="segmented"] [data-selected="true"]{background:var(--color-background-grouped-2);color:var(--color-text-label);box-shadow:0 1px 4px rgb(0 0 0 / 0.12)}
/* Cards, panels, grouped surfaces */
.visual{position:relative;display:none}
@media (min-width:960px){.visual{display:block}}
.panel{border-radius:var(--size-radius-2xl);padding:var(--spacing-5) var(--spacing-5) var(--spacing-6);background:var(--color-background-grouped-2);box-shadow:0 0 0 var(--size-hairline) var(--color-border-separator),var(--shadow-float)}
.panel-head{display:flex;align-items:center;gap:var(--spacing-2);padding:2px 2px var(--spacing-4)}
.panel-head small{margin-inline-start:auto;font:var(--font-caption-1);font-weight:var(--font-weight-medium);color:var(--color-text-label-3);letter-spacing:var(--font-caption-1-tracking)}
.panel-head i{width:10px;height:10px;border-radius:var(--size-radius-pill);background:var(--color-fill)}
.points{display:grid;gap:var(--spacing-4);padding:var(--spacing-2) 0 var(--spacing-8)}
@media (min-width:768px){.points{grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}}
.point{padding:var(--spacing-6);border-radius:var(--size-radius-xl);background:var(--color-background-grouped-2);box-shadow:0 0 0 var(--size-hairline) var(--color-border-separator),var(--shadow-raised);transition:transform var(--motion-spring-stiff),box-shadow var(--motion-spring-stiff)}
.point h2,.point h3{margin:0 0 var(--spacing-2);font:var(--font-headline);letter-spacing:var(--font-headline-tracking)}
.point p{margin:0;color:var(--color-text-label-2);font:var(--font-subheadline);line-height:1.5}
.point ul{margin:var(--spacing-3) 0;padding-inline-start:var(--spacing-5);color:var(--color-text-label-2);font:var(--font-subheadline)}
.point footer{margin-top:var(--spacing-4);font:var(--font-footnote)}
.point :is(h2,h3,p),.hubcard,.hubcard>span,.grouped-copy,.stat,.panel-head>*{min-inline-size:0;overflow-wrap:anywhere}
.point>.num{min-inline-size:1.875rem;min-block-size:1.875rem;width:auto;padding-inline:var(--spacing-2)}
@media(max-width:55.99rem){
  .points:has(>.point>.num){grid-template-columns:minmax(0,1fr);gap:var(--spacing-3)}
}
@media(min-width:22rem) and (max-width:55.99rem){
  .point:has(>.num+h2){display:grid;grid-template-columns:auto minmax(0,1fr);column-gap:var(--spacing-3);align-content:start;padding-block:var(--spacing-5)}
  .point>.num:has(+h2){grid-row:1/3;margin:0}
  .point>.num+h2{align-self:center;min-block-size:1.875rem;margin:0;display:flex;align-items:center}
  .point>.num+h2+p{grid-column:2;margin-block-start:var(--spacing-1)}
}
.card{width:100%;min-width:0;max-width:420px;overflow-wrap:anywhere;padding:min(var(--spacing-8),9vw) min(var(--spacing-7),6vw) min(var(--spacing-7),8vw);border-radius:var(--size-radius-3xl);background:var(--color-background-grouped-2);box-shadow:0 0 0 var(--size-hairline) var(--color-border-separator),var(--shadow-float);text-align:center}
.card .mark{width:max(48px,1.75rem);height:max(48px,1.75rem);border-radius:var(--size-radius-lg);font-size:var(--font-title-3-size);margin:0 auto var(--spacing-5)}
.card h1{font:var(--font-title-2);font-weight:var(--font-weight-bold);letter-spacing:var(--font-title-2-tracking)}
.card p{color:var(--color-text-label-2);margin:var(--spacing-2) 0 0;font:var(--font-subheadline);line-height:1.5}
.card .btn{width:100%;min-width:0;white-space:normal;line-height:1.25;padding-inline:min(var(--spacing-5),4vw);margin-top:var(--spacing-6)}
.card .meta{display:flex;align-items:center;justify-content:center;gap:var(--spacing-1);margin-top:var(--spacing-4);font:var(--font-caption-1);color:var(--color-text-label-3)}
.card .lf{margin-block:min(var(--spacing-6),6vw)}
.card .lf .btn{margin-top:var(--spacing-1)}
.card .back{gap:var(--spacing-2);padding-inline:0}
.card .back svg{flex:none;width:1em;height:1em}
.card .lf-row input{min-width:0;padding-inline:min(var(--spacing-4),4vw)}
.back{display:inline-flex;align-items:center;justify-content:center;min-height:var(--size-target-min);margin-top:var(--spacing-3);padding:0 var(--spacing-3);font:var(--font-subheadline);font-weight:var(--font-weight-medium);color:var(--color-tint-strong,var(--color-tint));text-decoration:none;border-radius:var(--size-radius-pill)}
.card.widget{max-width:200px;padding:var(--spacing-4);border-radius:var(--size-radius-2xl);text-align:start}
/* Inset grouped lists (0.5px hairlines) */
.grouped-list{display:grid;gap:var(--spacing-2)}
.grouped-heading{margin:var(--spacing-4) var(--spacing-4) 0;font:var(--font-footnote);font-weight:var(--font-weight-semibold);letter-spacing:.03em;text-transform:uppercase;color:var(--color-text-label-2)}
.grouped-footer{margin:0 var(--spacing-4);font:var(--font-caption-1);color:var(--color-text-label-3)}
.grouped-list ul{list-style:none;margin:0;padding:0;background:var(--color-background-grouped-2)}
.grouped-list.inset ul{border-radius:var(--size-radius-xl);overflow:hidden;box-shadow:0 0 0 var(--size-hairline) var(--color-border-separator),var(--shadow-raised)}
.grouped-row{position:relative;display:flex;align-items:center;gap:var(--spacing-3);min-height:52px;padding:var(--spacing-3) var(--spacing-4);background:var(--color-background-grouped-2)}
.grouped-row:not(:last-child)::after{content:"";position:absolute;inset-block-end:0;inset-inline-start:var(--spacing-4);inset-inline-end:0;height:var(--size-hairline);background:var(--color-border-separator)}
.grouped-link{display:flex;align-items:center;gap:var(--spacing-3);width:100%;min-height:var(--size-target-min);text-decoration:none;color:inherit}
.grouped-row .ic{display:grid;place-items:center;width:36px;height:36px;border-radius:var(--size-radius-md);background:var(--color-tint-fill);color:var(--color-tint-strong,var(--color-tint));flex:none}
.grouped-copy{flex:1;min-width:0}
.grouped-copy b{display:block;font:var(--font-body);font-weight:var(--font-weight-semibold);letter-spacing:var(--font-body-tracking)}
.grouped-detail{display:block;font:var(--font-footnote);color:var(--color-text-label-2)}
.grouped-row .tick{margin-inline-start:auto;color:var(--color-success-strong)}
.grouped-row[data-swipe="true"]{box-shadow:inset -72px 0 0 var(--color-tint)}
.grouped-disclosure{padding:var(--spacing-3) 0;border-bottom:var(--size-hairline) solid var(--color-border-separator)}
.grouped-disclosure:last-child{border-bottom:0}
.grouped-disclosure summary{cursor:pointer;min-height:var(--size-target-min);display:flex;align-items:center;font:var(--font-headline)}
.grouped-disclosure p{margin:var(--spacing-2) 0 0;color:var(--color-text-label-2);font:var(--font-subheadline)}
/* Stat grid */
.stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--spacing-3);margin:var(--spacing-6) 0}
@media (min-width:768px){.stats{grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:var(--spacing-4)}}
.stat{padding:var(--spacing-4);border-radius:var(--size-radius-xl);background:var(--color-background-grouped-2);box-shadow:0 0 0 var(--size-hairline) var(--color-border-separator),var(--shadow-raised)}
.stat dt{font:var(--font-footnote);color:var(--color-text-label-2)}
.stat dd{margin:var(--spacing-1) 0 0;font:var(--font-title-2);font-weight:var(--font-weight-bold);letter-spacing:var(--font-title-2-tracking);font-variant-numeric:tabular-nums}
.stat .stat-detail{margin-top:2px;font:var(--font-caption-1);font-weight:var(--font-weight-regular);color:var(--color-text-label-3)}
/* Chips, search & table */
.tools{display:flex;flex-wrap:wrap;gap:var(--spacing-3);align-items:center;justify-content:space-between;margin-bottom:var(--spacing-4)}
.chips{display:flex;flex-wrap:wrap;gap:var(--spacing-2)}
.chip{display:inline-flex;align-items:center;min-height:var(--size-target-min);font:var(--font-subheadline);font-weight:var(--font-weight-medium);padding:0 var(--spacing-4);border-radius:var(--size-radius-pill);box-shadow:0 0 0 var(--size-hairline) var(--color-border-separator-opaque);text-decoration:none;color:var(--color-text-label-2);background:var(--color-background-grouped-2);transition:background var(--motion-spring-stiff),color var(--motion-fade)}
.chip[aria-current=page]{background:var(--color-tint);color:var(--color-text-on-tint);box-shadow:none}
.tools search{flex:1 1 280px;max-width:480px}
.search{display:flex;flex-wrap:wrap;gap:var(--spacing-2);align-items:center}
.search input{font:var(--font-body);padding:var(--spacing-2) var(--spacing-3);border-radius:var(--size-radius-pill);border:var(--size-hairline) solid var(--color-border-separator-opaque);background:var(--color-background-grouped-2);color:var(--color-text-label);flex:1 1 160px;min-width:0;min-height:var(--size-target-min)}
.search .btn{padding:var(--spacing-2) var(--spacing-4);min-height:var(--size-target-min);font:var(--font-subheadline);font-weight:var(--font-weight-semibold)}
.table{width:100%;border-collapse:separate;border-spacing:0;background:var(--color-background-grouped-2);box-shadow:0 0 0 var(--size-hairline) var(--color-border-separator);border-radius:var(--size-radius-xl);overflow:hidden;font:var(--font-subheadline)}
.table th{text-align:start;font:var(--font-footnote);font-weight:var(--font-weight-semibold);color:var(--color-text-label-2);padding:var(--spacing-3) var(--spacing-4);border-bottom:var(--size-hairline) solid var(--color-border-separator);background:var(--color-background-grouped-3)}
.table td{padding:var(--spacing-3) var(--spacing-4);border-bottom:var(--size-hairline) solid var(--color-border-separator);vertical-align:top}
.table tr:last-child td{border-bottom:0}
.table time{color:var(--color-text-label-2);font-variant-numeric:tabular-nums;white-space:nowrap}
.scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;border-radius:var(--size-radius-xl)}
.empty{padding:var(--spacing-12) var(--spacing-4);text-align:center;color:var(--color-text-label-2)}
.table td[data-label]:empty{display:none}
@media (max-width:639px){
.scroll{overflow:visible}
.table{background:transparent;box-shadow:none;border-radius:0}
.table thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.table,.table tbody,.table tr,.table td{display:block}
.table tr{margin-bottom:var(--spacing-3);padding:var(--spacing-4);border-radius:var(--size-radius-xl);background:var(--color-background-grouped-2);box-shadow:0 0 0 var(--size-hairline) var(--color-border-separator),var(--shadow-raised)}
.table td{padding:var(--spacing-1) 0;border:0}
.table td::before{content:attr(data-label);display:block;font:var(--font-caption-1);color:var(--color-text-label-3);margin-bottom:1px}
.table td:first-child{font-weight:var(--font-weight-semibold);word-break:break-word}
.table td:first-child::before{content:none}
.table td.empty{padding:var(--spacing-7) var(--spacing-4)}.table td.empty::before{content:none}
.table tr:has(td.empty){text-align:center}
}
/* Hub shortcut cards */
.hub{display:grid;gap:var(--spacing-3);margin-top:0}
@media (min-width:768px){.hub{grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--spacing-4)}}
.hub-h{margin:var(--spacing-7) 0 var(--spacing-3);font:var(--font-footnote);font-weight:var(--font-weight-semibold);letter-spacing:.04em;text-transform:uppercase;color:var(--color-text-label-2)}
.hubcard{display:flex;align-items:center;gap:var(--spacing-4);padding:var(--spacing-4) var(--spacing-5);border-radius:var(--size-radius-xl);background:var(--color-background-grouped-2);box-shadow:0 0 0 var(--size-hairline) var(--color-border-separator),var(--shadow-raised);text-decoration:none;min-height:var(--size-target-min);transition:transform var(--motion-spring-stiff),box-shadow var(--motion-spring-stiff)}
.hubcard .ic{display:grid;place-items:center;width:40px;height:40px;border-radius:var(--size-radius-md);background:var(--color-tint-fill);color:var(--color-tint-strong,var(--color-tint));flex:none}
.hubcard b{display:block;font:var(--font-headline);letter-spacing:var(--font-headline-tracking)}
.hubcard span span{display:block;margin-block-start:var(--spacing-1);font:var(--font-footnote);color:var(--color-text-label-2)}
.hubcard .go{margin-inline-start:auto;color:var(--color-text-label-3)}
@media(max-width:28rem){
  .hubcard{padding-inline:var(--spacing-4);gap:var(--spacing-3)}
  .stats{grid-template-columns:repeat(auto-fit,minmax(min(100%,9rem),1fr))}
}
/* Inline alert / confirmation banner */
.joined{display:flex;gap:var(--spacing-3);align-items:center;margin-top:var(--spacing-7);padding:var(--spacing-4) var(--spacing-5);border-radius:var(--size-radius-xl);background:var(--color-background-grouped-2);box-shadow:0 0 0 var(--size-hairline) var(--color-border-separator),var(--shadow-raised);max-width:520px}
.joined svg{flex:none;color:var(--color-success-strong)}
.alert-ok svg,.alert-success svg{color:var(--color-success-strong)}
.alert-danger svg,.alert-err svg{color:var(--color-danger-strong)}
.alert-warning svg{color:var(--color-warning-strong)}
.alert-actions,.sheet-actions{display:flex;flex-wrap:wrap;gap:var(--spacing-2);margin-top:var(--spacing-4)}
/* Native iOS alert dialog & bottom sheet */
.bn-alert-dialog{width:min(320px,calc(100vw - var(--spacing-8)));border:0;padding:var(--spacing-4);border-radius:var(--size-radius-alert);background:var(--material-thick-tint);-webkit-backdrop-filter:blur(var(--material-thick-blur)) saturate(var(--material-thick-saturate));backdrop-filter:blur(var(--material-thick-blur)) saturate(var(--material-thick-saturate));box-shadow:var(--material-thick-highlight),var(--material-thick-shadow);color:var(--color-text-label);text-align:center;transition:opacity var(--motion-fade),transform var(--motion-spring)}
.bn-alert-dialog h2{font:var(--font-headline);margin:0 0 var(--spacing-1)}
.bn-alert-dialog p{margin:0;font:var(--font-footnote);color:var(--color-text-label-2)}
.bn-alert-dialog .alert-actions{flex-direction:column}
.bn-alert-dialog .alert-actions .btn{width:100%}
.bn-sheet{margin:auto auto 0;width:min(100%,560px);max-height:90svh;border:0;padding:var(--spacing-3) var(--spacing-5) max(var(--spacing-5),var(--spacing-safe-bottom));border-radius:var(--size-radius-sheet) var(--size-radius-sheet) 0 0;background:var(--material-thick-tint);-webkit-backdrop-filter:blur(var(--material-thick-blur)) saturate(var(--material-thick-saturate));backdrop-filter:blur(var(--material-thick-blur)) saturate(var(--material-thick-saturate));box-shadow:var(--material-thick-highlight),var(--material-thick-shadow);color:var(--color-text-label);transition:transform var(--motion-spring),opacity var(--motion-fade)}
.bn-sheet::backdrop,.bn-alert-dialog::backdrop{background:var(--color-scrim);-webkit-backdrop-filter:blur(var(--material-ultra-thin-blur));backdrop-filter:blur(var(--material-ultra-thin-blur))}
.sheet-grabber{width:60px;height:4px;border-radius:var(--size-radius-pill);background:var(--color-fill);margin:0 auto var(--spacing-4)}
.bn-sheet[data-present="inline"],.bn-alert-dialog[data-present="inline"]{position:static;display:block;margin:0}
@starting-style{.bn-sheet[open]{transform:translateY(24px);opacity:0}.bn-alert-dialog[open]{transform:scale(.95);opacity:0}}
/* Consent banner */
.consent-banner{padding-block:var(--spacing-4)}
/* Keep the full form reachable when the heading, navigation and labels wrap. */
@media(max-width:22em){
  .nav-chrome,.bar{position:relative}
  .wrap .point{padding-inline:min(5vw,var(--spacing-6))}
  .wrap .btn{padding-inline:min(5vw,var(--spacing-5))}
  .signup .consent{margin-inline:0;gap:min(3vw,var(--spacing-3))}
}
/* Footer */
.foot{border-top:var(--size-hairline) solid var(--color-border-separator);background:var(--color-background-grouped);padding:var(--spacing-6) 0 max(var(--spacing-8),var(--spacing-safe-bottom));font:var(--font-footnote);color:var(--color-text-label-3)}
.foot .wrap{display:flex;flex-wrap:wrap;gap:var(--spacing-3) var(--spacing-6);justify-content:space-between;align-items:center}
.foot nav{display:flex;flex-wrap:wrap;align-items:center;gap:0 var(--spacing-5)}
.foot a{display:inline-flex;align-items:center;min-height:var(--size-target-floor);color:var(--color-text-label-2);text-decoration:underline;text-decoration-color:var(--color-border-separator);text-underline-offset:3px}
/* The public footer keeps the theme control separate from the wrapping links. */
.foot[data-variant="public"]{padding-block:var(--spacing-3) max(var(--spacing-4),var(--spacing-safe-bottom))}
.foot[data-variant="public"]>.wrap{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--spacing-2)}
[data-bn-footer-identity]{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:var(--spacing-2);color:var(--color-text-label-2)}
[data-bn-footer-identity]>span{min-inline-size:0;overflow-wrap:anywhere}
.foot[data-variant="public"] nav{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 var(--spacing-3)}
[data-bn-footer-legal]{display:flex;flex-wrap:wrap;gap:0 var(--spacing-3)}
.foot[data-variant="public"] nav>a{justify-self:end}
[data-bn-footer-privacy]{grid-column:1/-1;display:grid;grid-template-columns:minmax(0,1fr) fit-content(40%);align-items:start;
  gap:0 var(--spacing-3);border-block-start:var(--size-hairline) solid var(--color-border-separator)}
[data-bn-footer-privacy]:empty{display:none}
[data-bn-footer-privacy]>span{grid-column:1/-1}
.foot[data-variant="public"] nav a{min-inline-size:max(44px,var(--size-target-min));min-block-size:var(--size-target-min);overflow-wrap:anywhere}
@media (min-width:48rem){
  [data-bn-footer-privacy]{display:flex;flex-wrap:wrap;align-items:center;column-gap:var(--spacing-6)}
  [data-bn-footer-privacy]>span{margin-inline-start:auto}
}
.todo{display:inline-block;margin-top:var(--spacing-7);font:var(--font-caption-1);font-family:var(--font-family-mono);color:var(--color-text-label-3);border:1px dashed var(--color-border-separator-opaque);border-radius:var(--size-radius-sm);padding:var(--spacing-2) var(--spacing-3)}
/* Owner login / first-time setup */
.card.auth{max-width:28rem;padding:2.75rem var(--spacing-7) var(--spacing-7);text-align:center}
@media (min-width:768px){.card.auth{padding:3.25rem var(--spacing-8) 2.25rem}}
.card.auth .mark{display:grid;width:52px;height:52px;border-radius:var(--size-radius-lg);font-size:var(--font-title-2-size);margin:0 auto var(--spacing-6);box-shadow:0 0 0 6px var(--color-tint-fill)}
.card.auth .mark.mark-svg{border-radius:var(--size-radius-lg)}
.card.auth .eyebrow{display:block;width:max-content;margin:0 auto var(--spacing-3);padding:0;border:0;background:transparent;-webkit-backdrop-filter:none;backdrop-filter:none;box-shadow:none;font:var(--font-caption-2);font-weight:var(--font-weight-semibold);letter-spacing:.12em;text-transform:uppercase;color:var(--color-text-label-2)}
.card.auth h1{font:var(--font-title-1);font-weight:var(--font-weight-bold);letter-spacing:var(--font-title-1-tracking);margin:0}
@media (min-width:768px){.card.auth h1{font-size:1.875rem}}
.card.auth .lead{color:var(--color-text-label-2);margin:var(--spacing-3) 0 0;font:var(--font-body);line-height:1.45}
.auth-form,.setup-form{position:relative;display:grid;gap:var(--spacing-4);margin-top:var(--spacing-7);text-align:start}
.card.auth .btn{width:100%;margin-top:0;min-height:50px;border-radius:var(--size-radius-pill);font:var(--font-headline);white-space:nowrap;transition:transform var(--motion-spring-stiff),filter var(--motion-fade),background-color var(--motion-fade),opacity var(--motion-fade)}
.webauthn-fill{position:absolute;width:1px;height:1px;opacity:0;border:0;padding:0;margin:0;overflow:hidden}
.card.auth .status{min-height:1.375rem;margin:var(--spacing-1) 0 0;text-align:center}
#passkey-login #auth-status{min-height:3lh}
.card.auth .noscript-note{margin:var(--spacing-3) 0 0;font:var(--font-footnote);font-weight:var(--font-weight-medium);text-align:center;color:var(--color-text-label)}
.quiet{display:inline-flex;align-items:center;justify-content:center;min-height:var(--size-target-min);margin-top:var(--spacing-1);padding:0 var(--spacing-3);font:var(--font-subheadline);color:var(--color-tint-strong,var(--color-tint));text-decoration:none;border-radius:var(--size-radius-pill)}
.card.auth .meta{margin-top:var(--spacing-5);flex-wrap:wrap;justify-content:center;text-align:center}
/* Passkey sign-in reflows at narrow widths, including 200% browser text.
   Keep the focusable native button and every label visible: no clipping or ellipsis. */
@media(max-width:22.5rem){
  .center:has(>.card.auth #passkey-login){grid-template-columns:minmax(0,1fr);padding-inline:max(min(var(--spacing-4),4vw),var(--spacing-safe-left)) max(min(var(--spacing-4),4vw),var(--spacing-safe-right))}
  .card.auth:has(#passkey-login){min-inline-size:0;max-inline-size:min(100%,28rem);padding-inline:min(var(--spacing-7),6vw);overflow-wrap:anywhere}
  .card.auth:has(#passkey-login) .eyebrow{max-inline-size:100%}
  .card.auth #passkey-login{grid-template-columns:minmax(0,1fr);min-inline-size:0}
  .card.auth #passkey-btn{min-inline-size:0;max-inline-size:100%;white-space:normal;padding-inline:min(var(--spacing-3),3vw)}
  .card.auth #passkey-btn .btn-label{min-inline-size:0;overflow-wrap:anywhere}
  .card.auth:has(#passkey-login) .meta>*{min-inline-size:0;max-inline-size:100%;overflow-wrap:anywhere}
  .card.auth:has(#passkey-login) .back{white-space:normal;max-inline-size:100%;padding-inline:min(var(--spacing-3),3vw);overflow-wrap:anywhere}
}
}
@layer states{
:focus-visible{outline:2px solid var(--color-tint-strong,var(--color-tint));outline-offset:3px}
/* Keep the skip target visible without drawing a ring around the whole
   workspace. Retain the normal ring if a title is missing or hidden. */
main[tabindex="-1"]:focus-visible:has(h1:not(:empty,[hidden],[aria-hidden=true],[hidden] *,[aria-hidden=true] *)){outline:none}
main[tabindex="-1"]:focus-visible h1{text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:.2em}
:is(h1,h2,h3)[tabindex="-1"]:focus-visible{outline:none;text-decoration:underline;text-decoration-color:var(--color-tint-strong);text-decoration-thickness:2px;text-underline-offset:.2em}
.field:focus-within:not(:where(#lead .field)){box-shadow:0 0 0 2px var(--color-tint-strong,var(--color-tint)),var(--shadow-raised)}
.field input:focus{outline:none}
/* The email input and action share a container but are separate tab stops. */
#lead .field :where(input):focus,#lead .field .btn:focus-visible{outline:2px solid var(--color-tint-strong,var(--color-tint));outline-offset:1px}
#lead :is(.field,.lf-row,.consent) [aria-invalid=true]{outline:2px solid var(--color-danger-strong);outline-offset:1px}
#lead :is(.field,.lf-row,.consent) [aria-invalid=true]:focus{outline-offset:2px}
#lead .lf-row [aria-invalid=true]{border-color:var(--color-danger-strong)}
#lead :is(input,select,textarea):disabled{cursor:progress;opacity:1;color:var(--color-text-label-2)}
.lf-row input:focus,.lf-row select:focus,.lf-row textarea:focus,.control input:focus,.control input:focus-visible,.control select:focus,.control textarea:focus{outline:2px solid var(--color-tint-strong,var(--color-tint));outline-offset:2px;border-color:var(--color-tint-strong,var(--color-tint))}
.card.auth .btn:focus-visible{outline:2px solid var(--color-tint-strong,var(--color-tint));outline-offset:3px}
.card.auth #passkey-btn.is-load-focus{outline:2px solid var(--color-tint-strong,var(--color-tint));outline-offset:3px}
:is([data-bn="segmented"],fieldset[role="radiogroup"]) label:has(input:focus-visible):not(:where(fieldset[data-bn="appearance"] label)){outline:2px solid var(--color-tint-strong,var(--color-tint));outline-offset:2px}
.btn:hover:not([disabled]){filter:brightness(.92)}
.btn:active:not([disabled]){transform:scale(.98)}
.btn[disabled]{opacity:.6;cursor:progress}
.btn[disabled]:where(:not(.ghost,.ok)){opacity:var(--btn-disabled-opacity,.6);background:color-mix(in srgb,var(--accent-fill,var(--color-tint)) var(--btn-disabled-mute,100%),transparent);color:color-mix(in srgb,var(--color-text-on-tint) var(--btn-disabled-mute,100%),transparent)}
.btn.ghost:hover:not([disabled]){filter:none;background:var(--color-fill-2)}
.btn[aria-busy=true]{cursor:progress}
.signup .btn[disabled]{opacity:1;background:var(--accent-fill,var(--color-tint));color:var(--color-text-on-tint)}
/* The private request button has its own spinner. On the public waitlist,
   use the live region instead so the action and email field stay put. */
@media (prefers-reduced-motion:no-preference){
  #lead:has(.field .btn[aria-busy=true])>.status:not(.err):not(:empty)::before{content:"";display:inline-block;inline-size:1em;block-size:1em;vertical-align:-.15em;margin-inline-end:var(--spacing-2);border:2px solid var(--color-border-separator);border-block-start-color:currentColor;border-radius:var(--size-radius-pill);animation:spin .7s linear infinite}
}
@media (hover:none){#lead .btn:hover{filter:none}}
.btn.destructive[disabled]{opacity:1;background:transparent;color:var(--color-danger-strong);border-color:currentColor}
.card.auth #passkey-btn[aria-disabled=true],.card.auth #passkey-btn[aria-disabled=true]:hover{cursor:not-allowed;filter:none}
@media (hover:hover){
  .navlink:hover{background:var(--color-fill-2)}
  .who a:hover,.back-link:hover,.back:hover,.quiet:hover,.attrib a:hover{opacity:.78}
  .foot a:hover{color:var(--color-text-label);text-decoration-color:currentColor}
  .hubcard:hover,.point:hover{box-shadow:0 0 0 var(--size-hairline) var(--color-border-separator-opaque),var(--shadow-float);transform:translateY(-1px)}
  .grouped-link:hover{background:var(--color-fill-4)}
}
@media (pointer:coarse){.foot a{min-height:var(--size-target-min)}.consent input{width:28px;height:28px;min-width:28px;min-height:28px}}
@media (prefers-reduced-motion:reduce){
  :root{--motion-spring-duration:0.01ms;--motion-spring-bouncy-duration:0.01ms;--motion-spring-stiff-duration:0.01ms;--motion-fade-duration:0.01ms}
  *,*::before,*::after{animation-duration:0.01ms!important;animation-iteration-count:1!important;transition-duration:0s!important;transition-delay:0s!important;scroll-behavior:auto!important}
  .btn:active:not([disabled]),.hubcard:hover,.point:hover{transform:none}
}
@media (forced-colors:active){:focus-visible,.card.auth #passkey-btn.is-load-focus,.field:focus-within,.control input:focus{outline:2px solid Highlight;outline-offset:3px}.btn,.chip[aria-current=page]{border:1px solid ButtonText}.field,.search input,.navlink,.chip,.btn.ghost,.control input{border-color:CanvasText}}
}
/* Match the unlayered consent surface. Give both choices equal space at large text sizes. */
@media(max-width:22em){
  .cmp-banner .cmp-card,.cmp-modal .cmp-card{padding-inline:min(4vw,var(--spacing-5))}
  .cmp-card .cmp-head{display:grid;grid-template-columns:minmax(0,1fr) auto}
  .cmp-card .cmp-title{min-width:0}
  .cmp-card .cmp-close{width:44px;height:44px}
  .cmp-card .cmp-equal-pair{grid-template-columns:minmax(0,1fr)}
  .cmp-card .cmp-btn{padding-inline:min(4vw,1.25rem)}
}
${NATIVE_CONTROL_CSS}`.replace(/\/\*[\s\S]*?\*\//g, '');

export const CSS = baseCss();
export const PAGE_CSS = baseCss(PAGE_LIGHT_GUARD, `:is([data-theme="dark"],${PAGE_DARK_ROOT})`);

// Compact metric panels and responsive disclosure records for evidence pages.
export const METRIC_TABLE_CSS = String.raw`
[data-bn="metric-report"]{container:report / inline-size;overflow-wrap:anywhere}
[data-bn="metric-report"] :is(section,.report-summary){min-inline-size:0}
[data-bn="metric-report"] .report-summary{display:grid;gap:0 var(--spacing-5)}
[data-bn="metric-report"] section h2{font:var(--font-title-2);margin:var(--spacing-6) 0 var(--spacing-3)}
[data-bn="metric-report"] :is(.checks,[data-bn="record-grid"]){background:var(--glass-pane);border-radius:var(--size-radius-lg);box-shadow:var(--glass-shadow);font:var(--font-subheadline)}
[data-bn="metric-report"] .checks :is(p,li){margin:0;padding:var(--spacing-3) var(--spacing-4)}
[data-bn="metric-report"] .checks ul{list-style:none;margin:0;padding:0}
[data-bn="metric-report"] .checks li{display:flex;justify-content:space-between;gap:var(--spacing-3);align-items:center;border-block-start:1px solid var(--glass-rim)}
[data-bn="metric-report"] .checks li strong{flex:none;text-align:end;font:var(--font-footnote);font-weight:600;max-inline-size:9em}
[data-bn="metric-report"] [data-status=pass] strong{color:var(--color-text-success,var(--glass-ink))}
[data-bn="metric-report"] [data-status=fail] strong{color:var(--color-text-danger,var(--glass-ink))}
[data-bn="metric-report"] :is(small,.stat-detail,dt){display:block;font:var(--font-footnote);color:var(--glass-muted);margin:0}
[data-bn="metric-report"] .checks small{margin-block-start:var(--spacing-1)}
[data-bn="metric-report"] [data-layout=metrics]{margin:0;display:grid;grid-template-columns:minmax(0,1fr)}
[data-bn="metric-report"] .stat{padding:var(--spacing-3);display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;text-align:start;gap:var(--spacing-1)}
[data-bn="metric-report"] .stat dd{margin:0}
[data-bn="metric-report"] .stat dd:first-of-type{font-size:var(--font-headline-size,1.0625rem);font-variant-numeric:tabular-nums}
[data-bn="metric-report"] .stat .stat-detail{grid-column:1/-1;font:var(--font-footnote);color:var(--glass-muted)}
[data-bn="metric-report"] summary{cursor:pointer;min-block-size:44px;align-content:center}
[data-bn="metric-report"] pre{white-space:pre-wrap;overflow-wrap:anywhere;font:var(--font-footnote)}
[data-bn="record-grid"]{container:records / inline-size;margin-block-start:var(--spacing-3);font-variant-numeric:tabular-nums}
[data-bn="record-grid"] details+details{border-block-start:1px solid var(--glass-rim)}
[data-bn="record-grid"] .record-summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:center;gap:var(--spacing-2);padding:var(--spacing-3) var(--spacing-4);list-style:none}
[data-bn="record-grid"] div.record-summary{display:none}
[data-bn="record-grid"] summary:focus-visible{outline:2px solid var(--glass-primary);outline-offset:2px}
[data-bn="record-grid"] summary::-webkit-details-marker{display:none}
[data-bn="record-grid"] .record-summary>:first-child{grid-column:1/-1;font-weight:600;color:var(--glass-primary)}
[data-bn="record-grid"] summary{padding:0;font:inherit}
[data-bn="record-grid"] .record-summary{padding-inline-end:var(--spacing-9,2.5rem)}
[data-bn="record-grid"] summary:is(:hover,:focus-visible),[data-bn="record-grid"] details[open]{background:var(--glass-fill);border-radius:var(--size-radius-md)}
[data-bn="record-grid"] dl{margin:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr));gap:var(--spacing-3);padding:0 var(--spacing-4) var(--spacing-4)}
[data-bn="record-grid"] dd{margin:0}
@container report (min-width:32rem){
 [data-bn="metric-report"] [data-layout=metrics]{grid-template-columns:repeat(3,minmax(0,1fr))}
 [data-bn="metric-report"] .stat{grid-template-columns:minmax(0,1fr);align-content:start;padding:var(--spacing-4)}
}
@container report (min-width:65rem){[data-bn="metric-report"] .report-summary{grid-template-columns:minmax(0,1.1fr) minmax(0,1fr)}
 [data-bn="metric-report"] .report-summary section{display:grid;grid-template-rows:auto 1fr}}
@container records (min-width:43rem){
 [data-bn="record-grid"] .record-summary{grid-auto-flow:column;grid-template-columns:32%;grid-auto-columns:minmax(0,1fr);text-align:end}
 [data-bn="record-grid"] div.record-summary{display:grid;border-block-end:1px solid var(--glass-rim)}
 [data-bn="record-grid"] .record-summary>:first-child{grid-column:auto;text-align:start}
 [data-bn="record-grid"] .record-summary small{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;clip-path:inset(50%)}
}
`;
