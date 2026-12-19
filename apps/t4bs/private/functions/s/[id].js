/* GET /s/{id} — share landing page.

   Serves HTML with per-share OG/Twitter meta so crawlers (Facebook,
   Twitter, iMessage, Discord, LinkedIn) render the dynamic score card
   from /og/score/{id}.png.

   Real users get an immediate JS redirect to the home page. We deliberately
   do NOT use <meta http-equiv="refresh"> because that interferes with
   crawler scraping on some platforms.
*/

import { d1ShareCards } from "../_shared/d1.js";
import brand from "../../../www/brand/brand.t4bs.json" with { type: "json" };

const esc = (s) => String(s)
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#39;");

/* Shared "wrap" chrome for both the real share landing page below and
   the not-found page — same brand shell so a mangled or typo'd link
   doesn't dead-end on a bare plain-text response with no way back. */
const PAGE_STYLE = `:root{color-scheme:light dark;--color-background:${brand.light.background};--color-background-grouped-2:${brand.light.backgroundGrouped2};--color-text-label:${brand.light.textLabel};--color-text-label-2:${brand.light.textLabel2};--color-border-separator-opaque:${brand.light.borderSeparatorOpaque};--color-tint:${brand.light.tint};--color-text-on-tint:${brand.light.textOnTint};--color-focus-ring:${brand.light.focusRing}}
    @media (prefers-color-scheme: dark){:root{--color-background:${brand.dark.background};--color-background-grouped-2:${brand.dark.backgroundGrouped2};--color-text-label:${brand.dark.textLabel};--color-text-label-2:${brand.dark.textLabel2};--color-border-separator-opaque:${brand.dark.borderSeparatorOpaque};--color-tint:${brand.dark.tint};--color-text-on-tint:${brand.dark.textOnTint};--color-focus-ring:${brand.dark.focusRing}}}
    html,body{margin:0;min-height:100%;background:var(--color-background);color:var(--color-text-label);font-family:-apple-system,BlinkMacSystemFont,"Inter",sans-serif;}
    :focus-visible{outline:2px solid var(--color-focus-ring);outline-offset:2px;border-radius:4px;}
    .wrap{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;gap:18px;padding:24px;text-align:center;box-sizing:border-box;}
    h1{margin:0;font-size:clamp(40px,9vw,96px);letter-spacing:-2px;color:var(--color-tint);font-weight:800;}
    p{margin:0;font-size:18px;color:var(--color-text-label-2);}
    img{display:block;width:min(100%,640px);height:auto;aspect-ratio:1200/630;border-radius:14px;border:1px solid var(--color-border-separator-opaque);}
    a{color:var(--color-tint);text-decoration:none;font-weight:700;}
    a.play{display:inline-block;background:var(--color-tint);color:var(--color-text-on-tint);border-radius:100px;padding:14px 28px;font-size:16px;letter-spacing:.5px;}
    a.skip{position:fixed;top:8px;left:8px;z-index:1000;transform:translateY(-200%);padding:10px 14px;background:var(--color-tint);color:var(--color-text-on-tint);font:600 14px 'DM Sans',system-ui,sans-serif;border-radius:6px;text-decoration:none}
    a.skip:focus{transform:none;outline:2px solid var(--color-text-label);outline-offset:2px}
`;

/* No redirect. This page IS the share: the card image, the category, and
   one button to play today's puzzle. It used to bounce every human to "/"
   the instant JavaScript ran — which also ran inside iOS's link-metadata
   fetcher, so the share sheet and Messages captured the destination of
   the redirect (a bare "t4bs.com") instead of this page's card. */

function notFoundPage(message) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="theme-color" content="${brand.themeColors.dark}" media="(prefers-color-scheme: dark)" />
  <meta name="theme-color" content="${brand.themeColors.light}" media="(prefers-color-scheme: light)" />
  <meta name="color-scheme" content="light dark" />
  <title>Tabs — Link not found</title>
  <meta name="robots" content="noindex" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-light.png" media="(prefers-color-scheme: light)" />
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-dark.png" media="(prefers-color-scheme: dark)" />
  <link rel="icon" href="/favicon.ico" sizes="32x32" />
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
  <link rel="mask-icon" href="/favicon.svg" color="${brand.brand.primary}" />
  <style>${PAGE_STYLE}</style>
