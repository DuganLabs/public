// Used by the shared private hub and its signup register only. The navbar,
// stats, shortcuts and theme switcher retain the BaseNative component styles.
export const OWNER_PORTAL_CSS = String.raw`/* The font shorthands resolve at the root. Change their inputs at the same
   level, only in the two owner documents which include this stylesheet. */
:root{--font-family-text:var(--glass-sans);--font-family-display:var(--glass-display);--font-family-mono:var(--glass-mono)}
@layer components {
.revision-workspace{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);
  gap:var(--spacing-5);margin-block:var(--spacing-5);overflow-wrap:anywhere}
.revision-workspace>div,.workspace-section,.workspace-section form{display:grid;align-content:start;gap:var(--spacing-4);min-inline-size:0}
/* A long option at 200% text must not expand the editor's implicit grid track. */
.revision-workspace .workspace-section form{grid-template-columns:minmax(0,1fr)}
.revision-workspace .lf-row{min-inline-size:0}
.revision-workspace .editorial-credits{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr));gap:var(--spacing-4);min-inline-size:0}
.revision-workspace .editorial-credits>div{display:grid;gap:var(--spacing-4);min-inline-size:0}
.revision-workspace .editorial-discovery{display:grid;grid-template-columns:minmax(0,1fr);gap:var(--spacing-4);min-inline-size:0;padding:0;margin:0;border:0}
.revision-workspace .editorial-discovery legend{font:var(--font-headline);padding:0;margin-block-end:var(--spacing-2)}
.workspace-section{padding:var(--spacing-5);border-radius:var(--size-radius-lg);
  color:var(--glass-ink);background:var(--glass-pane);box-shadow:var(--glass-shadow)}
.workspace-section :is(h2,h3,p){margin:0}
.workspace-section :is(input,textarea){font-family:var(--glass-sans);min-inline-size:0;max-inline-size:100%}
.evidence{display:grid;gap:var(--spacing-5);min-inline-size:0;overflow-wrap:anywhere}
.evidence .revision-workspace{margin-block:0}
.evidence .workspace-section{min-inline-size:0;container-type:inline-size}
.evidence :is(h2,a){scroll-margin-block:calc(var(--owner-bar-size) + var(--spacing-4))}
.evidence .grouped-detail{margin-block-start:var(--spacing-1);color:var(--color-text-label-2)}
.evidence .stats{margin:0;grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr))}
.evidence .stat{min-inline-size:0}
.evidence .stat .stat-detail{font:var(--font-footnote);color:var(--color-text-label-2)}
.evidence [data-layout="directory"] .grouped-link>svg{flex:none;color:var(--color-text-label-2)}
.evidence [data-layout="directory"] .grouped-link:dir(rtl)>svg{scale:-1 1}
.evidence .grouped-link:focus-visible{outline-offset:2px}
.evidence [data-bn="grouped-list"]:not([data-layout="directory"]) .grouped-link b{
  color:var(--color-tint-strong);text-decoration:underline;text-decoration-thickness:var(--size-hairline);text-underline-offset:.22em}
@container(max-width:19rem){
  .evidence .grouped-row{padding:var(--spacing-3)}
  .evidence .grouped-row,.evidence .grouped-link{flex-wrap:wrap;gap:var(--spacing-2)}
  .evidence .grouped-copy{flex-basis:100%}
  .evidence .grouped-copy b{font:var(--font-subheadline);font-weight:var(--font-weight-semibold)}
  .evidence [data-layout="directory"] .grouped-link{display:grid;grid-template-columns:minmax(0,1fr) auto}
  .evidence [data-layout="directory"] .grouped-link>strong{grid-column:1}
  .evidence [data-layout="directory"] .grouped-link>svg{grid-column:2;grid-row:1/-1;align-self:center}
}
.workspace-actions{display:flex;flex-wrap:wrap;gap:var(--spacing-3)}
.workspace-section .btn{min-inline-size:0;max-inline-size:100%;white-space:normal;overflow-wrap:anywhere;text-align:center}
@media(max-width:48rem){.revision-workspace{grid-template-columns:minmax(0,1fr)}.workspace-section{padding:var(--spacing-4)}}
.owner-portal,.owner-portal :is(a,button,input,summary,h2,p,dt,th,td,span,b){font-family:var(--glass-sans);font-size-adjust:from-font}
.owner-portal .mark span{font-family:inherit}
.owner-portal .owner-heading h1{font-family:var(--glass-display);font-weight:400;font-size-adjust:cap-height from-font}
.owner-portal .stat dd{font-size-adjust:ch-width from-font}
.owner-portal{--owner-bar-size:max(64px,calc(var(--size-target-min) + 2 * var(--spacing-2)))}
.owner-portal .bar .wrap{min-block-size:var(--owner-bar-size)}
.owner-portal .page{flex:1;overflow-wrap:anywhere;padding-block:var(--spacing-6) var(--spacing-8)}
.owner-portal .brand{min-inline-size:0;gap:var(--spacing-2)}
.owner-portal .who{margin-inline-start:auto}
.owner-portal .who a,.owner-portal .chip{gap:var(--spacing-2)}
.owner-portal .who a{font:var(--font-subheadline);font-weight:var(--font-weight-medium)}
.owner-footer{color:var(--color-text-label-2)}
.owner-footer bdi{color:var(--color-text-label);overflow-wrap:anywhere}
.owner-portal main :where(a,input,button,summary,h1){scroll-margin-block-start:calc(var(--owner-bar-size) + var(--spacing-safe-top) + var(--spacing-3))}
.owner-portal .back-link{margin-block:calc(-1 * var(--spacing-3)) var(--spacing-2)}
.owner-heading,.owner-tools{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--spacing-3)}
.owner-heading h1{font:var(--font-large-title);font-family:var(--font-family-hero,var(--font-family-display));
  letter-spacing:var(--font-hero-tracking,var(--font-large-title-tracking));font-weight:var(--font-hero-weight,var(--font-weight-bold))}
.owner-portal h2{margin:0;font:var(--font-title-3);font-weight:var(--font-weight-semibold);letter-spacing:var(--font-title-3-tracking)}
.owner-portal .hub{margin-block-start:var(--spacing-3)}
.owner-portal .hubcard{padding:var(--spacing-5);gap:var(--spacing-3)}
.owner-portal .hubcard span span{font:var(--font-subheadline);margin-block-start:var(--spacing-1)}
.owner-portal .hubcard .go{display:flex;color:var(--color-tint-strong)}
.owner-portal .hubcard .ic{border-radius:var(--size-radius-lg)}
.owner-portal .hubcard>span{min-inline-size:0}
.owner-portal .hubcard .ic,.owner-portal .hubcard .go{flex-shrink:0}
.owner-portal .chip{max-inline-size:100%;font-weight:var(--font-weight-medium)}
.owner-portal .chips{margin-block:var(--spacing-4)}
.owner-portal .stats:has(+ .owner-states){margin-block-end:var(--spacing-2)}
.owner-portal .stats+h2{margin-block-start:var(--spacing-6)}
.owner-states{font:var(--font-subheadline);border-block-end:var(--size-hairline) solid var(--color-border-separator)}
.owner-states summary{cursor:pointer;min-block-size:var(--size-target-min);padding-block:var(--spacing-3);font-weight:var(--font-weight-medium);color:var(--color-tint-strong)}
.workspace-summary{display:grid;gap:var(--spacing-1);min-width:0;overflow-wrap:anywhere}
.workspace-summary>span{color:var(--color-text-label-2);font:var(--font-footnote)}
.workspace-options{min-inline-size:0;margin:0;padding:0;border:0}
.workspace-options legend{padding:0;font:var(--font-footnote);font-weight:var(--font-weight-semibold)}
.workspace-options>div{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(7.5rem,100%),1fr));gap:var(--spacing-1) var(--spacing-2);margin-block-start:var(--spacing-1)}
.workspace-options .consent{position:relative;align-items:center;min-height:var(--size-target-min);gap:var(--spacing-2);margin:0;color:var(--color-text-label)}
.workspace-options .consent input[type=radio]{flex:none;inline-size:1.125rem;block-size:1.125rem;margin:0;accent-color:var(--color-tint-strong)}
.workspace-options .consent-text{padding:0;overflow-wrap:anywhere}
.workspace-options label::after{content:"";position:absolute;inset:0}
.owner-states dl,.owner-states dl div{display:flex;gap:var(--spacing-2);flex-wrap:wrap}
.owner-states dl{margin:0 0 var(--spacing-4);gap:var(--spacing-2) var(--spacing-5)}
.owner-states dt,.owner-states p{color:var(--color-text-label-2)}
.owner-states dd{margin:0;font-weight:var(--font-weight-semibold);font-variant-numeric:tabular-nums}
.owner-portal .stats:has(> :nth-child(3):last-child){display:grid;grid-template-columns:repeat(3,minmax(0,1fr))}
.owner-tools{margin-block:var(--spacing-5) var(--spacing-4)}
.owner-tools search{flex:1 1 22rem;max-inline-size:31rem;min-inline-size:0}
.owner-tools .search input{font:var(--font-callout);flex-basis:11rem}
.owner-tools .search button{background:var(--color-tint);color:var(--color-text-on-tint)}
.owner-tools .search a{padding-inline:var(--spacing-2)}
.owner-portal .owner-retry{display:block;max-inline-size:none;margin-block:var(--spacing-4) var(--spacing-6)}
.owner-portal .owner-retry .muted{display:inline-block;margin-block-start:var(--spacing-1)}
.owner-empty{padding:var(--spacing-8) var(--spacing-4);text-align:center;background:var(--color-background-grouped-2);border-radius:var(--size-radius-xl)}
.owner-empty svg{color:var(--color-tint-strong);margin-block-end:var(--spacing-2)}

/* Records reflow in the document. Clip the rounded edge without creating
   a second scroll container or a keyboard stop around static content. */
.owner-records{container:owner-records / inline-size;overflow:clip;border-radius:var(--size-radius-xl);
  box-shadow:0 0 0 var(--size-hairline) var(--color-border-separator),var(--shadow-raised)}
.owner-records .table{overflow:visible;box-shadow:none}
.owner-records .table [hidden]{display:none}
.owner-records thead{position:sticky;inset-block-start:calc(var(--owner-bar-size) + var(--spacing-safe-top));z-index:1}
.owner-records .table thead th{color:var(--color-text-label-2);font:var(--font-subheadline);font-weight:var(--font-weight-semibold)}
.owner-records .table tbody th{background:transparent;color:var(--color-text-label);font:var(--font-subheadline);font-weight:var(--font-weight-semibold)}
.owner-records .table tbody :is(th,td){vertical-align:middle;overflow-wrap:anywhere;padding-block:var(--spacing-4)}
.owner-records .table tbody tr:last-child th{border-block-end:0}
.owner-records [data-label="Name"]:not(:empty){display:block;margin-block-end:var(--spacing-1)}
.owner-records [data-label="Name"]:not(:empty)+bdi,.owner-records .table time span{color:var(--color-text-label-2);font:var(--font-subheadline)}
.owner-records .table time{display:block;white-space:normal;color:var(--color-text-label)}
.owner-records .table time span{display:block}
.owner-records .table :is(th,td):last-child{text-align:end}
.owner-records .src{font:var(--font-footnote)}
@media (hover:hover){.owner-records tbody tr:hover{background:var(--color-tint-fill)}}
@media (max-width:43rem){
  .owner-portal .page{padding-block:var(--spacing-4) var(--spacing-6)}
  .owner-portal .bar .wrap{column-gap:var(--spacing-2)}
  .owner-portal .hubcard{padding:var(--spacing-4)}
  .owner-portal .stats{margin-block:var(--spacing-4)}
  .owner-portal .stat{padding:var(--spacing-3);display:flex;flex-direction:column}
  .owner-portal .stat dt{font:var(--font-footnote);flex:1}
  .owner-heading h1{font-size:var(--font-title-1-size)}
  .owner-heading .btn{padding-inline:var(--spacing-3)}
  .owner-tools search{max-inline-size:none}
}
@media (max-width:24rem){
  .owner-portal .brand [data-bn="badge"]{display:none}
  .owner-portal .stat{padding-inline:var(--spacing-2)}
  .owner-portal .stat dd{font-size:var(--font-title-2-size)}
  .owner-portal .owner-heading .btn{font-size:var(--font-footnote-size)}
  .owner-portal .who a{padding-inline:var(--spacing-3)}
}
@media (max-height:30rem),(max-width:20rem){
  .owner-portal .bar{position:static}
  .owner-records thead{inset-block-start:0}
}
@container owner-records (inline-size < 50rem){
  .owner-records .table,.owner-records .table tbody{display:block}
  .owner-records .table{background:var(--color-background-grouped-2)}
  .owner-records .table thead{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;clip-path:inset(50%)}
  .owner-records .table tbody tr{display:grid;gap:var(--spacing-1);padding:var(--spacing-4);border-radius:0;box-shadow:none;
    margin:0;background:transparent;border-block-end:var(--size-hairline) solid var(--color-border-separator)}
  .owner-records .table tbody tr:last-child{border:0}
  .owner-records .table tbody tr :is(th,td){padding:0;border:0}
  .owner-records .table tbody th{display:block;font:var(--font-headline);margin-block-end:var(--spacing-1)}
  .owner-records .table tbody td:not([hidden]):not([data-missing]){display:flex;gap:var(--spacing-2);justify-content:space-between;text-align:end;align-items:baseline}
  .owner-records .table tbody td[data-missing]{display:none}
  .owner-records .table td::before{content:attr(data-label);flex:none;max-inline-size:40%;font:var(--font-footnote);text-align:start;color:var(--color-text-label-2)}
  .owner-records .table time span{display:inline-block}
}
.owner-portal{
  --color-background-grouped:var(--glass-canvas);--color-background-grouped-2:var(--glass-surface);--color-background-grouped-3:var(--glass-low);
  --color-text-label:var(--glass-ink);--color-text-label-2:var(--glass-muted);--color-text-label-3:var(--glass-muted);
  --color-tint-strong:var(--glass-primary);--color-tint-fill:var(--glass-fill);--color-fill-3:var(--glass-fill);
  --color-border-separator:var(--glass-rim);--color-border-separator-opaque:var(--glass-rule);
  --color-focus-ring:var(--glass-primary);--shadow-raised:var(--glass-shadow);
  background:var(--glass-grid);color:var(--glass-ink);font-family:var(--glass-sans)
}
.owner-portal .bar{background:var(--glass-pane);backdrop-filter:var(--glass-blur);-webkit-backdrop-filter:var(--glass-blur)}
.owner-portal .bar .wrap{flex-wrap:nowrap}
.owner-portal .brand{overflow-wrap:anywhere;line-height:1.18}
.owner-portal .brand .mark,.owner-portal .who{flex:none}
.owner-portal .back-link{gap:.35rem}
.owner-heading h1{letter-spacing:-.025em}
.owner-portal .stats{gap:1px;border-radius:var(--size-radius-xl);background:var(--glass-rim);box-shadow:0 0 0 1px var(--glass-rim),var(--glass-shadow);overflow:clip}
.owner-portal .stat{min-inline-size:0;overflow-wrap:anywhere;border-radius:0;box-shadow:none}
.owner-portal .stat dd{font-family:var(--glass-mono);font-weight:550}
.owner-portal :is(.pill,.src){background:var(--glass-fill);color:var(--glass-muted)}
.owner-portal .hubcard{background:var(--glass-pane)}
.owner-portal :is(.btn,.chip){border-radius:var(--size-radius-pill);min-height:44px}
.owner-portal .chip[aria-current=page],.owner-tools .search button{background:var(--glass-primary);color:var(--glass-canvas)}
.owner-portal .search input{border:1px solid var(--glass-outline);font-size:1rem}
.owner-portal .search input::placeholder{color:var(--glass-muted);opacity:1}
.owner-portal .owner-records .table th{overflow-wrap:anywhere}
.owner-portal :is(.hubcard,.btn,.chip,.back-link,.who a,.brand,summary){scroll-margin-block:5rem}
.owner-portal .owner-states summary{justify-content:space-between}
.owner-portal .owner-states summary svg{flex:none}
.owner-portal .owner-states summary:focus-visible{outline-offset:-2px}
.owner-portal .owner-records .table tbody td::before{content:attr(data-label) / ""}
.owner-portal .owner-records .table tbody td::before{display:none}
@container owner-records (inline-size < 50rem){
  .owner-portal .owner-records .table tbody td::before{display:block}
}
.owner-states summary{display:flex;align-items:center;gap:var(--spacing-2);list-style:none}
.owner-states summary::-webkit-details-marker{display:none}
.owner-states[open] summary svg{transform:rotate(180deg)}
.owner-footer{background:var(--glass-pane);padding-block:var(--spacing-2) max(var(--spacing-2),var(--spacing-safe-bottom))}
.owner-footer>.wrap{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:var(--spacing-2)}
.owner-portal .owner-records .table tbody th{white-space:normal}
@media(max-width:30rem){
  .owner-portal .pill,.owner-portal .brand .badge{display:none}
  .owner-portal .stat{padding-inline:var(--spacing-2)}
  .owner-portal .stat dd{font-size:1.25rem}
  .owner-portal .owner-tools .search{display:grid;grid-template-columns:minmax(0,1fr) auto}
  .owner-portal .search input{inline-size:100%}
  .owner-portal .owner-tools .search a{grid-column:1/-1}
}
@media(max-width:22rem){
  .owner-portal .brand{font-size:.875rem}
  .owner-portal .stat dt{font-size:.75rem}
}
@media(forced-colors:active){
  .owner-portal :is(.stat,.hubcard,.btn,.chip,.owner-records){border:1px solid CanvasText}
  .owner-portal :focus-visible{outline:2px solid Highlight}
}
@media(prefers-reduced-motion:reduce){
  :root,.owner-portal,.owner-portal *,.owner-portal ::before,.owner-portal ::after{transition:none!important;animation:none!important}
}
}
/* Reserve the three native radio hit targets; wrap only the account text. */
footer.owner-footer fieldset[data-bn="appearance"]{inline-size:calc(3 * 44px)}
footer.owner-footer fieldset[data-bn="appearance"]>[data-bn="segmented"]{flex-wrap:nowrap}
@layer states{
/* Keep the skip target below the sticky owner bar. */
.owner-portal .bar + main[tabindex="-1"]{scroll-margin-block-start:calc(var(--owner-bar-size) + var(--spacing-safe-top) + var(--spacing-3))}
}`;

