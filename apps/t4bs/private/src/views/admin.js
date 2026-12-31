/* ADMIN view, v2 — the tool for running the game (docs/PRD.md §4).

   One route, five tabs: Catalogue (every puzzle with plays / win rate /
   average winning score; edit, retire, add), Daily (the schedule window;
   pin any puzzle to any future day), Queue (pending submissions, and the
   decided list with reject reasons — T4-021), People (roles, unchanged),
   Stats (the table at the top of the PRD, live).

   Same shape as src/bn/views/admin.js (SSR): <main data-bn-view="admin">
   with @basenative/components' tabs. The string renderers in
   lib/admin-view.js are shared with the SSR, so a repaint here is the
   same markup the server sent. Panels are filled from those renderers
   and wired by event delegation on the panel, which keeps
   the page free of per-row listeners that would leak on every reload. */

import { signal, effect } from "@basenative/runtime";
import { suggestAnchors, validateSubmission } from "../../shared/submission.js";
import { initTabs, renderTabs } from "../lib/bn-components.js";
import { bnOperationsHeading, bnOperationsSearch } from "../../../../../libs/basenative/src/operations.js";
import { bindReviewQueue, renderQueue } from "../lib/review-queue.js";
import { renderAdminUserList } from "@basenative/admin/components";
import { createOperatorFooter } from "../lib/operator-footer.js";
import { bnAlert, bnButton, fromHTML, h } from "../lib/dom.js";
import { bindHidden, bindText } from "../lib/bind.js";
import { api, errorMessage } from "../lib/api.js";
import {
  renderCatalogueTable, renderDecidedList, renderScheduleList, renderStatsNumbers,
} from "../lib/admin-view.js";

const LABELS = {
  search: "Search users by handle…",
  currentSection: "Moderators & admins",
  resultsSection: "Search results",
  none: "none yet — search above to promote someone.",
};