</head>
<body>
  <div class="wrap">
    <h1>Tabs</h1>
    <p>${esc(message)}</p>
    <p><a href="/">Play today's puzzle</a></p>
  </div>
</body>
</html>`;
}

export const onRequestGet = async ({ request: _request, env, params }) => {
  const id = String(params.id || "");
  if (!/^[a-z0-9]{4,16}$/i.test(id)) {
    return new Response(notFoundPage("This share link looks broken."), {
      status: 400,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  const card = await d1ShareCards(env.DB).get(id);
  /* Share cards are never removed (no expiry column, no DELETE, no
     cron), so an unknown id can only be one that was never minted — a
     link mangled in transit. Say that; do not claim it aged out (T4-051). */
  if (!card) {
    return new Response(notFoundPage("We couldn't find that share link — it may have been cut short on the way. Ask for it again, or play today's puzzle."), {
      status: 404,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  const origin = env.PUBLIC_ORIGIN || env.RP_ORIGIN || "https://t4bs.com";
  const title = `Tabs — Try this ${card.category} puzzle`;
  const description = card.won
    ? `Someone just solved "${card.category}" for ${card.score} points on Tabs. Think you can match it?`
    : `Someone just played "${card.category}" on Tabs. Your turn — solve the hidden phrase.`;
  const ogImage = `${origin}/og/score/${id}.png`;
  const shareUrl = `${origin}/s/${id}`;
  // If the share card has a puzzle_id, recipients land directly on that
  // puzzle. If not (legacy cards minted before migration 0002), fall back
  // to the lobby.
  /* Always home: the game is one puzzle a day, so whoever opens a share
     link plays TODAY'S puzzle — not the one the sender played. Nobody
     needs the exact link the sender had. */
  const playUrl = "/";

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="theme-color" content="${brand.themeColors.dark}" media="(prefers-color-scheme: dark)" />
  <meta name="theme-color" content="${brand.themeColors.light}" media="(prefers-color-scheme: light)" />
  <meta name="color-scheme" content="light dark" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />

  <!-- Open Graph -->
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:image" content="${esc(ogImage)}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="Tabs — try this ${esc(card.category)} puzzle (last player got ${card.score}pts)" />
  <meta property="og:url" content="${esc(shareUrl)}" />
  <meta property="og:site_name" content="Tabs" />

  <!-- Twitter -->
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(title)}" />
  <meta name="twitter:description" content="${esc(description)}" />
  <meta name="twitter:image" content="${esc(ogImage)}" />
  <meta name="twitter:image:alt" content="Tabs — try this ${esc(card.category)} puzzle" />

  <meta property="og:image:secure_url" content="${esc(ogImage)}" />
  <meta property="og:image:type" content="image/png" />
  <link rel="canonical" href="${esc(shareUrl)}" />
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-light.png" media="(prefers-color-scheme: light)" />
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-dark.png" media="(prefers-color-scheme: dark)" />
  <link rel="icon" href="/favicon.ico" sizes="32x32" />
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
  <link rel="mask-icon" href="/favicon.svg" color="${brand.brand.primary}" />
    <style>${PAGE_STYLE}</style>
</head>
<body>
  <a class="skip" href="#main">Skip to main content</a>
  <main id="main" tabindex="-1" class="wrap">
    <h1>Tabs</h1>
    <img src="${esc(ogImage)}" width="1200" height="630" alt="${esc(card.category)} — ${card.score} points, ${card.won ? "solved" : "played"}" />
    <p>${esc(card.category)} — your turn</p>
    <p><a class="play" href="${esc(playUrl)}">Play today's puzzle</a></p>
  </main>
</body>
</html>`;

  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // Short cache so crawlers re-fetch and pick up any meta corrections.
      "Cache-Control": "public, max-age=300, s-maxage=300",
    },
  });
};
