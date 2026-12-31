/* Page header — emits the same semantic shape as src/bn/views/header.js
   (SSR template). Score / lives / tokens use <output> (matches SSR);
   user controls live in a real <ul role="list"> with <li> rows. */

import { h, fromHTML, reactiveList } from "../lib/dom.js";
import { followGameLink } from "../bn/route-table.js";
import { iconReference } from "../../../../../libs/basenative/src/icon-reference.js";

export function createHeader({
  href = path => path,
  view,
  user,
  score,
  lives,
  tokens,
  onLogo,
  onHelp,
  onAuth,
  onMod,
  onAdmin,
  onLogout,
}) {
  /* axe `label-content-name-mismatch` — when a control has visible
     text, its accessible name must contain that text. The accessible
     name is "T4BS — today's puzzle" via visible text + sr-only suffix. */
  const logo = h("a", {
    href: href("/"),
    "data-bn-action": "logo",
    onClick: followGameLink(onLogo),
  },
    h("strong", null, "T", h("em", null, "4"), "BS"),
    h("span", { class: "sr-only" }, " — today's puzzle"),
  );

  // Playing-mode stats — <output> matches the SSR <output aria-label="Score"> shape
  const tokenOut = h("output", {
    "data-bn-role": "tokens",
    "aria-label": "Tokens",
    hidden: () => !(view() === "playing" && tokens() > 0),
  }, fromHTML(iconReference("bolt")), () => ` ${tokens()}`);
  const scoreOut = h("output", {
    "data-bn-role": "score",
    "aria-label": "Score",
    text: () => `${score()} pts`,
    hidden: () => view() !== "playing",
  });
  /* Attempts are per word now and live on the board; the header keeps a
     lives slot for parity with the SSR shell but never shows it. */
  const livesOut = h("output", {
    "data-bn-role": "lives",
    "aria-label": () => `${lives()} lives`,
    hidden: () => view() !== "playing" || lives() <= 0,
  });
  reactiveList(livesOut, () => Array.from({ length: lives() }, () => fromHTML(iconReference("heart"))));

  // Off-game user controls — match the SSR <ul role="list"><li>… shape
  const helpItem = h("li", null,
    h("button", {
      type: "button",
      "data-bn-action": "help",
      "aria-label": "How to play",
      onClick: onHelp,
    }, fromHTML(iconReference("help"))),
  );
  const inWorkspace = () => view() === "moderate" || view() === "admin";
  const modItem = h("li", { hidden: () => !(user()?.isModerator || user()?.isAdmin) },
    h("a", { href: href("/moderate"), "aria-label": "Moderation", "aria-current": () => view() === "moderate" ? "page" : null, onClick: followGameLink(onMod) }, () => inWorkspace() ? "Moderation" : "MOD"),
  );
  const adminItem = h("li", { hidden: () => !user()?.isAdmin },
    h("a", { href: href("/admin"), "aria-label": "Game administration", "aria-current": () => view() === "admin" ? "page" : null, onClick: followGameLink(onAdmin) }, () => inWorkspace() ? "Admin" : "ADM"),
  );
  const accountItem = h("li", { hidden: () => !user() },
    h("button", {
      type: "button",
      "data-bn-action": "account",
      onClick: onLogout,
    },
      h("span", { class: "sr-only" }, "Sign out of "),
      () => user()?.handle || "",
    ),
  );
  const authItem = h("li", { hidden: () => !!user() },
    h("button", {
      type: "button",
      "data-bn-action": "auth",
      onClick: onAuth,
    }, "Sign in"),
  );
  const menu = h("ul", { role: "list" }, helpItem, modItem, adminItem, accountItem, authItem);

  const nav = h("nav", { "aria-label": "Tabs primary" },
    logo,
    scoreOut,
    livesOut,
    tokenOut,
    menu,
  );

  return h("header", {
    role: "banner",
    "data-bn-region": "header",
  }, nav);
}
