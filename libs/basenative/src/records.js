import { DANGER_CSS } from './danger.js';

export const RECORDS_CSS = DANGER_CSS + String.raw`
[data-bn="records"]{min-inline-size:0;overflow-wrap:anywhere}
[data-bn="records"] [data-bn="directory"]{margin-block:var(--spacing-5) var(--spacing-7)}
[data-bn="records"] [data-bn="directory"] .hub{grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr));gap:var(--spacing-3)}
[data-bn="records"] [data-bn="directory"] .hubcard{padding:var(--spacing-4);min-inline-size:0}
[data-bn="records"] [data-bn="directory"] .hubcard:focus-visible{outline-offset:2px}
[data-bn="records"] h1{font:400 var(--font-large-title-size)/1.16 var(--glass-display,system-ui);letter-spacing:var(--font-large-title-tracking)}
[data-bn="records"] h2{font:var(--font-title-2);font-family:var(--glass-sans,system-ui);font-weight:var(--font-weight-semibold);letter-spacing:var(--font-title-2-tracking);margin:0 0 var(--spacing-4)}
[data-bn="records"] .bar-inline h2{margin:0}
@media(max-width:36rem){
  [data-bn="records"] [data-bn="directory"] .hub{grid-template-columns:repeat(auto-fit,minmax(min(100%,9.5rem),1fr));gap:var(--spacing-2)}
  [data-bn="records"] [data-bn="directory"] .hubcard{gap:var(--spacing-1);padding:var(--spacing-3)}
  [data-bn="records"] [data-bn="directory"] .hubcard b{font-size:.9375rem}
  [data-bn="records"] [data-bn="directory"] .hubcard span span{font-size:var(--font-caption-1-size,.75rem)}
  [data-bn="records"] .bar-inline .chips{gap:var(--spacing-2);margin-block:var(--spacing-2)}
  [data-bn="records"] .bar-inline .chips:has(.btn){display:grid;grid-template-columns:repeat(2,minmax(0,1fr));width:100%}
  [data-bn="records"] .bar-inline .chips .btn{padding-inline:var(--spacing-1);gap:var(--spacing-1);font-size:.8125rem}
}
[data-bn="records"] h3:not(.grouped-heading){font:var(--font-headline);margin:0}
[data-bn="records"] section{scroll-margin-top:88px;min-inline-size:0;margin-block-start:var(--spacing-7)}
[data-bn="records"] section+section{border-block-start:1px solid var(--color-border-separator);padding-block-start:var(--spacing-7)}
[data-bn="records"] .bar-inline{margin-block-end:var(--spacing-2);gap:var(--spacing-1)}
[data-bn="records"] .chips{gap:var(--spacing-1) clamp(var(--spacing-3),4vw,var(--spacing-6))}
[data-bn="records"] .chip{background:none;border-radius:var(--size-radius-sm);padding:0;color:var(--color-tint-strong);box-shadow:none;font-weight:var(--font-weight-semibold)}
[data-bn="records"] .panel-box{min-inline-size:0;padding-block-end:var(--spacing-4);border-block-end:1px solid var(--color-border-separator);font:var(--font-subheadline);color:var(--color-text-label-2)}
[data-bn="records"] .panel-box p{margin:0}
[data-bn="records"] .stats:first-child{margin-block-start:0}
[data-bn="records"] .stats[data-layout="detailed"]{margin-block:var(--spacing-3)}
[data-bn="records"] .sub{max-inline-size:74ch;line-height:1.45}
[data-bn="records"] .tools search{min-inline-size:0}
[data-bn="records"] .search input{border-radius:var(--size-radius-md)}
[data-bn="records"] .search input::placeholder{color:var(--color-text-label-2);opacity:1}
@media(min-width:48rem){
  [data-bn="records"] section:has(.tools):not([hidden]){display:grid;grid-template-columns:minmax(0,1fr) minmax(18rem,42%);align-items:center}
  [data-bn="records"] .sec-body{grid-column:1 / -1}
}
[data-bn="records"] .auth-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
[data-bn="records"] .auth-actions{display:flex;flex-wrap:wrap;gap:8px}
[data-bn="records"] .btn{font:inherit;font-size:.875rem;font-weight:600;min-height:44px;min-width:44px;padding:0 14px;border-radius:var(--size-radius-md);border:1px solid var(--color-border-separator-opaque);background:var(--color-background-grouped-2);color:var(--color-text-label);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px}
[data-bn="records"] .btn:disabled{opacity:.6;cursor:not-allowed}
[data-bn="records"] .btn-primary{background:var(--color-tint);color:var(--color-text-on-tint);border-color:var(--color-tint)}
[data-bn="records"] .btn-confirm{border-width:2px;font-weight:700}
[data-bn="records"] .notice,[data-bn="records"] .alert,[data-bn="records"] .empty{margin:12px 0;padding:12px 14px;border-radius:10px;border:1px solid var(--color-border-separator);background:var(--color-background-grouped-2);font-size:.9375rem;overflow-wrap:anywhere}
[data-bn="records"] .alert{border-color:var(--color-danger-strong);color:var(--color-danger-strong);display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;font-weight:600}
[data-bn="records"] .ok-msg{border-color:var(--color-success-strong);color:var(--color-success-strong);font-weight:600}
[data-bn="records"] .muted{color:var(--color-text-label-2);font-size:.875rem;margin:4px 0 0}
[data-bn="records"] .sec-body{min-height:72px;min-inline-size:0}
[data-bn="records"] .sec-body[aria-busy="true"]{opacity:.75}
[data-bn="records"] .table-wrap{overflow-x:auto;border:1px solid var(--color-border-separator);border-radius:var(--size-radius-xl);background:var(--color-background-grouped-2);max-width:100%}
[data-bn="records"] table{width:100%;border-collapse:collapse;font:var(--font-subheadline);font-variant-numeric:tabular-nums}
[data-bn="records"] caption{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;clip-path:inset(50%)}
[data-bn="records"] th,[data-bn="records"] td{text-align:start;padding:10px 14px;border-bottom:1px solid var(--color-border-separator);vertical-align:middle;overflow-wrap:anywhere}
[data-bn="records"] thead th{font:var(--font-footnote);font-weight:var(--font-weight-semibold);color:var(--color-text-label-2);background:var(--color-background-grouped)}
[data-bn="records"] tbody tr:last-child th,[data-bn="records"] tbody tr:last-child td{border-bottom:none}
[data-bn="records"] .row-acts{display:flex;flex-wrap:wrap;gap:6px}
[data-bn="records"] .pager{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;margin-top:12px}
[data-bn="records"] p.pager-info{margin:var(--spacing-2) 0 0}
[data-bn="records"] .pager-info{font-size:.875rem;color:var(--color-text-label-2);font-variant-numeric:tabular-nums}
[data-bn="records"] .pager-btns{display:flex;flex-wrap:wrap;gap:8px}
[data-bn="records"] [data-bn="record-detail"]{scroll-margin-block:var(--spacing-20);margin-block-start:var(--spacing-4);padding:var(--spacing-5);border-inline-start:var(--spacing-1) solid var(--color-tint-strong);border-radius:var(--size-radius-md);background:var(--color-background-grouped-2)}
[data-bn="record-detail"] dl{display:flex;flex-wrap:wrap;gap:var(--spacing-3);margin:var(--spacing-4) 0}
[data-bn="record-detail"] dl>div{flex:1 1 13rem;min-inline-size:0}
[data-bn="record-detail"] dt{font:var(--font-footnote);color:var(--color-text-label-2)}
[data-bn="record-detail"] dd{font:var(--font-callout);font-weight:var(--font-weight-medium);margin:var(--spacing-1) 0 0;font-variant-numeric:tabular-nums}
[data-bn="record-detail"] ul{border-block-start:1px solid var(--color-border-separator);list-style:none;margin:0;padding:var(--spacing-3) 0 0;font:var(--font-subheadline)}
[data-bn="record-detail"] li+li{margin-block-start:var(--spacing-2)}
.activity-log .grouped-heading{margin:0 0 var(--spacing-1);text-transform:none;letter-spacing:normal;font-size:var(--font-subheadline-size)}
.activity-log+.activity-log{margin-block-start:var(--spacing-5)}
.activity-log.inset ul{box-shadow:0 0 0 var(--size-hairline) var(--color-border-separator);border-radius:var(--size-radius-lg)}
.activity-log .grouped-row{align-items:baseline;gap:var(--spacing-2)}
.activity-log .grouped-row::before{content:"";inline-size:.45rem;block-size:.45rem;border-radius:50%;background:var(--color-tint-strong);flex:none;align-self:flex-start;margin-block-start:.45rem}
.activity-log .grouped-row:not(:last-child)::after{height:1px;inset-inline-start:var(--spacing-8)}
.activity-log .grouped-copy b{font:var(--font-callout);font-weight:var(--font-weight-semibold)}
.activity-log .grouped-copy .grouped-detail{margin-block-start:var(--spacing-1);font:var(--font-subheadline)}
.activity-log time{font-size:.875rem;font-variant-numeric:tabular-nums;font-weight:var(--font-weight-medium)}
@media(max-width:22rem){
  .activity-log .grouped-row{display:grid;gap:var(--spacing-1)}
  .activity-log .grouped-row::before{display:none}
}
@media(hover:hover){
  [data-bn="records"] .chip:hover,[data-bn="records"] .btn-danger:hover{text-decoration:underline;text-underline-offset:.2em}
  [data-bn="records"] tbody tr:hover,[data-bn="records"] tbody tr:focus-within{background:var(--color-fill-4)}
}
[data-bn="records"] .flag-list{list-style:none;margin:0;padding:0;display:grid;gap:10px}
[data-bn="records"] .flag-item{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:16px;padding:16px;border:1px solid var(--color-border-separator);border-radius:var(--size-radius-xl);background:var(--color-background-grouped-2)}
[data-bn="records"] .flag-info{min-inline-size:0;overflow-wrap:anywhere}
[data-bn="records"] .flag-info p{max-width:60ch;margin:.35rem 0 0;text-wrap:pretty}
[data-bn="records"] .flag-name{font-weight:700;font-size:.9375rem}
[data-bn="records"] .flag-ctrl{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
[data-bn="records"] .record-switch{display:inline-flex;align-items:center;cursor:pointer}
[data-bn="records"] .record-switch input{margin:0;cursor:inherit}
[data-bn="records"] .record-switch input{position:relative;appearance:none;inline-size:var(--spacing-12);block-size:var(--size-target-min);border-radius:var(--size-radius-md)}
[data-bn="records"] .record-switch input::before,[data-bn="records"] .record-switch input::after{content:"";position:absolute;inset-block:0;margin-block:auto;border-radius:var(--size-radius-pill)}
[data-bn="records"] .record-switch input::before{inset-inline:0;block-size:var(--spacing-7);background:var(--color-text-label-2)}
[data-bn="records"] .record-switch input::after{inset-inline-start:var(--spacing-1);inline-size:var(--spacing-6);block-size:var(--spacing-6);background:var(--color-background-grouped-2)}
[data-bn="records"] .record-switch input:checked::before{background:var(--color-tint-strong)}
[data-bn="records"] .record-switch input:checked::after{inset-inline-start:auto;inset-inline-end:var(--spacing-1)}
[data-bn="records"] .record-switch input:disabled{opacity:.6;cursor:not-allowed}
@media(forced-colors:active){
  [data-bn="records"] .record-switch input{appearance:auto}
  [data-bn="records"] .record-switch input::before,[data-bn="records"] .record-switch input::after{display:none}
}
[data-bn="records"] .state-pill{display:inline-block;padding:2px 10px;border-radius:999px;border:1px solid var(--color-border-separator-opaque);font-size:.75rem;font-weight:700}
[data-bn="records"] .state-on{color:var(--color-success-strong);border-color:var(--color-success-strong)}
[data-bn="records"] .state-off{color:var(--color-text-label-2);border-color:var(--color-border-separator-opaque)}
dialog[data-bn="record-dialog"]{max-width:min(440px,calc(100vw - 32px));width:100%;padding:20px;border-radius:var(--size-radius-xl);border:1px solid var(--color-border-separator-opaque);background:var(--color-background-grouped-2);color:var(--color-text-label);box-shadow:var(--shadow-raised)}
dialog[data-bn="record-dialog"]::backdrop{background:color-mix(in srgb,var(--color-text-label) 45%,transparent)}
dialog[data-bn="record-dialog"] h2{margin:0 0 8px;font-size:1.0625rem}
dialog[data-bn="record-dialog"] p{margin:0 0 16px;color:var(--color-text-label-2);font-size:.9375rem;overflow-wrap:anywhere}
dialog[data-bn="record-dialog"] .dlg-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px}
@media (max-width:42rem){
  [data-bn="records"] :is(table,thead,tbody,tr,th,td){display:block;width:100%}
  [data-bn="records"] thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
  [data-bn="records"] tbody tr{padding:var(--spacing-4)}
  [data-bn="records"] tbody tr+tr{border-top:1px solid var(--color-border-separator)}
  [data-bn="records"] tbody th,[data-bn="records"] tbody td{padding:0;border:0}
  [data-bn="records"] tbody th{font:var(--font-headline);margin-block-end:var(--spacing-2)}
  [data-bn="records"] tbody td{display:grid;grid-template-columns:minmax(0,32%) minmax(0,1fr);align-items:baseline;gap:var(--spacing-2);padding-block:var(--spacing-1)}
  [data-bn="records"] tbody td::before{content:attr(data-label);color:var(--color-text-label-2)}
  [data-bn="records"] tbody td:has(.row-acts){display:block;padding-block:var(--spacing-2) 0}
  [data-bn="records"] tbody td:has(.row-acts)::before{content:none}
}
@media (max-width:21rem){
  [data-bn="records"] tbody td{grid-template-columns:minmax(0,1fr);gap:0}
}
@media (prefers-reduced-motion:reduce){[data-bn="records"] *,[data-bn="records"] *::before,[data-bn="records"] *::after{transition:none!important;animation:none!important}}
@media (forced-colors:active){[data-bn="records"] .btn:focus-visible{outline:2px solid Highlight}}
`;
