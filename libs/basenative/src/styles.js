// One stylesheet for every DuganLabs landing, login and leads page. Token roles: TOKEN-MAP.md. Inlined
// per response (~7 KB) so a landing is one request: no web fonts, no framework,
// only Baseline "Widely available" CSS (custom properties, grid, clamp(),
// :focus-visible, clip-path, 100svh, prefers-color-scheme, prefers-reduced-motion,
// forced-colors). Aligned with BaseNative semantic token tiers.
export const CSS = String.raw`
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%}
body{margin:0;min-height:100vh;min-height:100svh;overflow-x:clip;display:flex;flex-direction:column;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Inter","Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;
  font-size:1rem;line-height:1.5;color:var(--color-text-label);background:var(--color-background);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
/* T8: BaseNative role names (--color-*, --spacing-*, --size-*) alias the landing values, so paint is unchanged. See TOKEN-MAP.md. */
:root{--bg:#fbfbfa;--surface:#ffffff;--fg:#0b0c0e;--muted:#565a63;--faint:#656972;--line:rgba(12,14,18,.1);--line-strong:rgba(12,14,18,.22);--control-border:#71757f;
  --accent:#1d1d1f;--accent-ink:#ffffff;--accent-strong:#1d1d1f;--accent-soft:rgba(29,29,31,.08);--ok:#11743f;--err:#b4231b;--radius:14px;--shadow:0 1px 2px rgba(12,14,18,.04),0 8px 24px -12px rgba(12,14,18,.12);--color-background:var(--bg);--color-background-grouped-2:var(--surface);--color-text-label:var(--fg);--color-text-label-2:var(--muted);--color-text-label-3:var(--faint);--color-border-separator:var(--line);--color-border-separator-opaque:var(--control-border);--color-tint:var(--accent);--color-text-on-tint:var(--accent-ink);--color-tint-strong:var(--accent-strong);--color-tint-fill:var(--accent-soft);--color-success-strong:var(--ok);--color-danger-strong:var(--err);--size-radius-container:var(--radius);--shadow-raised:var(--shadow);--spacing-1:0.25rem;--spacing-2:0.5rem;--spacing-3:0.75rem;--spacing-4:1rem;--spacing-5:1.25rem;--spacing-6:1.5rem;--spacing-7:2rem;--spacing-8:2.5rem;--spacing-12:3rem;--size-target-min:2.75rem}
@media (prefers-color-scheme:dark){:root{--bg:#0b0c0e;--surface:#131418;--fg:#f3f4f6;--muted:#a3a7b0;--faint:#9499a3;--line:rgba(255,255,255,.09);--line-strong:rgba(255,255,255,.22);--control-border:#8b909b;--shadow:0 1px 2px rgba(0,0,0,.4),0 12px 32px -16px rgba(0,0,0,.6);--ok:#5bd08f;--err:#ff8a80;--color-background:var(--bg);--color-background-grouped-2:var(--surface);--color-text-label:var(--fg);--color-text-label-2:var(--muted);--color-text-label-3:var(--faint);--color-border-separator:var(--line);--color-border-separator-opaque:var(--control-border);--color-success-strong:var(--ok);--color-danger-strong:var(--err);--shadow-raised:var(--shadow)}}
a{color:inherit}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
.skip{position:fixed;inset-block-start:12px;inset-inline-start:12px;background:var(--color-text-label);color:var(--color-background);padding:.5rem .875rem;border-radius:8px;z-index:100;text-decoration:none;font-weight:600;font-size:.875rem}
.skip:not(:focus):not(:focus-visible){position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0}
:focus-visible{outline:2px solid var(--color-tint-strong,var(--color-tint));outline-offset:3px}
main:focus{outline:none}
.wrap{width:100%;max-width:1120px;margin:0 auto;padding-inline:max(24px,env(safe-area-inset-left,0px)) max(24px,env(safe-area-inset-right,0px))}
@media (min-width:768px){.wrap{padding-inline:max(40px,env(safe-area-inset-left,0px)) max(40px,env(safe-area-inset-right,0px))}}
/* nav */
.nav{display:flex;align-items:center;justify-content:space-between;min-height:72px;gap:var(--spacing-4)}
.brand{display:inline-flex;align-items:center;gap:10px;font-weight:600;letter-spacing:-.01em;text-decoration:none;font-size:.9375rem;min-height:var(--size-target-min)}
.mark{display:inline-grid;place-items:center;width:28px;height:28px;border-radius:8px;background:var(--color-tint);color:var(--color-text-on-tint);font-size:.8125rem;font-weight:700;letter-spacing:0;flex:none}
.navlink{display:inline-flex;align-items:center;min-height:var(--size-target-min);font-size:.875rem;color:var(--color-text-label-2);text-decoration:none;padding:0 var(--spacing-4);border-radius:999px;border:1px solid var(--color-border-separator-opaque)}
.navlink:hover{color:var(--color-text-label);border-color:var(--color-text-label)}
/* hero */
.hero{position:relative;padding:56px 0 var(--spacing-8);display:grid;gap:var(--spacing-12);align-items:center}
@media (min-width:960px){.hero{grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr);gap:64px;padding:88px 0 56px}}
.hero.solo{grid-template-columns:minmax(0,1fr);max-width:720px;padding-top:64px}
@media (min-width:960px){.hero.solo{padding-top:96px}}
.glow{position:absolute;inset:-120px 0 auto 0;height:520px;z-index:-1;pointer-events:none;
  background:radial-gradient(60% 60% at 18% 30%,var(--glow-a),transparent 70%),radial-gradient(40% 50% at 85% 20%,var(--glow-b),transparent 70%)}
.eyebrow{display:inline-flex;align-items:center;gap:var(--spacing-2);margin:0 0 var(--spacing-6);padding:6px var(--spacing-3) 6px 10px;border-radius:999px;border:1px solid var(--color-border-separator);background:var(--color-background-grouped-2);font-size:.8125rem;font-weight:500;color:var(--color-text-label-2);box-shadow:var(--shadow-raised)}
.dot{position:relative;width:8px;height:8px;border-radius:50%;background:var(--color-tint-strong,var(--color-tint));flex:none}
.dot::after{content:"";position:absolute;inset:-4px;border-radius:50%;background:var(--color-tint-fill);opacity:.9;pointer-events:none}
@media (prefers-reduced-motion:no-preference){.dot::after{animation:pulse 2.4s ease-in-out infinite}@keyframes pulse{0%,100%{transform:scale(1);opacity:.9}50%{transform:scale(1.55);opacity:0}}}
h1{margin:0;font-size:clamp(2.25rem,1.4rem + 4vw,4.25rem);line-height:1.05;letter-spacing:-.035em;font-weight:650}
.lede{margin:var(--spacing-5) 0 0;max-width:36em;font-size:clamp(1.05rem,1rem + .35vw,1.25rem);line-height:1.55;color:var(--color-text-label-2)}
/* form */
.signup{margin-top:36px;max-width:520px}
.field{display:flex;gap:var(--spacing-2);padding:6px;border-radius:16px;background:var(--color-background-grouped-2);border:1px solid var(--color-border-separator-opaque);box-shadow:var(--shadow-raised)}
.field:focus-within{border-color:var(--color-tint-strong,var(--color-tint));outline:2px solid var(--color-tint-strong,var(--color-tint));outline-offset:2px}
.field input{flex:1;min-width:0;border:0;background:transparent;color:var(--color-text-label);font:inherit;font-size:max(1rem,1em);padding:10px var(--spacing-3);border-radius:10px;min-height:var(--size-target-min)}
.field input:focus{outline:none}
.field input::placeholder{color:var(--color-text-label-3)}
.field input[aria-invalid=true]{color:var(--color-text-label)}
.btn{appearance:none;border:1px solid var(--accent-ring,transparent);cursor:pointer;font:inherit;font-weight:600;font-size:.9375rem;letter-spacing:-.005em;padding:10px 18px;border-radius:11px;background:var(--accent-fill,var(--accent));color:var(--color-text-on-tint);white-space:nowrap;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:var(--spacing-2);min-height:var(--size-target-min)}
.btn:hover:not([disabled]){filter:brightness(.92)}
.btn:active:not([disabled]){transform:translateY(1px)}
.btn[disabled]{opacity:.6;cursor:progress}
/* basenative/T157755: on the ringed brands (basenative, hipowerinc) a disabled primary .btn keeps its 1px --accent-ring at full
   opacity, so the ring stays >= 3:1 on the light page and card; only the fill and the label are muted to 60% (the old whole-button
   opacity:.6). --btn-disabled-opacity / --btn-disabled-mute are set per brand in the theme variables and fall back to the old look
   (opacity .6, no muting) on the other brands and in dark mode, where --accent-ring is transparent. :where() keeps this below
   .signup .btn[disabled], .btn.ghost, .btn.ok and the admin rules, so those are unchanged. */
.btn[disabled]:where(:not(.ghost,.ok)){opacity:var(--btn-disabled-opacity,.6);background:color-mix(in srgb,var(--accent-fill,var(--accent)) var(--btn-disabled-mute,100%),transparent);color:color-mix(in srgb,var(--color-text-on-tint) var(--btn-disabled-mute,100%),transparent)}
.btn.ghost{background:transparent;color:var(--color-text-label);border-color:var(--color-border-separator-opaque)}
.btn.ghost:hover:not([disabled]){filter:none;border-color:var(--color-text-label)}
.consent{display:flex;gap:10px;align-items:flex-start;margin:14px 2px 0;font-size:.875rem;line-height:1.45;color:var(--color-text-label-2)}
.consent input{margin:0;width:24px;height:24px;min-width:24px;min-height:24px;accent-color:var(--color-tint-strong,var(--color-tint));flex:none;cursor:pointer}
.consent-text{padding-top:2px}
.consent-text label{cursor:pointer}
.consent a{color:var(--color-text-label);text-underline-offset:3px}
.status{min-height:1.5rem;margin:var(--spacing-3) 2px 0;font-size:.875rem;font-weight:500}
.status.ok{color:var(--color-success-strong)}.status.err{color:var(--color-danger-strong)}
.joined{display:flex;gap:var(--spacing-3);align-items:center;margin-top:36px;padding:var(--spacing-4) 18px;border-radius:16px;background:var(--color-background-grouped-2);border:1px solid var(--color-border-separator);box-shadow:var(--shadow-raised);max-width:520px}
.joined svg{flex:none;color:var(--color-success-strong)}
#ts{margin-top:var(--spacing-3)}
.lf{display:grid;gap:14px}.lf-row label{display:block;margin:0 2px 6px;font-size:.875rem;font-weight:500;color:var(--color-text-label-2)}
.lf-row input,.lf-row select{width:100%;min-height:var(--size-target-min);padding:10px var(--spacing-3);border-radius:12px;background:var(--color-background-grouped-2);border:1px solid var(--color-border-separator-opaque);color:var(--color-text-label);font:inherit;font-size:max(1rem,1em);box-shadow:var(--shadow-raised)}
.lf-row input:focus,.lf-row select:focus{outline:2px solid var(--color-tint-strong,var(--color-tint));outline-offset:2px}
.lf-row [aria-invalid=true]{border-color:var(--color-danger-strong)}
.lf .consent{margin-top:0}.lf .btn{width:100%}
@media (max-width:520px){.field{flex-direction:column;padding:6px}.field .btn{width:100%}}
/* visual */
.visual{position:relative;display:none}
@media (min-width:960px){.visual{display:block}}
.panel{border-radius:22px;padding:22px 22px var(--spacing-6);background:var(--color-background-grouped-2);border:1px solid var(--color-border-separator);box-shadow:0 1px 2px rgba(12,14,18,.04),0 30px 60px -30px rgba(12,14,18,.25)}
.panel-head{display:flex;align-items:center;gap:6px;padding:2px 2px var(--spacing-4)}
.panel-head small{margin-inline-start:auto;font-size:.75rem;font-weight:500;color:var(--color-text-label-3);letter-spacing:.01em}
.panel-head i{width:10px;height:10px;border-radius:50%;background:var(--line-strong)}
.row{display:flex;align-items:center;gap:14px;padding:var(--spacing-4);border-radius:12px;border:1px solid var(--color-border-separator);background:var(--color-background)}
.row+.row{margin-top:10px}
.row .ic{display:grid;place-items:center;width:36px;height:36px;border-radius:10px;background:var(--color-tint-fill);color:var(--color-tint-strong,var(--color-tint));flex:none}
.row b{display:block;font-size:.875rem;font-weight:600;letter-spacing:-.01em}
.row span{display:block;font-size:.8125rem;color:var(--color-text-label-2)}
.row .tick{margin-inline-start:auto;color:var(--color-success-strong)}
.row:nth-child(3){margin-inline-start:var(--spacing-4)}.row:nth-child(4){margin-inline-start:var(--spacing-7)}.row:nth-child(5){margin-inline-start:var(--spacing-12)}
/* points */
.points{display:grid;gap:var(--spacing-4);padding:var(--spacing-2) 0 88px}
@media (min-width:768px){.points{grid-template-columns:repeat(3,minmax(0,1fr))}}
.point{padding:var(--spacing-6);border-radius:var(--size-radius-container);background:var(--color-background-grouped-2);border:1px solid var(--color-border-separator)}
.point .num{display:inline-grid;place-items:center;width:28px;height:28px;border-radius:8px;background:var(--color-tint-fill);color:var(--color-tint-strong,var(--color-tint));font-size:.8125rem;font-weight:700;margin-bottom:var(--spacing-4)}
.point h2{margin:0 0 6px;font-size:1rem;letter-spacing:-.01em;font-weight:600}
.point p{margin:0;color:var(--color-text-label-2);font-size:.9375rem;line-height:1.55}
main{flex:1 0 auto}
.app{flex:1 0 auto;min-height:100vh;min-height:100svh}
.nil{color:var(--color-text-label-3)}
/* footer */
.foot{border-top:1px solid var(--color-border-separator);padding:var(--spacing-6) 0 max(36px,env(safe-area-inset-bottom,0px));font-size:.8125rem;color:var(--color-text-label-3)}
.foot .wrap{display:flex;flex-wrap:wrap;gap:var(--spacing-3) var(--spacing-6);justify-content:space-between;align-items:center}
.foot nav{display:flex;flex-wrap:wrap;gap:var(--spacing-2) var(--spacing-5)}
.foot a{display:inline-flex;align-items:center;min-height:32px;color:var(--color-text-label-2);text-decoration:underline;text-decoration-color:var(--line-strong);text-underline-offset:3px}
.foot a:hover{color:var(--color-text-label);text-decoration-color:currentColor}
/* auth + private */
.center{min-height:100vh;min-height:100svh;display:grid;place-items:center;padding:var(--spacing-6)}
.card{width:100%;max-width:400px;padding:36px var(--spacing-7) 28px;border-radius:20px;background:var(--color-background-grouped-2);border:1px solid var(--color-border-separator);box-shadow:0 1px 2px rgba(12,14,18,.04),0 30px 60px -30px rgba(12,14,18,.25);text-align:center}
.card .mark{width:44px;height:44px;border-radius:12px;font-size:1.125rem;margin-bottom:var(--spacing-5)}
.card h1{font-size:1.5rem;letter-spacing:-.02em;line-height:1.2}
.card p{color:var(--color-text-label-2);margin:10px 0 0;font-size:.9375rem}
.card .btn{width:100%;margin-top:28px}
.card .meta{display:flex;align-items:center;justify-content:center;gap:6px;margin-top:18px;font-size:.8125rem;color:var(--color-text-label-3)}
.card .back{display:inline-flex;align-items:center;min-height:var(--size-target-min);margin-top:14px;padding:0 var(--spacing-2);font-size:.875rem;color:var(--color-text-label-2);text-decoration:none}
.card .back:hover{color:var(--color-text-label)}
.bar{border-bottom:1px solid var(--color-border-separator);background:var(--color-background-grouped-2)}
.bar .wrap{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;min-height:60px;padding-block:var(--spacing-2);gap:var(--spacing-2) var(--spacing-4)}
.pill{font-size:.75rem;font-weight:600;padding:3px var(--spacing-2);border-radius:999px;background:var(--color-tint-fill);color:var(--color-tint-strong,var(--color-tint))}
.who{display:flex;flex-wrap:wrap;align-items:center;gap:var(--spacing-2) 14px;font-size:.875rem;color:var(--color-text-label-2)}
.who a{display:inline-flex;align-items:center;min-height:var(--size-target-min);color:var(--color-text-label)}
.back-link{display:inline-flex;align-items:center;min-height:var(--size-target-min);margin-bottom:var(--spacing-2);font-size:.875rem;color:var(--color-text-label-2);text-decoration:none}
.back-link:hover{color:var(--color-text-label)}
.page{padding-top:var(--spacing-7);padding-bottom:64px}
.page h1{font-size:1.75rem;letter-spacing:-.025em}
.sub{margin:6px 0 0;color:var(--color-text-label-2);font-size:.9375rem}
.stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--spacing-3);margin:28px 0}
@media (min-width:768px){.stats{grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:var(--spacing-4)}}
.stat{padding:var(--spacing-4);border-radius:var(--size-radius-container);background:var(--color-background-grouped-2);border:1px solid var(--color-border-separator)}
.stat dt{font-size:.8125rem;color:var(--color-text-label-2)}
.stat dd{margin:6px 0 0;font-size:1.5rem;font-weight:650;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.tools{display:flex;flex-wrap:wrap;gap:var(--spacing-3);align-items:center;justify-content:space-between;margin-bottom:var(--spacing-4)}
.chips{display:flex;flex-wrap:wrap;gap:var(--spacing-2)}
.chip{display:inline-flex;align-items:center;min-height:var(--size-target-min);font-size:.875rem;padding:0 14px;border-radius:999px;border:1px solid var(--color-border-separator-opaque);text-decoration:none;color:var(--color-text-label-2);background:var(--color-background-grouped-2)}
.chip[aria-current=page]{background:var(--color-text-label);color:var(--color-background);border-color:var(--color-text-label)}
.tools search{flex:1 1 280px;max-width:480px}
.search{display:flex;flex-wrap:wrap;gap:var(--spacing-2);align-items:center}
.search input{font:inherit;font-size:max(1rem,1em);padding:var(--spacing-2) var(--spacing-3);border-radius:10px;border:1px solid var(--color-border-separator-opaque);background:var(--color-background-grouped-2);color:var(--color-text-label);flex:1 1 160px;min-width:0;min-height:var(--size-target-min)}
.search .btn{padding:var(--spacing-2) 14px;min-height:var(--size-target-min);font-size:.875rem}
.table{width:100%;border-collapse:separate;border-spacing:0;background:var(--color-background-grouped-2);border:1px solid var(--color-border-separator);border-radius:var(--size-radius-container);overflow:hidden;font-size:.875rem}
.table th{text-align:start;font-weight:500;color:var(--color-text-label-2);font-size:.8125rem;padding:var(--spacing-3) var(--spacing-4);border-bottom:1px solid var(--color-border-separator);background:var(--color-background)}
.table td{padding:13px var(--spacing-4);border-bottom:1px solid var(--color-border-separator);vertical-align:top}
.table tr:last-child td{border-bottom:0}
.table .src{font-size:.75rem;padding:2px var(--spacing-2);border-radius:6px;background:var(--color-tint-fill)}
.table time{color:var(--color-text-label-2);font-variant-numeric:tabular-nums;white-space:nowrap}
.scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;border-radius:var(--size-radius-container)}
.empty{padding:var(--spacing-12) var(--spacing-4);text-align:center;color:var(--color-text-label-2)}
.table td[data-label]:empty{display:none}
@media (max-width:639px){
.scroll{overflow:visible}
.table{background:transparent;border:0;border-radius:0}
.table thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.table,.table tbody,.table tr,.table td{display:block}
.table tr{margin-bottom:var(--spacing-3);padding:14px var(--spacing-4);border:1px solid var(--color-border-separator);border-radius:var(--size-radius-container);background:var(--color-background-grouped-2)}
.table td{padding:var(--spacing-1) 0;border:0}
.table td::before{content:attr(data-label);display:block;font-size:.75rem;color:var(--color-text-label-3);margin-bottom:1px}
.table td:first-child{font-weight:600;word-break:break-word}
.table td:first-child::before{content:none}
.table td.empty{padding:var(--spacing-7) var(--spacing-4)}.table td.empty::before{content:none}
.table tr:has(td.empty){text-align:center}
}
.hub{display:grid;gap:var(--spacing-3);margin-top:0}
@media (min-width:768px){.hub{grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--spacing-4)}}
.hub-h{margin:var(--spacing-7) 0 var(--spacing-3);font-size:.8125rem;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--color-text-label-2)}
.hubcard{display:flex;align-items:center;gap:var(--spacing-4);padding:18px var(--spacing-5);border-radius:var(--size-radius-container);background:var(--color-background-grouped-2);border:1px solid var(--color-border-separator);text-decoration:none;box-shadow:var(--shadow-raised);min-height:var(--size-target-min)}
.hubcard{transition:border-color .15s,box-shadow .15s}
.hubcard:hover{border-color:var(--color-border-separator-opaque);box-shadow:0 1px 2px rgba(12,14,18,.06),0 12px 28px -14px rgba(12,14,18,.28)}
@media (prefers-reduced-motion:reduce){.hubcard{transition:none}}
.hubcard .ic{display:grid;place-items:center;width:40px;height:40px;border-radius:11px;background:var(--color-tint-fill);color:var(--color-tint-strong,var(--color-tint));flex:none}
.hubcard b{display:block;font-weight:600;letter-spacing:-.01em}
.hubcard span span{display:block;font-size:.875rem;color:var(--color-text-label-2)}
.hubcard .go{margin-inline-start:auto;color:var(--color-text-label-3)}
.prose{max-width:680px;padding-block:var(--spacing-6) 72px}.prose h1{font-size:2rem;margin-bottom:var(--spacing-4)}.prose p,.prose li{color:var(--color-text-label-2)}
.muted{color:var(--color-text-label-2)}
.todo{display:inline-block;margin-top:28px;font-size:.75rem;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--color-text-label-3);border:1px dashed var(--color-border-separator-opaque);border-radius:8px;padding:6px 10px}
@media (pointer:coarse){.foot a{min-height:var(--size-target-min)}.consent input{width:28px;height:28px;min-width:28px;min-height:28px}}
/* Owner login / first-time setup */
.card.auth{max-width:28rem;padding:2.75rem var(--spacing-7) var(--spacing-7);text-align:center}
@media (min-width:768px){.card.auth{padding:3.25rem var(--spacing-8) 2.25rem}}
.card.auth .mark{display:grid;width:48px;height:48px;border-radius:14px;font-size:1.25rem;margin:0 auto var(--spacing-6);box-shadow:0 0 0 6px var(--color-tint-fill)}
.card.auth .eyebrow{display:block;width:max-content;margin:0 auto .75rem;padding:0;border:0;background:transparent;box-shadow:none;font-size:.6875rem;font-weight:650;letter-spacing:.12em;text-transform:uppercase;color:var(--color-text-label-2)}
.card.auth h1{font-size:1.75rem;letter-spacing:-.03em;line-height:1.15;margin:0}
@media (min-width:768px){.card.auth h1{font-size:1.875rem}}
.card.auth .lead{color:var(--color-text-label-2);margin:.75rem 0 0;font-size:1rem;line-height:1.55}
.auth-form{position:relative;display:grid;gap:var(--spacing-4);margin-top:1.75rem;text-align:start}
.card.auth .btn{width:100%;margin-top:0;min-height:48px;border-radius:14px;font-size:1rem;white-space:nowrap;transition:transform .15s ease,filter .15s ease,background-color .15s ease,opacity .15s ease}
.card.auth .btn:focus-visible{outline:2px solid var(--color-tint-strong,var(--color-tint));outline-offset:3px}
.btn .spin{width:16px;height:16px;border:2px solid color-mix(in srgb,currentColor 30%,transparent);border-top-color:currentColor;border-radius:50%;animation:spin .7s linear infinite;flex:none}
@keyframes spin{to{transform:rotate(360deg)}}
.btn.ok{background:var(--color-success-strong);border-color:transparent;color:#fff}
.btn[aria-busy=true]{cursor:progress}
/* greenput/T38: the signup button reserves the width of its longest label (idle, Verifying… or Requesting…) on submit, so label changes do not shift the layout.
   Its disabled state keeps full opacity so the label and the fill or ring stay at least 3:1 against the page on every site. */
.signup .btn[disabled]{opacity:1}
.signup .btn[disabled]{background:var(--accent-fill,var(--accent));color:var(--color-text-on-tint)}
.webauthn-fill{position:absolute;width:1px;height:1px;opacity:0;border:0;padding:0;margin:0;overflow:hidden}
.card.auth .status{min-height:1.375rem;margin:.25rem 0 0;text-align:center}
/* basenative/T944953: the login status slot reserves 3 lines so no status message moves the card; the sign-in button shows its ring when focused on load; an unavailable button keeps a not-allowed cursor. */
#passkey-login #auth-status{min-height:3lh}
.card.auth #passkey-btn.is-load-focus{outline:2px solid var(--color-tint-strong,var(--color-tint));outline-offset:3px}
.card.auth #passkey-btn[aria-disabled=true],.card.auth #passkey-btn[aria-disabled=true]:hover{cursor:not-allowed;filter:none}
.card.auth .noscript-note{margin:var(--spacing-3) 0 0;font-size:.875rem;font-weight:500;text-align:center;color:var(--color-text-label)}
.quiet{display:inline-flex;align-items:center;justify-content:center;min-height:var(--size-target-min);margin-top:.25rem;padding:0 var(--spacing-2);font-size:.875rem;color:var(--color-text-label-2);text-decoration:none;border-radius:8px}
.quiet:hover{color:var(--color-text-label)}
.control{display:grid;gap:6px}
.control label{font-size:.8125rem;font-weight:600;letter-spacing:-.01em;color:var(--color-text-label)}
.control input{width:100%;min-height:var(--size-target-min);border:1px solid var(--color-border-separator-opaque);border-radius:12px;padding:var(--spacing-3) 14px;background:var(--color-background);color:var(--color-text-label);font:inherit;font-size:1rem}
.control input::placeholder{color:var(--color-text-label-3)}
.control input:focus,.control input:focus-visible{outline:2px solid var(--color-tint-strong,var(--color-tint));outline-offset:2px;border-color:var(--color-tint-strong,var(--color-tint))}
.control input[aria-invalid=true]{border-color:var(--color-danger-strong)}
.setup-form{display:grid;gap:var(--spacing-4);margin-top:1.75rem;text-align:start}
.card.auth .meta{margin-top:var(--spacing-5);flex-wrap:wrap;justify-content:center;text-align:center}
@media (prefers-reduced-motion:reduce){.btn .spin{animation:none}.card.auth .btn,body{transition:none!important}.btn:active:not([disabled]){transform:none}}
@media (forced-colors:active){:focus-visible,.card.auth #passkey-btn.is-load-focus,.field:focus-within,.control input:focus{outline:2px solid Highlight;outline-offset:3px}.btn,.chip[aria-current=page]{border:1px solid ButtonText}.field,.search input,.navlink,.chip,.btn.ghost,.control input{border-color:CanvasText}}
/* brand logo tile (inline SVG from marks/) */
.mark.mark-svg{background:none;color:inherit;display:block;border-radius:0;font-size:0}
.mk{display:block;width:100%;height:100%}
.mk-t{fill:var(--color-tint)}
.mk-g{color:var(--color-text-on-tint)}
.card.auth .mark.mark-svg{border-radius:12px}
.attrib{display:block;margin-top:2px;font-size:.75rem;line-height:1.4;color:var(--color-text-label-3)}
.attrib a{color:inherit;text-underline-offset:3px}
.attrib a:hover{color:var(--color-text-label)}
.gp-badge{display:inline-flex;align-items:center;gap:6px;color:var(--color-text-label-2)}
.gp-badge .gp-mark{flex:none;color:var(--color-text-label-2);width:14px;height:14px}
.gp-badge a{min-height:24px;display:inline-flex;align-items:center;text-decoration:underline;color:var(--color-text-label)}
`;
