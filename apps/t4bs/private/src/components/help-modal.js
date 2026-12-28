/* How-to-play — native <dialog> from @basenative/components'
   renderDialog(), holding a renderCard() <article> for the card chrome
   and a renderButton() for the close action. The title accent still
   comes from [data-bn-region="title"][data-tone="help"] and the body
   from [data-bn-region="help-body"] — T4BS's own attribute-driven CSS,
   passed to renderCard()'s `body` slot as-is (not renderDialog()'s
   `title`/`footer` slots) so the layout doesn't shift: this dialog has
   no dynamic content, so there's nothing signal-driven to lose by
   building the whole thing as one string. */

import { effect } from "@basenative/runtime";
import { renderButton, renderCard, renderDialog } from "../lib/bn-components.js";
import { fromHTML } from "../lib/dom.js";
import { iconReference } from "../../../../../libs/basenative/src/icon-reference.js";
import { KEY_STATE_INFO } from "../lib/game.js";

const HELP_CONTENT = `
  <!-- Plain <div>, not <header>: a <header> not nested inside an
       article/aside/main/nav/section computes as a top-level "banner"
       landmark (axe landmark-banner-is-top-level) even while sitting
       inside an open dialog. -->
  <div>
    <h2 id="help-title" data-bn-region="title" data-tone="help">HOW TO PLAY</h2>
    <p data-bn-region="subtitle">One subject. One phrase. No mercy.</p>
  </div>
  <div data-bn-region="help-body">
    <p><b>1 &middot; One category, one phrase. </b>The phrase is hidden, one row of tiles per word. A few tiles start turned over &mdash; those are your anchors, free.</p>
    <p><b>2 &middot; Type a word, press Enter. </b>Pick a word, type letters into its open tiles, press Enter or tap ENTER. Every tile comes back <b data-tone="green">green</b> (right letter, right place &mdash; it locks), <b data-tone="yellow">gold</b> (it&rsquo;s in this word, somewhere else) or dark (not in this word). Your attempts stay on the board, so you reason from the rows above.</p>
    <p><b>3 &middot; Attempts are per word. </b>Three for a short word, four for a middling one, five for a long one. A miss spends one of <em>that word&rsquo;s</em> attempts and nothing else. A word that runs out is <b data-tone="red">busted</b>: it&rsquo;s revealed, it scores nothing, and the round carries on to the rest of the phrase.</p>
    <p><b>4 &middot; The keyboard talks about the word you&rsquo;re on. </b>Every mark on it is about <em>this</em> word and nothing else: placed in this word (${iconReference(KEY_STATE_INFO.green.icon, 16)}), in this word but not placed yet (${iconReference(KEY_STATE_INFO.yellow.icon, 16)}), ruled out of this word (${iconReference(KEY_STATE_INFO.absent.icon, 16)}) &mdash; and a ruled-out key goes dead, so you can&rsquo;t spend an attempt on it twice. The letter bank below the grid is the wider view: those letters are somewhere in the phrase, not necessarily here.</p>
    <p><b data-tone="yellow">5 &middot; Stake a tile. </b>Tap a tile you&rsquo;ve typed before submitting. Right pays double (+10). Wrong costs 5. No attempt is spent for the stake itself.</p>
    <p><b>6 &middot; Clean solves earn a reveal ${iconReference("bolt", 16)}. </b>Solve a word with no misses and you bank a reveal: tap any hidden tile in any open word for a free letter.</p>
    <p><b data-tone="red">7 &middot; ALL IN. </b>Type the whole rest of the phrase in one go. Right: +8 for every tile still hidden. Wrong: every open word is busted. The keyboard goes blank and every key works again &mdash; you&rsquo;re typing all the words at once, and a letter ruled out of one word may be the right letter for another.</p>
    <p><b>8 &middot; Score. </b>+5 per new green, &minus;1 per wrong tile, +10 per word. Par is what a clean solve scores; beat it or don&rsquo;t. One daily puzzle per day: it rolls over at midnight where you are, and everyone playing the same date plays the same phrase &mdash; a Solved board (no busts) grows your streak. A preview from the catalogue never touches the streak.</p>
  </div>
  ${renderButton("Got it", { variant: "primary", attrs: 'data-bn-action="help-close"' })}
`;

/**
 * The help dialog's full markup as a plain string — no signals, no DOM,
 * so it's testable on its own (renderDialog is a pure string renderer).
 * Exported so tests can assert on it without a document.
 */
export function helpDialogHtml() {
  return renderDialog({
    id: "help-dialog",
    modal: true,
    closable: false,
    content: renderCard({ body: HELP_CONTENT }),
  });
}

export function createHelpModal({ open, onClose }) {
  const dlg = /** @type {HTMLDialogElement} */ (fromHTML(helpDialogHtml()));
  /* renderDialog() emits aria-labelledby only for its own `title`
     slot; this dialog keeps its title inside the card (see above), so
     the label is pointed at that h2 here. */
  dlg.setAttribute("aria-labelledby", "help-title");
  dlg.addEventListener("close", onClose);
  dlg.addEventListener("click", (e) => { if (e.target === dlg) onClose(); });
  dlg.querySelector('[data-bn-action="help-close"]').addEventListener("click", onClose);

  effect(() => {
    const isOpen = open();
    // Guard `isConnected`: showModal() throws on a dialog that is not in the document yet.
    if (isOpen && !dlg.open && dlg.isConnected) dlg.showModal();
    else if (!isOpen && dlg.open) dlg.close();
  });

  return dlg;
}
