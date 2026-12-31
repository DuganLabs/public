import { fromHTML } from "./dom.js";
import { followGameLink } from "../bn/route-table.js";
import { bnFooter } from "../../../../../libs/basenative/src/components.js";
import { bnAppearance, bnMountAppearance } from "../../../../../libs/basenative/src/appearance.js";
import { iconReference } from "../../../../../libs/basenative/src/icon-reference.js";
import { html, raw } from "../../../../../libs/basenative/src/escape.js";

/** Same footer on first paint and client navigation. Keep the real link
 *  available before hydration and for modified clicks after hydration. */
export function renderOperatorFooter(section, homeHref = "/") {
  return bnFooter({ wrap: false, content: html`<a href="${homeHref}" data-bn-action="to-home" data-bn-variant="leave"
    aria-label="Leave ${section} and play today's puzzle">Play today's puzzle ${raw(iconReference('arrow', 18))}</a>${bnAppearance()}` }).s;
}

export function createOperatorFooter(section, returnHome, homeHref) {
  const footer = fromHTML(renderOperatorFooter(section, homeHref));
  bnMountAppearance(footer);
  footer.querySelector("a").addEventListener("click", followGameLink(returnHome));
  return footer;
}
