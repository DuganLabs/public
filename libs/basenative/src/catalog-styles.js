// The workspace owns the header, controls, appearance and keyboard states.
// Related guides follow the article in source order, including on small screens.
export const CATALOG_CSS = `@layer components {
  .workspace[data-catalog]{
    display:grid;grid-template-columns:minmax(0,45rem);justify-content:center;
    max-width:85rem;padding:var(--spacing-6) max(var(--spacing-5),var(--spacing-safe-right)) var(--spacing-12) max(var(--spacing-5),var(--spacing-safe-left));
    color:var(--glass-ink);font:400 .9375rem/1.55 var(--glass-sans)
  }
  [data-catalog] .workspace-kicker{font:500 .8125rem/1.5 var(--glass-mono);color:var(--glass-muted);margin-block-end:var(--spacing-5)}
  .workspace[data-catalog]>h1{font:400 clamp(2rem,1.5rem + 2vw,2.75rem)/1.16 var(--glass-display);letter-spacing:-.017em;margin-block-end:var(--spacing-2)}
  [data-catalog]>.workspace-stack>.workspace-stack{gap:var(--spacing-6)}
  [data-catalog] p{color:var(--glass-muted);line-height:1.55}
  [data-catalog] .catalog-description{font-size:1.0625rem}
  [data-catalog] .workspace-actions{gap:var(--spacing-2)}
  [data-catalog] .workspace-actions .btn.glass{padding-inline:clamp(var(--spacing-2),3cqi,var(--spacing-4))}
  [data-catalog] .workspace-section{background:none;padding:var(--spacing-4) 0 0;gap:var(--spacing-4);border:0}
  [data-catalog] .workspace-section h2{font:400 1.5rem/1.25 var(--glass-display);letter-spacing:-.01em}
  [data-catalog] code{font:.8125rem/1.55 var(--glass-mono)}
  [data-catalog] p code{background:var(--glass-low);border-radius:var(--size-radius-xs);padding-inline:var(--spacing-1);color:var(--glass-ink)}
  [data-catalog] .workspace-section pre{background:var(--glass-low);padding:var(--spacing-4);border-radius:var(--size-radius-lg);line-height:1.4}
  .workspace-section ol.catalog-steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr));padding:0;list-style:decimal-leading-zero inside;gap:var(--spacing-4)}
  .workspace-section .catalog-steps li{
    margin:0;padding:var(--spacing-5);background:var(--glass-surface);border:1px solid var(--glass-rim);
    border-radius:var(--size-radius-3xl);font-size:.875rem;line-height:1.5
  }
  .catalog-steps li::marker{font:500 .8125rem/1.5 var(--glass-mono);color:var(--glass-muted)}

  .catalog-rail,.catalog-links{display:grid;align-content:start;min-inline-size:0;margin-block-start:var(--spacing-7)}
  .catalog-rail{grid-template-columns:repeat(auto-fit,minmax(min(100%,10rem),1fr))}
  [data-catalog] nav strong{grid-column:1/-1;color:var(--glass-muted);font-size:.8125rem;padding:var(--spacing-2)}
  [data-catalog] a.navlink{
    background:none;color:var(--glass-ink);border-radius:var(--size-radius-sm);font:500 .875rem/1.4 var(--glass-sans);
    padding:var(--spacing-2);min-block-size:var(--size-target-min);gap:var(--spacing-2);justify-content:start;justify-self:stretch;text-align:start
  }
  [data-catalog] a.navlink[aria-current]{background:var(--glass-low);color:var(--glass-primary);font-weight:600}
  [data-catalog] nav small{font:.75rem/1.5 var(--glass-mono);margin-inline-start:auto}
  [data-catalog] a.catalog-index{
    display:grid;grid-template-columns:minmax(0,1fr) auto;padding:var(--spacing-4);margin-block-start:var(--spacing-4);
    background:var(--glass-surface);border-radius:var(--size-radius-lg);border:1px solid var(--glass-rim)
  }
  [data-catalog] .catalog-index small{grid-column:1/-1;margin:0}
  /* Preserve room for both the category disclosure and the floating header
     when returning to a deep link in the component catalog. */
  @media (width > 64rem) and (height > 30rem){
    :root:has([data-bn-docs]){scroll-padding-block-start:var(--spacing-5)}
  }
  @media (min-width:65rem){
    .workspace[data-catalog]{
      grid-template-columns:15rem minmax(0,45rem) 15rem;column-gap:var(--spacing-7);
      padding-inline:max(var(--spacing-6),var(--spacing-safe-left)) max(var(--spacing-6),var(--spacing-safe-right))
    }
    [data-catalog]>:is(h1,.workspace-kicker,.workspace-stack){grid-column:2}
    [data-catalog] .workspace-kicker{margin-block:var(--spacing-2) var(--spacing-7)}
    .catalog-links,.catalog-rail{grid-row:1/span 3;grid-column:3}
    .catalog-rail{grid-column:1}
    .catalog-rail,.catalog-links{margin:0}
    .catalog-rail a+strong{margin-block-start:var(--spacing-5)}
  }
  @media (min-width:65rem) and (min-height:45rem){
    .catalog-rail,.catalog-links{position:sticky;inset-block-start:6rem;align-self:start}
  }

  .catalog-stage{
    display:grid;justify-items:center;align-content:center;gap:var(--spacing-8);min-block-size:21rem;
    padding:var(--spacing-7) var(--spacing-4);background:var(--glass-grid);
    border:1px solid var(--glass-rim);border-radius:var(--size-radius-3xl);text-align:center
  }
  .catalog-stage [data-busy]{display:grid;justify-items:center;gap:var(--spacing-4)}
  .catalog-stage [data-busy]+[data-busy]{margin-block-start:var(--spacing-5)}
  .catalog-stage .btn.glass{min-block-size:3.5rem;justify-self:center;box-shadow:var(--glass-lift)}
  .catalog-stage .catalog-choice{inline-size:min(100%,11.25rem);min-inline-size:0}
  .catalog-stage .catalog-choice label{padding:0}
  .catalog-stage .num{
    width:1.5rem;height:1.5rem;border-radius:50%;margin:0;background:var(--glass-live-fill);color:var(--glass-live-ink);
    font:500 .75rem/1 var(--glass-mono);font-variant-numeric:tabular-nums
  }
  .catalog-stage p,.catalog-stage p code{font:.75rem/1.5 var(--glass-mono);background:none;padding:0}
  @supports not selector(:has(:checked)){.catalog-stage .catalog-choice{display:none}}
  @supports selector(:has(:checked)){
    .catalog-stage:has([value=ready]:checked) [data-busy=true],.catalog-stage:has([value=busy]:checked) [data-busy=false]{display:none}
    .catalog-stage [data-busy]+[data-busy]{margin:0}
  }
}`;
