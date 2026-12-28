// Workspace material, shared by server-rendered documents and mounted apps.
// Brand marks, feedback colors and danger controls have independent roles.
import { PAGE_DARK_ROOT, PAGE_LIGHT_GUARD } from './appearance.js';

export const glassFonts = [
  ['Alata', 'alata-latin.woff2', '400'],
  ['Instrument Sans', 'instrument-sans-latin-variable.woff2', '400 700'],
  ['Red Hat Mono', 'red-hat-mono-latin-variable.woff2', '300 700'],
];
export const glassFontCss = (mounted = false) => glassFonts.map(([family, file, weight]) =>
  `@font-face{font-family:"${family}";src:url("${mounted ? '/owner' : ''}/_bn/fonts/${file}") format("woff2");font-weight:${weight};font-display:swap}`
).join('');

export const GLASS_FONTS = glassFontCss();

const dark = `
  --glass-canvas:#131313;--glass-surface:#1b1b1b;--glass-low:#1f1f1f;--glass-fill:#353535;
  --glass-ink:#e2e2e2;--glass-primary:#fff;--glass-muted:#c6c6c6;--glass-outline:#919191;
  --glass-rule:#474747;--glass-live:#4edea3;--glass-live-fill:#005236;--glass-live-ink:#6ffbbe;
  --glass-rim:rgb(255 255 255 / .16);--glass-pane:rgb(31 31 31 / .86);
  --glass-glint:rgb(255 255 255 / .11);--glass-line:rgb(255 255 255 / .06);
`;

const action = ':is([data-glass-action],.catalog-stage .btn.glass,[data-bn-shell] [data-bn-button][data-bn-variant="primary"]:not([data-destructive],[aria-disabled="true"])):not(:disabled)';

