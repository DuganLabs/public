// Match the framework's solid danger family. Never inherit a tenant accent's
// foreground for an action whose surface has a different meaning.
const light = `
  --color-danger-solid:rgb(200 0 19);
  --color-danger-solid-hover:rgb(184 0 17);
  --color-danger-solid-pressed:rgb(168 0 15);
  --color-text-on-danger:rgb(255 255 255);
  --color-border-danger:rgb(154 0 14);
  --color-danger-action:rgb(161 24 36);
  --color-danger-disabled:rgb(244 232 234);
  --color-text-on-danger-disabled:rgb(93 76 77);
  --color-border-danger-disabled:rgb(118 102 106);`;
const dark = `
  --color-danger-solid:rgb(215 0 21);
  --color-danger-solid-hover:rgb(199 0 18);
  --color-danger-solid-pressed:rgb(184 0 15);
  --color-text-on-danger:rgb(255 255 255);
  --color-border-danger:rgb(255 138 128);
  --color-danger-action:rgb(255 160 151);
  --color-danger-disabled:rgb(67 49 53);
  --color-text-on-danger-disabled:rgb(231 206 209);
  --color-border-danger-disabled:rgb(173 140 146);`;

// Keep the native link/button contract across the kit, the component
// package and standalone DOM clients. Quiet actions only open a review.
const action = ':is(button,a):is([data-destructive="true"],[data-bn-variant="danger"],[data-variant="destructive"],[data-decision="rejected"],.btn.btn-danger)';
export const dangerCss = (guard = '', darkRoot = '[data-theme="dark"]') => `
:root{${light}}
@media(prefers-color-scheme:dark){:root:not([data-theme="light"])${guard}{${dark}}}
${darkRoot}{${dark}}
${action}{
  background:var(--color-danger-solid);color:var(--color-text-on-danger);
  border-color:var(--color-border-danger);filter:none;opacity:1;
  &:hover{background:var(--color-danger-solid-hover)}
  &:active{background:var(--color-danger-solid-pressed)}
  &:focus-visible{outline:2px solid var(--color-danger-action);outline-offset:3px}
  &:where([data-bn-record-heading] *,[data-bn="records"] *,[data-variant="ghost"],[data-decision="rejected"]):not(.btn-confirm,:disabled,[aria-disabled="true"]){
    background:transparent;color:var(--color-danger-action);border-color:transparent;
    &:hover{background:color-mix(in srgb,currentColor 7%,transparent)}
    &:active{background:color-mix(in srgb,currentColor 12%,transparent)}
  }
  &:is(:disabled,[aria-disabled="true"]){
    background:var(--color-danger-disabled);color:var(--color-text-on-danger-disabled);
    border-color:var(--color-border-danger-disabled);opacity:1;cursor:not-allowed
  }
  @media(forced-colors:active){
    border:1px solid ButtonText;
    &:focus-visible{outline-color:Highlight}
  }
}
`;

export const DANGER_CSS = dangerCss();