export const OWNER_NAVIGATION_CSS = String.raw`@layer components {
.owner-portal .stats[data-layout="paired"]{grid-template-columns:repeat(2,minmax(0,1fr))}
@media(min-width:32rem){.owner-portal .stats[data-layout="paired"]{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(min-width:58rem){.owner-portal .stats[data-layout="paired"]{grid-template-columns:repeat(6,minmax(0,1fr))}}
.owner-portal .stats:has(>:nth-child(5):last-child){display:grid;grid-template-columns:repeat(5,minmax(0,1fr))}
@media(max-width:42rem){
 .owner-portal .stats:has(>:nth-child(5):last-child){grid-template-columns:repeat(2,minmax(0,1fr))}
 .owner-portal .stats:has(>:nth-child(5):last-child)>.stat:last-child{grid-column:1/-1}
}
[data-bn="owner-navigation"]{display:flex;flex-wrap:wrap;gap:var(--spacing-1);margin-block:0 var(--spacing-5);padding:var(--spacing-1);background:var(--glass-fill);border-radius:var(--size-radius-lg)}
[data-bn="owner-navigation"] a{flex:1 1 auto;display:grid;place-items:center;text-align:center;min-block-size:44px;border-radius:var(--size-radius-md);font:var(--font-subheadline);font-weight:var(--font-weight-semibold);text-decoration:none;color:var(--glass-ink);padding-inline:var(--spacing-2);overflow-wrap:anywhere}
[data-bn="owner-navigation"] a:is(:hover,:focus-visible){text-decoration:underline}
[data-bn="owner-navigation"] a[aria-current]{background:var(--glass-primary);color:var(--glass-canvas)}
@media(max-width:42rem){[data-bn="owner-navigation"]{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}}
}`;
