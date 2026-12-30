// The docs home renders the framework catalog. Keep its responsive shell,
// native controls and specimen layouts, and bind their roles to the site kit.
export const DOCS_HOME_CSS = `
:root[data-theme="light"]{color-scheme:light}
:root[data-theme="dark"]{color-scheme:dark}
:root{
  --color-tint-hover:color-mix(in oklab,var(--color-tint) 94%,var(--color-text-on-tint));
  --color-tint-pressed:color-mix(in oklab,var(--color-tint) 88%,var(--color-text-on-tint));
  --color-border-focus:var(--color-focus-ring);
  --font-family:var(--glass-sans);
  --font-family-sans:var(--glass-sans)
}
body>header,body>aside[data-variant="sidebar"],main>aside[data-variant="subnav"],
body>nav[data-variant="app-bar"],body>nav[data-variant="app-bar"]>menu{
  background:var(--glass-pane);border-color:var(--glass-rim);
  -webkit-backdrop-filter:var(--glass-blur);backdrop-filter:var(--glass-blur)
}
header>a[rel="home"]{font:400 1.125rem/1.25 var(--glass-display);color:var(--glass-primary)}
header>a[rel="home"]>svg>rect{fill:var(--color-text-on-tint)}
header>a[rel="home"]>svg>path{fill:var(--color-tint)}
header>a[rel="home"]>svg>path+path{fill:var(--color-tint-pressed)}
aside[data-variant] nav a{border-radius:var(--size-radius-pill)}
aside[data-variant] nav a[aria-current]{
  background:var(--color-tint);color:var(--color-text-on-tint);
  box-shadow:inset 0 0 0 1px var(--color-tint-ring)
}
main>aside[data-variant="subnav"]{--size-sidebar-subnav-header-inline-wide:20rem}
main>aside[data-variant="subnav"]>header{grid-template-columns:minmax(0,1fr)}
main>aside[data-variant="subnav"] search,main>aside[data-variant="subnav"] input{inline-size:100%;max-inline-size:none}
main>aside[data-variant="subnav"] input::placeholder{color:var(--glass-muted);opacity:1;font-size:var(--font-subheadline-size)}
main>figure[data-variant="stacked"]>figcaption>*{min-inline-size:0}
main>figure[data-variant="stacked"]>figcaption>p{color:var(--glass-muted);line-height:1.5}
main>figure[data-variant="stacked"]>figcaption>p:first-child{
  font-family:var(--glass-mono);font-weight:500;color:var(--color-tint-strong)
}
main>figure[data-variant="stacked"]>figcaption>nav{gap:var(--spacing-2)}
@container page (max-width:20rem){
  main>figure[data-variant="stacked"]>figcaption>nav>a{flex:1 1 100%}
  main>figure>figcaption>figure[data-variant="code"]>pre code{font-size:var(--font-footnote-size)}
}
main>section[data-bn-nav]>h2{font-family:var(--glass-display);font-weight:400;color:var(--glass-primary)}
main>section[data-bn-nav]>p,[data-bn-hero-demo-live]>small,body>footer a{color:var(--glass-muted)}
body>footer{background:var(--glass-pane)}
[data-bn-hero-demo],main>figure>figcaption>figure[data-variant="code"],
main>section>figure[data-variant="code"],[data-bn-component-preview],main>aside[data-variant="subnav"]{
  border:1px solid var(--glass-rim);border-radius:var(--size-radius-container);
  box-shadow:var(--glass-shadow)
}
[data-bn-hero-demo],[data-bn-component-preview],figure[data-variant="code"]{background:var(--glass-pane)}
[data-bn-hero-demo]{min-inline-size:0;grid-template-columns:minmax(0,1fr)}
[data-bn-hero-demo-live]{background:var(--glass-low);border-color:var(--glass-rim)}
figure[data-variant="code"]>figcaption,[data-bn-component-preview]>figcaption{
  font-family:var(--glass-mono);background:var(--glass-low);color:var(--glass-muted);
  border-color:var(--glass-rim)
}
[data-bn-component-preview]>figcaption>a,[data-bn-skip-link]{
  display:inline-flex;align-items:center;min-block-size:var(--size-target-min);min-inline-size:var(--size-target-min)
}
[data-bn-component-preview] label:has(>input:is([type="radio"],[type="checkbox"])){min-block-size:var(--size-target-min)}
main>figure>figcaption>nav>a,button[data-variant="primary"]{
  min-block-size:var(--size-target-min);border-radius:var(--size-radius-pill)
}
main>figure>figcaption>nav>a[data-variant="default"]{
  background:var(--glass-pane);border-color:var(--glass-outline);color:var(--glass-ink)
}
main>figure>figcaption>nav>a[data-variant="default"]:hover{background:var(--glass-fill)}
:is(a,button)[data-variant="primary"]{
  --color-border-button:var(--color-tint-ring);
  --color-border-button-hover:var(--color-tint-ring);
  --color-border-button-active:var(--color-tint-ring)
}
figure[data-variant="code"]>pre:focus-visible,aside[data-variant="subnav"] nav a:focus-visible{outline-offset:-2px}
`;