export const GLASS_CSS = `
:root{
  --glass-display:"Alata",system-ui,sans-serif;
  --glass-sans:"Instrument Sans",system-ui,sans-serif;
  --glass-mono:"Red Hat Mono",ui-monospace,monospace;
  --glass-canvas:#f9f9f9;--glass-surface:#fff;--glass-low:#f3f3f3;--glass-fill:#eee;
  --glass-ink:#1b1b1b;--glass-primary:#000;--glass-muted:#474747;--glass-outline:#777;
  --glass-rule:#c6c6c6;--glass-live:#006c49;--glass-live-fill:#6ffbbe;--glass-live-ink:#002113;
  --glass-rim:rgb(198 198 198 / .6);--glass-pane:rgb(255 255 255 / .8);
  --glass-glint:rgb(255 255 255 / .85);--glass-line:rgb(0 0 0 / .04);
  --glass-blur:blur(12px);
  --glass-shadow:inset 0 1px 0 var(--glass-glint),0 4px 16px rgb(0 0 0 / .06);
  --glass-lift:inset 0 1px 0 var(--glass-glint),0 8px 24px rgb(0 0 0 / .08);
  --glass-grid:linear-gradient(to right,var(--glass-line) 1px,transparent 1px) center/32px 32px,
    linear-gradient(var(--glass-line) 1px,transparent 1px) center/32px 32px var(--glass-low);
  --glass-settle:cubic-bezier(.22,1.15,.36,1);
}
@media(prefers-color-scheme:dark){:root:not([data-theme="light"])${PAGE_LIGHT_GUARD}{${dark}}}
:root[data-theme="dark"]{${dark}}
${PAGE_DARK_ROOT}{${dark}}
@supports not ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){
  :root:root:root{--glass-pane:var(--glass-surface);--glass-blur:none}
}
@media(prefers-reduced-transparency:reduce),(forced-colors:active){
  :root:root:root{--glass-pane:var(--glass-surface);--glass-blur:none;--glass-shadow:none;--glass-lift:none}
}

.btn.glass:disabled{background:var(--glass-fill);color:var(--glass-muted);border-color:var(--glass-rim);opacity:1;box-shadow:none}
.btn.glass:hover:not(:disabled){filter:none}
/* The lens is a single painted layer. Moving it never resizes the hit
   targets or moves keyboard focus. Native radios work without :has(). */
@supports selector(:has(input:checked)){
  :is([data-glass-lens],fieldset[data-bn="appearance"]>[data-bn="segmented"]){
    --slots:2;--offset:0%;position:relative;isolation:isolate;display:grid;
    grid-template-columns:repeat(var(--slots),minmax(0,1fr));gap:0;padding:4px;
    border:1px solid var(--glass-rim);border-radius:9999px;
    background:var(--glass-pane);box-shadow:var(--glass-shadow);
    -webkit-backdrop-filter:var(--glass-blur);backdrop-filter:var(--glass-blur)
  }
  :is([data-glass-lens],[data-bn="appearance"]>div)>label,.nav-chrome .navlink{transition:none}
  /* The lens paints the selection. Don't layer the plain segmented
     control's second background and shadow over it. */
  :is([data-glass-lens],[data-bn="appearance"]>div)>label:has(input:checked){background:none;box-shadow:none}
  [data-glass-lens] label:has(input:focus-visible){outline:none}
  [data-glass-lens] label>span{display:flex;align-items:center;justify-content:center;inline-size:100%}
  :is([data-glass-lens],[data-bn="appearance"]>div):has(>label:nth-of-type(3)){--slots:3}
  :is([data-glass-lens],[data-bn="appearance"]>div):has(>label:nth-of-type(2) input:checked){--offset:100%}
  :is([data-glass-lens],[data-bn="appearance"]>div):has(>label:nth-of-type(3) input:checked){--offset:200%}
  :is([data-glass-lens],[data-bn="appearance"]>div):dir(rtl){--direction:-1}
  :is([data-glass-lens],[data-bn="appearance"]>div)::before{
    content:"";position:absolute;z-index:-1;pointer-events:none;inset-block:4px;inset-inline-start:4px;
    inline-size:calc((100% - 8px) / var(--slots));border-radius:inherit;background:var(--glass-fill);
    transform:translateX(calc(var(--offset) * var(--direction,1)));
  }
  fieldset[data-bn="appearance"]>div>label{justify-content:stretch;align-items:stretch}
  fieldset[data-bn="appearance"]>div::before{box-shadow:inset 0 0 0 1px var(--glass-outline)}
  /* At large text sizes a single column gives each label its full width.
     Keep the lens on the selected row without changing the tab order. */
  @media(max-width:18rem){
    fieldset[data-bn="appearance"]>[data-bn="segmented"]{
      grid-template-columns:minmax(0,1fr);grid-auto-rows:1fr;border-radius:1.25rem
    }
    fieldset[data-bn="appearance"]>div::before{
      inset-inline:4px;inset-block:4px auto;inline-size:auto;
      block-size:calc((100% - 8px) / var(--slots));transform:translateY(var(--offset))
    }
  }
  :is([data-glass-lens],[data-bn="appearance"]>div)>label>input+span{
    /* Keep intrinsic grid tracks stable while the lens travels. */
    border-radius:9999px;color:var(--glass-muted);font:550 .875rem/1.35 var(--glass-sans);
    gap:.35rem;padding-inline:.375rem;min-block-size:44px
  }
  :is([data-glass-lens],[data-bn="appearance"]>div)>label>input:checked+span{
    background:transparent;color:var(--glass-primary)
  }
  :is([data-glass-lens],[data-bn="appearance"]>div)>label>input:focus-visible+span{
    outline:2px solid var(--glass-ink);outline-offset:-2px
  }
}
@media(prefers-reduced-motion:no-preference){
  :is([data-glass-lens],[data-bn="appearance"]>div)::before{
    transition:transform 280ms var(--glass-settle),scale 140ms cubic-bezier(.2,0,0,1)
  }
  :is([data-glass-lens],[data-bn="appearance"]>div):active::before{scale:1.07 .94}
  ${action}{
    transition:transform 280ms var(--glass-settle)
  }
  @media(hover:hover) and (pointer:fine){
    ${action}:hover{transform:translateY(-1px) scale(1.035)}
  }
  ${action}:active{transform:scale(1.055,.96);transition-duration:140ms}
}
@media(prefers-reduced-motion:reduce){
  :is([data-glass-lens],[data-bn="appearance"]>div)::before{transition:none}
  ${action}{transition:none;transform:none}
}
@media(forced-colors:active){
  :is([data-glass-lens],[data-bn="appearance"]>div) input:checked+span{border:2px solid Highlight}
}
`;
