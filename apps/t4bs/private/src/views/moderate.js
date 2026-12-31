/* The server and client share the BaseNative review layout, approved
   catalogue and queue. Only the client binds the review actions. */
import { signal, effect } from "@basenative/runtime";
import { followGameLink } from "../bn/route-table.js";
import { bnOperationsHeading, bnOperationsSearch } from "../../../../../libs/basenative/src/operations.js";
import { createOperatorFooter } from "../lib/operator-footer.js";
import { bnAlert, bnButton, h } from "../lib/dom.js";
import { bindText } from "../lib/bind.js";
import { api, errorMessage } from "../lib/api.js";
import { groupCatalogue, renderCatalogueShelf } from "../lib/game.js";
import { bindReviewQueue, renderQueue } from "../lib/review-queue.js";

export function createModerate({ initial, toaster, goHome, onPreview, homeHref, previewHref }) {
  const list      = signal(null);
  const catalogue = signal(null);
  const err       = signal(null);

  const query = signal("");
  let generation = 0;
  const fail = cause => err.set(cause);
  async function load() {
    const run = ++generation;
    err.set(null);
    list.set(null);
    catalogue.set(null);
    try {
      const [pending, approved] = await Promise.all([api.modPending(), api.modCatalogue()]);
      if (run === generation) {
        initial = null;
        list.set(pending);
        catalogue.set(approved);
      }
    } catch (e) {
      if (run === generation) { initial = null; fail(e); }
    }
  }
  load();
  const errAlert = bnAlert({ variant: "error" });
  const errBox = errAlert.el;
  bindText(errAlert.content, () => errorMessage(err()));
  const error = h("div", { "data-bn-region": "error", hidden: () => !err() },
    errBox, bnButton("Try again", { type: "button", variant: "secondary", onClick: load }));

  const queueRoot = h("div", { "data-bn-bind": "moderate-list" });
  effect(() => {
    const items = list();
    // Retain the server layout during the first read. Stale actions are inert.
    const preview = items === null && !err() && !!initial?.pending?.length;
    queueRoot.inert = preview;
    queueRoot.setAttribute("aria-busy", String(preview));
    if (preview) { queueRoot.innerHTML = renderQueue(initial.pending); return; }
    if (err()) { queueRoot.replaceChildren(); return; }
    if (items === null) {
      queueRoot.replaceChildren(h("p", { "data-bn-region": "status", role: "status" }, "Loading submissions…"));
      return;
    }
    queueRoot.innerHTML = renderQueue(items);
  });
  const decision = bindReviewQueue(queueRoot, { reload: load, toaster, fail });

  /* The catalogue — same string helper the SSR template uses, so the
     repaint is byte-identical to the first paint. Preview is a real
     link (works before hydration); after it, the click starts the
     preview round in place instead of a full navigation. */
  const catalogueHost = h("div", { "data-bn-bind": "moderate-catalogue" });
  effect(() => {
    if (err()) { catalogueHost.replaceChildren(); return; }
    const rows = catalogue();
    const preview = rows === null && !!initial?.catalogue?.length;
    catalogueHost.inert = preview;
    catalogueHost.setAttribute("aria-busy", String(preview));
    if (preview) { catalogueHost.innerHTML = renderCatalogueShelf(groupCatalogue(initial.catalogue), previewHref); return; }
    if (rows === null) {
      catalogueHost.replaceChildren(
        h("p", { "data-bn-region": "status", role: "status", "aria-live": "polite" }, "Loading the catalogue…"),
      );
      return;
    }
    if (rows.length === 0) {
      catalogueHost.replaceChildren(h("p", { "data-bn-region": "status" }, "No approved phrases yet."));
      return;
    }
    const term = query().trim().toLowerCase();
    const matches = rows.filter(row => [row.category, row.phrase].some(text => text.toLowerCase().includes(term)));
    if (!matches.length) {
      catalogueHost.replaceChildren(h("p", { "data-bn-region": "status", role: "status" },
        "No matching phrases. Try another category or phrase."));
      return;
    }
    catalogueHost.innerHTML = renderCatalogueShelf(groupCatalogue(matches), previewHref);
    if (term) catalogueHost.querySelector("details").open = true;
  });
  catalogueHost.addEventListener("click", (e) => {
    const a = e.target.closest('a[data-bn-action="preview"]');
    if (!a) return;
    const id = Number(a.dataset.puzzleId);
    if (!Number.isFinite(id)) return;
    followGameLink(() => onPreview(id))(e);
  });

  const search = h("div", { html: bnOperationsSearch("find-phrases", "Find phrases", "Find a phrase or category") });
  search.addEventListener("input", e => query.set(e.target.value));
  const catalogueSection = h("section", {
    "aria-labelledby": "moderate-catalogue-title", "data-bn-region": "catalogue-section",
  },
    h("h2", { id: "moderate-catalogue-title" }, "Catalogue"),
    h("p", { "data-bn": "note" }, "Preview a puzzle without changing daily results or streaks."),
    search, catalogueHost,
  );
  const pendingSection = h("section", {
    "aria-labelledby": "moderate-pending-title", "data-bn-region": "queue",
  },
    h("h2", { id: "moderate-pending-title" }, "Pending submissions"),
    queueRoot,
  );
  return h("main", { id: "main", tabindex: "-1", "aria-labelledby": "moderate-title",
    "data-bn-view": "moderate", "data-bn": "operations" },
    h("div", { html: bnOperationsHeading("moderate-title", "Moderation",
      "Review new phrases and preview the approved catalogue.") }),
    error, decision,
    h("div", { "data-bn": "review-layout", hidden: () => !!err() }, pendingSection, catalogueSection),
    createOperatorFooter("moderation", goHome, homeHref),
  );
}