export function createAdmin({ initial, currentHandle, toaster, goLobby, homeHref }) {
  // A late response belongs to the tab that requested it. Only announce
  // errors relevant to the visible panel, including Daily's puzzle list.
  const active = signal("catalogue");
  const errors = {
    catalogue: signal(null), edit: signal(null), daily: signal(null), queue: signal(null),
    people: signal(null), search: signal(null), stats: signal(null),
  };
  const fail = key => e => errors[key].set(errorMessage(e?.data?.detail || e?.message || e));
  const activeError = () => {
    const id = active();
    if (id === "catalogue") return errors.catalogue() || errors.edit();
    if (id === "daily") {
      if (errors.catalogue()) return "Could not load the catalogue. " + errors.catalogue();
      if (errors.daily()) return "Daily schedule unavailable. " + errors.daily();
    }
    if (id === "people") return errors.people() || errors.search();
    return errors[id]();
  };
  const errAlert = bnAlert({ variant: "error" });
  bindText(errAlert.content, () => activeError() || "");
  bindHidden(errAlert.el, () => !activeError());
  const retryBtn = bnButton("Try again", {
    variant: "secondary",
    type: "button",
    attrs: 'data-bn-action="adm-retry"',
    onClick: () => retry(),
  });
  bindHidden(retryBtn, () => !activeError());
  const errRegion = h("div", { "data-bn-region": "error" }, errAlert.el, retryBtn);

  /* ── Catalogue ────────────────────────────────────────────────────── */
  const catalogue = signal(null);
  const query = signal("");
  const page = signal(0);
  const pageSize = 20;
  const filter = h("div", { html: bnOperationsSearch("find-puzzles", "Find puzzles", "Phrase, category or #") });
  const count = h("span");
  const confirmation = h("span");
  const summary = h("p", { "data-bn": "note", role: "status" }, confirmation, count);
  const previous = bnButton("Previous", { variant: "secondary", onClick: () => page.set(page() - 1) });
  const next = bnButton("Next", { variant: "secondary", onClick: () => page.set(page() + 1) });
  const pager = h("nav", { "data-bn": "button-group", "aria-label": "Catalogue pages" }, previous, next);
  let opener;
  function begin(row, button) {
    if (!editForm.hidden) {
      f.category.focus();
      return;
    }
    confirmation.textContent = "";
    opener = button;
    add.disabled = true;
    catTable.inert = true;
    editing.set(row);
    editForm.hidden = false;
    f.category.focus();
  }
  const add = bnButton("Add puzzle", { type: "button", variant: "primary", onClick: () => begin(null, add) });
  const toolbar = h("div", { "data-bn": "toolbar" }, filter.firstElementChild, add);
  toolbar.addEventListener("input", e => { page.set(0); query.set(e.target.value); });
  const editing = signal(null);           // a catalogue row, or null
  const matching = (rows, term) => rows.filter(row => [row.category, row.phrase, "#" + row.id]
    .some(value => value.toLowerCase().includes(term)));
  // Confirm a write from a fresh catalogue read. Retry only that read,
  // never an Add or Edit whose acknowledgement already came back.
  let pendingSave = null;
  function matchesSave(row, expected) {
    return row.category === expected.category && row.phrase === expected.phrase &&
      (expected.par === null ? row.parIsDerived : !row.parIsDerived && row.par === expected.par) &&
      row.anchors.length === expected.anchors.length && row.anchors.every(({ wi, li }, index) =>
        expected.anchors[index].wi === wi && expected.anchors[index].li === li);
  }
  let catalogueRead = 0;
  async function loadCatalogue() {
    const read = ++catalogueRead;
    confirmation.textContent = "";
    errors.catalogue.set(null);
    errors.edit.set(null);
    try {
      const rows = await api.adminCatalogue();
      if (read !== catalogueRead) return;
      const saved = pendingSave;
      if (saved) {
        const savedId = saved.id;
        let index = matching(rows, query().trim().toLowerCase()).findIndex(row => row.id === savedId);
        if (index < 0) {
          index = rows.findIndex(row => row.id === savedId);
          if (index < 0) throw new Error("Puzzle unavailable");
          toolbar.querySelector("input").value = "";
          query.set("");
        }
        page.set(Math.floor(index / pageSize));
      }
      catalogue.set(rows);
      if (saved) {
        const { id } = saved;
        const verified = matchesSave(rows.find(row => row.id === id), saved);
        pendingSave = null;
        add.disabled = false;
        if (verified) confirmation.textContent = `Puzzle #${id} ${saved.created ? "added" : "saved"}. `;
        else errors.edit.set(`Puzzle #${id} has different details in the catalogue. Review it before editing again.`);
        if (active() === "catalogue") catTable.querySelector(`[data-action="adm-edit"][data-id="${id}"]`)?.focus();
      }
    } catch (e) {
      if (read !== catalogueRead) return;
      if (!pendingSave) return fail("catalogue")(e);
      catalogue.set(null);
      errors.catalogue.set(`Could not confirm puzzle #${pendingSave.id}. Try again to refresh the catalogue without resubmitting.`);
      if (active() === "catalogue") retryBtn.focus();
    }
  }

  const catTable = h("div", { "data-bn-region": "scroll" });
  effect(() => {
    // The confirmation belongs to these results, not a later filter or edit.
    confirmation.textContent = "";
    const rows = catalogue();
    const term = query().toLowerCase().trim();
    if (rows || errors.catalogue()) initial = null;
    if (initial?.catalogue?.length && !rows) {
      pager.hidden = true;
      count.textContent = "Refreshing the catalogue…";
      catTable.inert = true;
      catTable.setAttribute("aria-busy", "true");
      catTable.innerHTML = renderCatalogueTable(initial.catalogue.slice(0, pageSize));
      return;
    }
    if (catTable.hasAttribute("aria-busy")) {
      catTable.removeAttribute("aria-busy");
      catTable.inert = !editForm.hidden;
    }
    if (!rows) {
      pager.hidden = true;
      count.textContent = errors.catalogue() ? "" : "Loading the catalogue…";
      catTable.replaceChildren();
      return;
    }
    const matches = matching(rows, term);
    const index = Math.min(Math.max(0, page()), Math.max(0, Math.ceil(matches.length / pageSize) - 1));
    const offset = index * pageSize;
    const shown = matches.slice(offset, offset + pageSize);
    const total = matches.length;
    count.textContent = total ? (total > pageSize ? `${offset + 1}–${offset + shown.length} of ` : "")
      + total + (total === 1 ? " puzzle" : " puzzles") + (term ? " found" : " in the catalogue") : "";
    previous.disabled = index === 0;
    next.disabled = total <= offset + pageSize;
    pager.hidden = total <= pageSize;
    catTable.innerHTML = renderCatalogueTable(shown, term ? "No matching puzzles. Try a different phrase or category." : undefined);
  });
  catTable.addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-action]");
    if (!btn) return;
    const id = Number(btn.dataset.id);
    if (btn.dataset.action === "adm-edit") {
      const row = (catalogue() || []).find(r => r.id === id);
      if (row) begin(row, btn);
    } else if (btn.dataset.action === "adm-status") {
      const status = btn.dataset.status;
      if (status === "retired" && !window.confirm(`Retire #${id}? It stops being offered; nothing is deleted.`)) return;
      if (btn.disabled) return;
      btn.disabled = true;
      try {
        await api.adminEditPuzzle(id, { status });
        toaster(status === "retired" ? "Puzzle retired" : "Puzzle restored", "good");
        await loadCatalogue();
        catTable.querySelector(`[data-action="adm-status"][data-id="${id}"]`)?.focus();
      } catch (e2) { fail("edit")(e2); } finally { btn.disabled = false; }
    }
  });

  /* Edit / add form. One form, two modes: `editing` set → PATCH that row;
     null → POST a new puzzle. Anchors are a compact "wi:li, wi:li" field
     because that is how the seed stores them and an admin editing par is
     not going to want a tile picker in the way. */
  const f = {
    category: h("input", { type: "text", name: "category", required: "", maxlength: "30" }),
    phrase:   h("input", { type: "text", name: "phrase", required: "", maxlength: "60", autocapitalize: "characters" }),
    anchors:  h("input", { type: "text", name: "anchors", placeholder: "0:0, 2:1" }),
    par:      h("input", { type: "number", name: "par", min: "1", step: "1", placeholder: "Automatic" }),
  };
  const formTitle = h("h2", { id: "puzzle-editor", "data-bn-span": "2" });
  bindText(formTitle, () => editing() ? `Edit puzzle #${editing().id}` : "Add a puzzle");
  effect(() => {
    const r = editing();
    f.category.value = r?.category ?? "";
    f.phrase.value = r?.phrase ?? "";
    f.anchors.value = r ? r.anchors.map(a => `${a.wi}:${a.li}`).join(", ") : "";
    f.par.value = r && !r.parIsDerived ? String(r.par) : "";
  });
  const parseAnchors = (s) => s.split(",").map(x => x.trim()).filter(Boolean).map(x => {
    const [wi, li] = x.split(":").map(Number); return { wi, li };
  });
  const save = bnButton("Save", { variant: "primary", type: "submit", attrs: 'data-bn-action="adm-save"' });
  function dismiss() {
    editForm.hidden = true;
    add.disabled = pendingSave !== null;
    catTable.inert = catTable.hasAttribute("aria-busy");
    editing.set(null);
    editForm.reset();
    for (const field of Object.values(f)) field.setCustomValidity("");
    if (!pendingSave && active() === "catalogue") (opener?.isConnected ? opener : add).focus();
  }
  const cancel = bnButton("Cancel", { variant: "ghost", type: "button", onClick: dismiss });
  const editForm = h("form", { "data-bn-region": "edit-form", "aria-labelledby": "puzzle-editor" },
    formTitle,
    h("label", null, "Category", f.category),
    h("label", null, "Phrase", f.phrase),
    h("label", null, "Anchors", f.anchors),
    h("label", null, "Par", f.par),
    h("p", { "data-bn": "note", "data-bn-span": "2" },
      "Anchors use word and letter positions starting at 0. Leave anchors or par blank for automatic values."),
    h("div", { "data-bn": "button-group", "data-bn-span": "2" }, save, cancel),
  );
  editForm.hidden = true;
  editForm.addEventListener("keydown", e => {
    if (e.key === "Escape" && !save.disabled) { e.preventDefault(); dismiss(); }
  });
  editForm.addEventListener("input", () => {
    // A phrase change can also make a previously invalid anchor valid.
    for (const field of Object.values(f)) field.setCustomValidity("");
  });
  editForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (save.disabled) return;
    if (f.anchors.value.trim() && !/^\d+:\d+(?:\s*,\s*\d+:\d+)*$/.test(f.anchors.value.trim())) {
      f.anchors.setCustomValidity("Use word:letter pairs such as 0:0, 2:1.");
      f.anchors.reportValidity();
      return;
    }
    const fields = {
      category: f.category.value.trim(),
      phrase: f.phrase.value.trim(),
      par: f.par.value === "" ? null : Number(f.par.value),
    };
    const anchors = parseAnchors(f.anchors.value);
    const checked = validateSubmission({ ...fields, anchors: anchors.length ? anchors : suggestAnchors(fields.phrase) });
    if (checked.error) {
      const [field, message] = checked.error.includes("anchor")
        ? [f.anchors, "Choose letters in this phrase, or leave Anchors blank for automatic letters."]
        : checked.error === "bad-category"
          ? [f.category, "Use 2 to 30 letters, spaces or an ampersand. Start with a letter."]
          : [f.phrase, "Use 2 to 10 words of 2 to 10 letters each, up to 36 letters in total."];
      field.setCustomValidity(message);
      field.reportValidity();
      return;
    }
    // [] explicitly requests automatic letters, including when editing.
    fields.anchors = anchors;
    save.disabled = cancel.disabled = add.disabled = true;
    catTable.inert = true;
    try {
      const row = editing();
      const result = row ? await api.adminEditPuzzle(row.id, fields) : await api.adminAddPuzzle(fields);
      if (!Number.isSafeInteger(result?.id) || result.id <= 0 || (row && row.id !== result.id)) {
        throw new Error("Check the catalogue before saving again.");
      }
      pendingSave = { ...checked.normalized, id: result.id, par: fields.par, created: !row };
      dismiss();
      catalogue.set(null);
      await loadCatalogue();
    } catch (e2) { fail("edit")(e2); } finally {
      save.disabled = cancel.disabled = false;
    }
  });

  /* ── Daily ────────────────────────────────────────────────────────── */
  const schedule = signal(null);
  const loadSchedule = () => {
    errors.daily.set(null);
    return api.adminSchedule(14, 30).then(schedule.set).catch(fail("daily"));
  };
  const daily = h("div", { "data-bn-region": "tab-body" });
  // Acknowledging one date must not commit or discard a different date's choice.
  const drafts = new Map();
  function showChoice(form) {
    const draft = drafts.get(form.dataset.day);
    const select = form.querySelector("select");
    const button = form.querySelector('button[type="submit"]');
    const preview = form.querySelector("small");
    const alert = form.querySelector('[data-bn="alert"]');
    select.value = draft?.id ?? "";
    select.disabled = !!draft?.pending;
    button.disabled = !select.value;
    button.setAttribute("aria-disabled", String(button.disabled || select.disabled));
    button.textContent = select.disabled ? "Saving…" : "Pin";
    preview.hidden = !select.value;
    preview.textContent = select.value ? "Selected " + select.selectedOptions[0].label : "";
    alert.hidden = !draft?.error;
    alert.querySelector('[data-bn="alert-content"]').textContent = draft?.error ?? "";
  }
  effect(() => {
    const s = schedule();
    const rows = catalogue();
    if (errors.daily() || errors.catalogue()) { daily.replaceChildren(); return; }
    if (!s || !rows) { daily.innerHTML = `<p data-bn-region="status" role="status">Loading the schedule…</p>`; return; }
    if (!Array.isArray(s.days) || !s.days.length) {
      daily.innerHTML = `<p data-bn-region="status" role="status">No dates are available to schedule.</p>`;
      return;
    }
    const options = rows.filter(r => r.status === "approved");
    const focused = daily.contains(document.activeElement) && document.activeElement;
    const history = daily.querySelector("details");
    // Build the escaped list in the template adapter before attaching it.
    // WebKit reports a style violation per native select during live parsing.
    daily.replaceChildren(
      h("h2", null, "Daily schedule"),
      h("p", { "data-bn": "note" }, "Choose a puzzle, then select Pin to save it for that date."),
      fromHTML(renderScheduleList(s.days, s.today, options)),
    );
    const previous = daily.querySelector("details");
    if (previous && history) previous.open = history.open;
    if (focused && focused === history?.querySelector("summary")) previous?.querySelector("summary").focus();
    for (const form of daily.querySelectorAll("form")) {
      const day = form.dataset.day;
      const draft = drafts.get(day);
      if (draft && !draft.pending && !options.some(r => String(r.id) === draft.id)) drafts.delete(day);
      if (draft) showChoice(form);
      if (focused && focused.form?.dataset.day === day) {
        const button = form.querySelector('button[type="submit"]');
        const target = focused.matches('button[type="submit"]') && !button.disabled ? button :
          form.querySelector('[data-bn-picker-trigger]') || form.querySelector("select");
        target.focus({ preventScroll: true });
      }
    }
  });
  daily.addEventListener("change", e => {
    const form = e.target.form;
    if (!form || drafts.get(form.dataset.day)?.pending) return;
    if (e.target.value) drafts.set(form.dataset.day, { id: e.target.value });
    else drafts.delete(form.dataset.day);
    showChoice(form);
  });
  daily.addEventListener("submit", async e => {
    e.preventDefault();
    const form = e.target;
    const day = form.dataset.day;
    const draft = drafts.get(day);
    if (!draft || draft.pending || draft.id !== form.querySelector("select").value) return;
    const puzzle = catalogue()?.find(r => r.status === "approved" && String(r.id) === draft.id);
    if (!puzzle) return;
    draft.pending = true;
    draft.error = "";
    showChoice(form);
    try {
      const saved = await api.adminPin(day, Number(draft.id));
      if (saved?.pinned !== true || saved.day !== day || saved.puzzleId !== Number(draft.id)) {
        throw new Error("unconfirmed");
      }
    } catch (error) {
      draft.pending = false;
      draft.error = error.message === "day-in-past" ? "That date has passed. Choose a later day."
        : error.message === "puzzle-not-found" ? "This puzzle is no longer available. Choose another puzzle."
        : "Could not confirm the pin for " + day + ". Check the schedule before retrying.";
      for (const current of daily.querySelectorAll("form")) if (current.dataset.day === day) showChoice(current);
      return;
    }
    drafts.delete(day);
    const current = schedule();
    schedule.set({ ...current, days: current.days.map(d => d.day !== day ? d :
      { ...d, pinned: true, puzzleId: Number(draft.id), category: puzzle.category, phrase: puzzle.phrase }) });
    toaster(`Puzzle #${draft.id} pinned for ${day}`, "good");
  });

  /* ── Queue ────────────────────────────────────────────────────────── */
  const pending = signal(null);
  const decided = signal(null);
  const loadQueue = () => {
    // A just-approved submission must stay out of reach during a retry.
    pending.set(null);
    decided.set(null);
    errors.queue.set(null);
    // Never present a half-updated queue if one of these reads fails.
    return Promise.all([api.modPending(), api.modDecided()])
      .then(([rows, history]) => { pending.set(rows); decided.set(history); })
      .catch(fail("queue"));
  };
  const queue = h("div", { "data-bn-region": "tab-body" });
  effect(() => {
    const p = pending(), d = decided();
    if (errors.queue()) { queue.replaceChildren(); return; }
    queue.innerHTML = "<h2>Pending submissions</h2>" + (p === null ? `<p data-bn-region="status" role="status">Loading the queue…</p>`
      : renderQueue(p))
      + `<h2>Recent decisions</h2>` + (d === null ? "" : renderDecidedList(d));
  });
  const decision = bindReviewQueue(queue, {
    reload: () => Promise.all([loadQueue(), loadCatalogue()]), toaster, fail: fail("queue"),
  });

  /* ── People (unchanged behaviour) ─────────────────────────────────── */
  const elevated = signal(null);
  const q = signal("");
  const results = signal(null);
  const loadElevated = () => {
    errors.people.set(null);
    return api.modUsers("").then(elevated.set).catch(fail("people"));
  };
  let searchVersion = 0;
  function searchUsers(term) {
    const version = ++searchVersion;
    errors.search.set(null);
    return api.modUsers(term).then(rows => {
      if (version === searchVersion) results.set(rows);
    }).catch(e => { if (version === searchVersion) fail("search")(e); });
  }
  let timer = null;
  effect(() => {
    const term = q().trim();
    if (timer) clearTimeout(timer);
    searchVersion++;
    errors.search.set(null);
    results.set(null);
    if (term) timer = setTimeout(() => searchUsers(term), 200);
  });
  async function setRole(u, role) {
    if (u.handle === currentHandle && role === "user") {
      if (!window.confirm("Demote yourself? You'll lose access immediately.")) return;
    }
    try {
      await api.modPromote(u.id, role);
      toaster(role === "user" ? "DEMOTED" : role.toUpperCase(), role === "user" ? "bad" : "great");
      loadElevated();
      const term = q().trim();
      if (term) searchUsers(term);
    } catch (e2) { fail("people")(e2); }
  }
  const search = h("input", {
    class: "bn-admin-search", type: "search", placeholder: LABELS.search, "aria-label": LABELS.search,
    autocorrect: "off", autocapitalize: "off", onInput: (e) => q.set(e.target.value),
  });
  const lists = h("section", { "aria-label": LABELS.currentSection });
  effect(() => {
    const r = results(), u = elevated();
    /* Error first, then null-means-loading — the order moderate.js uses.
       Checking `u === null` alone left "loading…" up forever when the
       first request failed (T4-052). */
    if (errors.people()) { lists.replaceChildren(); return; }
    if (u === null) { lists.innerHTML = `<p data-bn-region="status" role="status" aria-live="polite">loading…</p>`; return; }
    const tmp = document.createElement("div");
    tmp.innerHTML = renderAdminUserList({
      users: u, results: r, query: "", currentHandle: currentHandle || "",
      labels: LABELS, actionHandler: "adm-set-role", searchHandler: "adm-search",
    });
    const bn = tmp.firstElementChild;
    bn?.querySelector(".bn-admin-search-wrap")?.remove();
    lists.innerHTML = bn ? bn.innerHTML : "";
  });
  lists.addEventListener("click", (e) => {
    const btn = e.target.closest('button[data-action="adm-set-role"]');
    if (!btn) return;
    const all = [...(elevated() || []), ...(results() || [])];
    const user = all.find(x => x.id === btn.dataset.userId) || { id: btn.dataset.userId, handle: btn.dataset.handle, role: "" };
    setRole(user, btn.dataset.role);
  });
  const people = h("div", { "data-bn-region": "tab-body" },
    h("section", { class: "bn-admin", "aria-label": "Moderator administration" },
      h("label", { class: "bn-admin-search-wrap" }, h("span", { class: "bn-sr-only" }, LABELS.search), search),
      lists,
    ),
  );

  /* ── Stats ────────────────────────────────────────────────────────── */
  const stats = signal(null);
  const loadStats = () => {
    errors.stats.set(null);
    return api.adminStats().then(stats.set).catch(fail("stats"));
  };
  const statsEl = h("div", { "data-bn-region": "tab-body" });
  effect(() => {
    const s = stats();
    if (!s && errors.stats()) { statsEl.replaceChildren(); return; }
    statsEl.innerHTML = s ? "<h2>Game activity</h2>" + renderStatsNumbers(s) : `<p data-bn-region="status" role="status">Loading the numbers…</p>`;
  });

  /* ── Tabs ─────────────────────────────────────────────────────────── */
  const tabsHost = h("div", { html: renderTabs({
    id: "admin-tabs", label: "Game administration",
    attrs: 'data-bn-region="admin-tabs"',
    tabs: [
      { id: "catalogue", label: "Catalogue" },
      { id: "daily", label: "Daily" },
      { id: "queue", label: "Queue" },
      { id: "people", label: "People" },
      { id: "stats", label: "Stats" },
    ],
  }) });
  const panel = (id) => tabsHost.querySelector(`#admin-tabs-panel-${id}`);
  panel("catalogue").append(h("div", { "data-bn-region": "tab-body" },
    toolbar, editForm, summary, catTable, pager));
  panel("daily").append(daily);
  panel("queue").append(queue);
  panel("people").append(people);
  panel("stats").append(statsEl);

  /* Each tab loads what it shows the first time it is opened; the
     catalogue loads at once because it is the landing tab and the Daily
     tab's pin options come from it. */
  const loaded = new Set();
  const LOADERS = { catalogue: loadCatalogue, daily: loadSchedule, queue: loadQueue, people: loadElevated, stats: loadStats };
  const loadFor = (id) => {
    if (id !== "catalogue") confirmation.textContent = "";
    active.set(id);
    if (loaded.has(id)) return;
    loaded.add(id);
    LOADERS[id]?.();
  };
  // Retry reads only. Never repeat a pin, moderation decision or role change.
  function retry() {
    const id = active();
    if (document.activeElement === retryBtn) tabsHost.querySelector('[role="tab"][aria-selected="true"]')?.focus();
    if (id === "daily" && errors.catalogue()) loadCatalogue();
    if (id === "people" && errors.search() && q().trim()) searchUsers(q().trim());
    if (errors[id]() || (id === "catalogue" && errors.edit())) LOADERS[id]();
  }
  loadFor("catalogue");
  queueMicrotask(() => {
    const root = tabsHost.querySelector('[data-bn="tabs"]');
    if (root) initTabs(root, { onChange: (id) => loadFor(id) });
  });

  return h("main", { id: "main", tabindex: "-1", "aria-labelledby": "admin-title",
    "data-bn-view": "admin", "data-bn": "operations" },
    h("div", { html: bnOperationsHeading("admin-title", "Game administration",
      "Manage puzzles, the daily schedule and team access.") }),
    errRegion, decision, tabsHost,
    createOperatorFooter("admin", goLobby, homeHref),
  );
}
