// Native HTML owns keyboard operation, form submission and expanded state.
// Both server pages and standalone bundles consume the same affordances.
export const NATIVE_CONTROL_CSS = `
/* Geometric sizes stay valid before CSS loads. Common inline actions
   follow the active design tokens and inherit the control's text color. */
:where(svg[data-bn="icon"]) {
  flex: none; vertical-align: -.15em; pointer-events: none;
}
:where(svg[data-bn="icon"][width="16"]) {
  inline-size:var(--size-icon-sm,1rem);block-size:var(--size-icon-sm,1rem)
}
:where(svg[data-bn="icon"][width="18"]) {
  inline-size:var(--size-icon-md,1.125rem);block-size:var(--size-icon-md,1.125rem)
}
:where(svg[data-bn="icon"][width="24"]) {
  inline-size:var(--size-icon-lg,1.5rem);block-size:var(--size-icon-lg,1.5rem)
}
:where(svg[data-bn="icon"]:dir(rtl)):has(>use:is([href="#bn-icon-back"],[href="#bn-icon-arrow"])) { scale:-1 1 }

details>summary{
  position:relative;display:block;list-style:none;cursor:pointer;
  min-block-size:max(44px,var(--size-target-min,2.75rem));box-sizing:border-box;
  padding-block:var(--spacing-3,.75rem);padding-inline:var(--spacing-1,.25rem) var(--spacing-8,2rem);
  border-radius:var(--size-radius-sm,.5rem);font:var(--font-callout,inherit);
  font-weight:var(--font-weight-semibold,600);line-height:1.45;overflow-wrap:anywhere;
}
details>summary::-webkit-details-marker{display:none}
details>summary::marker{content:""}
details>summary>svg[data-bn="icon"]:last-child{
  position:absolute;inset-inline-end:var(--spacing-2,.5rem);inset-block-start:50%;
  transform:translateY(-50%);pointer-events:none;color:inherit
}
details[open]>summary>svg[data-bn="icon"]:last-child{transform:translateY(-50%) rotate(180deg)}
details[open]>summary+*{margin-block-start:var(--spacing-2,.5rem)}
details>summary:focus-visible{
  outline:none;text-decoration:underline;text-decoration-thickness:2px;text-underline-offset:.24em;
  background:var(--color-tint-fill,var(--color-fill-3));color:var(--color-tint-strong,var(--color-text-label))
}
@media(hover:hover) and (pointer:fine){details>summary:hover{background-color:var(--color-fill-4,var(--color-fill-tertiary))}}
[data-bn="select"][data-variant="native"]{display:block;position:relative;min-inline-size:0}
[data-bn="select"][data-variant="native"]>select{
  display:block;width:100%;min-inline-size:0;appearance:none;cursor:pointer;
  padding-inline-start:min(var(--spacing-4,1rem),5vw);padding-inline-end:min(2.5rem,44px);text-overflow:ellipsis
}
[data-bn="select"]>svg{
  position:absolute;inset-inline-end:min(var(--spacing-3,.75rem),14px);inset-block-start:50%;
  transform:translateY(-50%);pointer-events:none;color:var(--color-text-label-2)
}
[data-bn="select"]>select:disabled{cursor:default}
[data-bn="select"]>select:disabled+svg{opacity:.55}
@media(forced-colors:active){
  details>summary:focus-visible{outline:2px solid Highlight;outline-offset:-2px}
  [data-bn="select"][data-variant="native"]>select{appearance:auto}
  [data-bn="select"]>svg{display:none}
}`;

// Standalone DOM builders mount the field control directly. Reserve the
// same space inside single-value controls without wrapping their hit area.
export const DIRECT_SELECT_CSS = `
select[data-bn="bn-field-control"]:not([multiple]):not([size]),
select[data-bn-input]:not([multiple]):not([size]){
  --select-chevron:var(--color-text-label-2,currentColor);
  appearance:none;padding-inline-end:var(--spacing-10,2.5rem);
  background-image:linear-gradient(45deg,transparent 42%,var(--select-chevron) 43% 64%,transparent 65%),
    linear-gradient(-45deg,transparent 42%,var(--select-chevron) 43% 64%,transparent 65%);
  background-position:calc(100% - 1.2rem) center,calc(100% - .87rem) center;
  background-size:.36rem .42rem;background-repeat:no-repeat
}
select[data-bn]:dir(rtl):not([multiple]):not([size]){background-position:.87rem center,1.2rem center}
@media(forced-colors:active){
  select[data-bn="bn-field-control"]:not([multiple]):not([size]),
  select[data-bn-input]:not([multiple]):not([size]){appearance:auto;background-image:none}
}`;
