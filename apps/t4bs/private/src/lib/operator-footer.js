import { fromHTML } from "./dom.js";
import { bnFooter } from "../../../../../libs/basenative/src/components.js";
import { bnAppearance, bnMountAppearance } from "../../../../../libs/basenative/src/appearance.js";
import { iconReference } from "../../../../../libs/basenative/src/icon-reference.js";
import { html, raw } from "../../../../../libs/basenative/src/escape.js";

/** Same footer on first paint and client navigation. Keep the real link
 *  available before hydration and for modified clicks after hydration. */
export function renderOperatorFooter(section) {
  return bnFooter({ wrap: false, content: html`<a href="/" data-bn-action="to-home" data-bn-variant="leave"
    aria-label="Leave ${section} and play today's puzzle">Play today's puzzle ${raw(iconReference('arrow', 18))}</a>${bnAppearance()}` }).s;
}

export function createOperatorFooter(section, returnHome) {
  const footer = fromHTML(renderOperatorFooter(section));
  bnMountAppearance(footer);
  footer.querySelector("a").addEventListener("click", event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    returnHome();
  });
  return footer;
}
