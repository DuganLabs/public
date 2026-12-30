export const BN_ENTRY_CSS = `
/* BaseNative entry layouts. Images are supplied by the caller, never by CSS. */
[data-bn-entry] {
  display:grid;
  align-items:center;
  min-block-size:calc(100svh - 5.5rem);
  padding:clamp(1rem,3.8vw,4rem);
  background:var(--glass-grid);
  font-family:var(--glass-sans);
  color:var(--glass-ink);
}
[data-bn-entry-frame] {
  display:grid;
  grid-template-columns:minmax(0,1.23fr) minmax(25rem,1fr);
  max-inline-size:74rem;
  inline-size:100%;
  margin:auto;
  overflow:clip;
  background:var(--glass-pane);
  box-shadow:var(--glass-lift);
  border:1px solid var(--glass-rule);
  border-radius:var(--gp-radius-lg);
}
[data-bn-entry-photo] {
  margin:0;
  position:relative;
  isolation:isolate;
  display:grid;
  align-items:end;
  background:var(--gp-surface-ink);
  min-height:38rem;
}
[data-bn-entry-photo] img {
  position:absolute;
  width:100%;
  height:100%;
  inset:0;
  object-fit:cover;
  object-position:50% 45%;
  z-index:-1;
}
[data-bn-entry-photo] figcaption {
  padding:clamp(1.5rem,3.6vw,3rem);
  padding-top:7rem;
  color:var(--gp-text-on-ink);
  font:400 clamp(2rem,3.6vw,3.4rem)/1.08 var(--glass-display);
  letter-spacing:-.045em;
  text-wrap:balance;
  background:linear-gradient(transparent, color-mix(in srgb,var(--gp-surface-ink) 82%,transparent) 57%,color-mix(in srgb,var(--gp-surface-ink) 90%,transparent));
}
[data-bn-entry] [data-bn-auth-card] {
  width:100%;
  min-width:0;
  padding:clamp(1.5rem,3.5vw,3.75rem);
  align-content:center;
  background:transparent;
  border:0;
  border-radius:0;
  box-shadow:none;
  gap:var(--gp-space-4);
}
[data-bn-entry] [data-bn-auth-brand] { gap:var(--gp-space-2); }
[data-bn-entry] [data-bn-auth-brand] h1 { font:400 1.75rem/1.14 var(--glass-display); letter-spacing:-.04em; }
[data-bn-entry] [data-bn-auth-card] p { color:var(--glass-muted); line-height:1.45; }
[data-bn-entry] [data-bn-auth-card] > header + p {font-size:1rem;}
[data-bn-entry] [data-bn-auth-card] [data-bn-button][data-bn-variant] {
  border-radius:var(--gp-radius-full);
  font-size:1rem;
}
[data-bn-entry] [data-bn-auth-card] [data-bn-button][data-bn-variant='primary'] {
  --gp-primary:var(--glass-primary);
  --gp-primary-fg:var(--glass-surface);
  --gp-primary-hover:var(--glass-ink);
  -webkit-tap-highlight-color:transparent;
}
[data-bn-entry] [data-bn-auth-card] [data-bn-button][data-bn-variant='primary']:active {
  background:var(--glass-muted);
  box-shadow:inset 0 0 0 2px var(--glass-primary);
}
[data-bn-entry] [data-bn-field] { font-size:var(--gp-text-sm); font-weight:600; }
[data-bn-entry] [data-bn-auth-card] :is(input,select), [data-bn-inbox] :is(input,select) {
  border-radius:var(--gp-radius-md);
  border:1px solid var(--gp-rule);
  color:var(--gp-text-strong);
  background-color:var(--gp-surface);
  min-height:var(--gp-tap-min);
  width:100%;
  min-width:0;
  font:400 1rem/1.3 var(--glass-sans);
  padding:var(--gp-space-2) var(--gp-space-3);
}
[data-bn-entry] nav[data-bn-auth-actions] { grid-template-columns:repeat(2,minmax(0,1fr)); }
[data-bn-entry] nav[data-bn-auth-actions] a[data-bn-button] {padding-inline:.375rem; font-size:var(--gp-text-sm);}
[data-bn-entry] [data-bn-auth-footer] {gap:0; padding-top:.5rem;}
[data-bn-entry] [data-bn-auth-footer] a {min-height:2.75rem;}
[data-bn-entry] [data-bn-entry-tabs] {
  display:grid;grid-template-columns:1fr 1fr;
  background:var(--glass-fill);
  padding:.25rem;
  border-radius:var(--gp-radius-md);
}
[data-bn-entry-tabs] [role=tab] {
  border:none; background:none; color:var(--glass-muted);
  font:600 var(--gp-text-sm)/1.25 var(--glass-sans);
  min-block-size:var(--gp-tap-min);
  border-radius:var(--gp-radius-sm); cursor:pointer;
}
[data-bn-entry-tabs] [aria-selected=true] {
  background:var(--glass-surface);
  color:var(--glass-ink);
  box-shadow:var(--glass-shadow);
}
[data-bn-entry] [data-bn-auth-actions], [data-bn-entry] [role=tabpanel] {display:grid;gap:.75rem;}
[data-bn-entry] [data-bn-entry-row] {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.75rem;}
[data-bn-entry] [data-bn-entry-divider] {
  display:flex;align-items:center;gap:.75rem;
  color:var(--glass-muted);
  font-size:var(--gp-text-sm);
}
[data-bn-entry-divider]::before,[data-bn-entry-divider]::after {content:'';height:1px;flex:1;background:var(--glass-rule);}
[data-bn-entry] :is(form,[role=tabpanel],[data-bn-entry-tabs],[data-bn-auth-actions])[hidden] {display:none;}
[data-bn-entry] [data-bn-portal-links] {
  display:flex;justify-content:center;flex-wrap:wrap;gap:0 var(--gp-space-3);
}
[data-bn-entry] [data-bn-auth-actions] h2 {
  margin:0; font:400 1.25rem/1.25 var(--glass-display);
}
section[data-bn-inbox] {font-family:var(--glass-sans);background:var(--glass-grid);}
[data-bn-inbox] [data-bn-entry-panel] {border:1px solid var(--glass-rule);box-shadow:var(--glass-shadow);background:var(--glass-surface);min-inline-size:0;}
[data-bn-inbox] [data-bn-entry-panel] :is(h1,h2) {font:400 1.3rem/1.2 var(--glass-display);letter-spacing:-.025em;}
[data-bn-inbox] [data-bn-entry-panel] ul {padding:1rem;overflow-wrap:anywhere;}
[data-bn-inbox] [data-bn-entry-panel] li {flex-direction:column;gap:.375rem;}
[data-bn-inbox] [data-bn-entry-panel] strong {font-variant-numeric:tabular-nums;}
[data-bn-inbox] [data-bn-entry-panel] strong::first-letter {text-transform:uppercase;}
[data-bn-inbox] [data-bn-entry-empty] {min-height:0; padding:1.5rem 1rem;}
[data-bn-inbox] form[hidden] {display:none}
@media(max-width:52rem) {
  [data-bn-entry] {padding:0;display:block;background:var(--glass-surface);}
  [data-bn-entry-frame] {grid-template-columns:minmax(0,1fr);border:none;border-radius:0;box-shadow:none;}
  [data-bn-entry-photo] {min-height:clamp(10rem,50vw,17rem);}
  [data-bn-entry-photo] img {object-position:50% 0%;}
  [data-bn-entry-photo] figcaption {display:none;}
  [data-bn-entry] [data-bn-auth-card] {max-width:32rem;margin:auto;padding:1.5rem 1.25rem;gap:.875rem;}
  [data-bn-entry] [data-bn-auth-brand] h1 {font-size:1.375rem;}
}
@media(max-width:23rem) {
  [data-bn-entry] nav[data-bn-auth-actions] {grid-template-columns:1fr;}
}
[data-bn-inbox] [data-bn-field] {display:grid;gap:.5rem;}
[data-bn-inbox] [data-bn-entry-panel] select {padding-right:2.5rem;}
[data-bn-inbox] > header {background:var(--glass-pane);border-color:var(--glass-rule);}
[data-bn-inbox] > header a {font:400 1.3rem/1.2 var(--glass-display);letter-spacing:-.025em;}
[data-bn-inbox] > main {align-content:start;}
[data-bn-overview] {
  background:var(--glass-pane);
  border-radius:var(--gp-radius-lg);
  overflow:clip;
  display:grid;
  align-items:center;
  grid-template-columns:minmax(0,1fr) minmax(14rem,28%);
  box-shadow:var(--glass-shadow);
  border:1px solid var(--glass-rule);
}
[data-bn-overview] > header {padding:var(--gp-space-5); align-items:center;}
[data-bn-overview] > img {object-fit:cover;object-position:50% 20%;width:100%;height:100%;max-height:10rem;}
@media(max-width:48rem) {
  [data-bn-overview] {grid-template-columns:1fr;}
  [data-bn-overview] > header {padding:1rem;}
  [data-bn-overview] > img {max-height:7rem;grid-row:1;}
}

/* Bind surfaces and their ink as pairs across entry screens, including the provider inbox. */
:is([data-bn-entry],[data-bn-inbox]) {
  --gp-surface:var(--glass-surface);
  --gp-surface-sunk:var(--glass-low);
  --gp-rule:var(--glass-rule);
  --gp-text:var(--glass-ink);
  --gp-text-muted:var(--glass-muted);
  --gp-text-strong:var(--glass-primary);
  --gp-null-bg:var(--glass-fill);
  --gp-primary-text:var(--glass-live);
}
:is([data-bn-entry],[data-bn-inbox]) input::placeholder {
  color:var(--glass-muted);
  opacity:1;
  font-weight:400;
}
[data-bn-overview-page] {--gp-good-ink:var(--glass-live);}
[data-bn-inbox] [data-bn-entry-state] {
  background:var(--glass-fill);
  color:var(--glass-ink);
  padding:.25rem .625rem;
  line-height:1.35;
}
/* The existing picker still owns focus, form values and the list. Make its
   display label multiline once the shared controller has mounted the face. */
[data-bn-picker-face][data-bn-multiline] {
  display:grid;
  grid-template-columns:minmax(0,1fr);
  align-items:center;
  min-width:0;
}
[data-bn-multiline] > [aria-hidden=true]:not(svg) { display:none; }
[data-bn-multiline] > select[data-bn-picker-control] {
  grid-area:1/1;
  height:100%;
  appearance:none;
  padding-inline-end:2.625rem;
}
[data-bn-multiline] > select[data-bn-picker-control] + span[aria-hidden=true] {
  display:block;
  grid-area:1/1;
  z-index:1;
  pointer-events:none;
  color:var(--glass-primary);
  overflow-wrap:anywhere;
  font:400 1rem/1.35 var(--glass-sans);
  background:var(--glass-surface);
  margin:.2rem;
  border-radius:calc(var(--gp-radius-md) - .2rem);
  padding:.425rem 2.425rem .425rem .6125rem;
}
[data-bn-picker-face][data-bn-multiline] > svg {
  color:var(--glass-muted);
  z-index:1;
}
`;

/** Preserve the native form control and BaseNative picker. The wrapping
 * label is decorative, including as a descendant of the real field label. */
export function multilinePicker(control: HTMLSelectElement) {
  const face = control.ownerDocument.createElement('span');
  face.setAttribute('data-bn-picker-face', '');
  face.setAttribute('data-bn-multiline', '');
  const label = control.ownerDocument.createElement('span');
  label.setAttribute('aria-hidden', 'true');
  face.append(control, label);
  const update = () => {
    const option = control.options[control.selectedIndex];
    label.textContent = option?.label || option?.textContent || '';
  };
  const options = new MutationObserver(update);
  options.observe(control, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  control.addEventListener('change', update);
  update();
  return {
    element: face,
    dispose() {
      options.disconnect();
      control.removeEventListener('change', update);
    },
  };
}
