/* String renderers for the admin tabs (docs/PRD.md §4). Pure — both the
   SSR (src/bn/server/render.js) and the hydrated client (src/views/admin.js)
   call these with the same data, so the first paint and every repaint are
   the same markup. Built on @basenative/components' renderTable /
   renderBadge; every interpolated value is escaped here. */

import { bnField } from "../../../../../libs/basenative/src/components.js";
import { bnAccordion } from "../../../../../libs/basenative/src/accordion.js";
import { raw } from "../../../../../libs/basenative/src/escape.js";
import { bnMetricLabel } from "../../../../../libs/basenative/src/operations.js";
import { renderAlert, renderBadge, renderButton, renderTable } from "./bn-components.js";
import { escapeAttr, escapeText } from "@basenative/runtime/shared/escape";

const pct = (n) => (n === null || n === undefined ? "—" : String(n));

/** The catalogue table. @param {Array<ReturnType<typeof import("../../shared/admin-stats.js").catalogueRow>>} rows */
export function renderCatalogueTable(rows, emptyMessage = "No puzzles yet. Add the first puzzle to start the catalogue.") {
  const metric = (key, label, display = value => escapeText(pct(value))) => ({
    key, label, align: "end", render: (value, row) => bnMetricLabel(label) + display(value, row),
  });
  return renderTable({
    caption: "Puzzles and player results", emptyMessage, attrs: 'data-bn-region="catalogue-table"',
    columns: [
      { key: "phrase", label: "Puzzle", render: (v, r) =>
        `<strong data-bn="record-title" data-bn-cell="phrase">${escapeText(String(v))}</strong>`
        + `<small>#${escapeText(String(r.id))} · ${escapeText(r.category)}${r.suspicious ? ' · <span aria-label="worth a look">Check results</span>' : ""}</small>` },
      metric("par", "Par", (v, r) => escapeText(String(v)) + (r.parIsDerived ? " <small>auto</small>" : "")),
      metric("plays", "Plays"),
      metric("winRateLabel", "Win rate"),
      metric("avgWinScore", "Avg win"),
      { key: "status", label: "Status", render: v => renderBadge(escapeText(String(v)), { variant: v === "approved" ? "success" : "warning" }) },
      { key: "id", label: "Actions", align: "end", render: (v, r) => {
        const id = escapeAttr(String(v));
        const active = r.status !== "retired";
        const action = active ? "Retire" : "Restore";
        return `<div data-bn="button-group">` + renderButton("Edit", { variant: "secondary",
          attrs: `aria-label="Edit puzzle ${id}" data-action="adm-edit" data-id="${id}"` })
          + renderButton(action, { variant: "ghost", attrs: `aria-label="${action} puzzle ${id}" data-action="adm-status" data-id="${id}" data-status="${active ? "retired" : "approved"}"${active ? ' data-destructive="true"' : ''}` })
          + "</div>";
      } },
    ],
    rows,
  });
}

/** The Daily tab: one row per day, a pin control on days from today on.
 *  @param {Array<any>} days from scheduleWindow @param {string} today
 *  @param {Array<{id:number, category:string, phrase:string}>} options */
export function renderScheduleList(days, today, options) {
  const opts = options.map(o => ({
    value: String(o.id), label: o.phrase, secondaryLabel: "#" + o.id + " · " + o.category, stacked: true,
  }));
  const rows = days.map(d => {
    const past = d.day < today;
    const what = d.puzzleId
      ? `<strong>${escapeText(d.phrase ?? d.category ?? "Puzzle")}</strong>`
        + `<small>#${escapeText(String(d.puzzleId))}${d.pinned ? " · pinned" : ""}</small>`
      : `<small>Schedule fills on first play</small>`;
    const result = past || d.day === today
      ? `<small>${escapeText(String(d.plays))} played · ${escapeText(d.winRateLabel)} won</small>`
      : "";
    const pin = past ? "" : !opts.length ? "<small>No approved puzzles available</small>" :
      `<form data-bn-region="day-action" data-day="${escapeAttr(d.day)}">`
      + bnField({ id: `pin-${d.day}`, label: `Pin a puzzle to ${d.day}`, srOnlyLabel: true, type: "select", required: true,
        value: "", options: [{ value: "", label: "Choose puzzle" }, ...opts], attrs: { "data-bn-region": "pin" } })
      + renderButton("Pin", { type: "submit", disabled: true,
        attrs: `aria-label="Pin puzzle for ${escapeAttr(d.day)}"` })
      + `<small data-bn-region="selection" hidden></small>`
      + renderAlert("", { variant: "error", attrs: "hidden" }) + "</form>";
    return `<li data-bn-region="day-row"${d.day === today ? " data-today" : ""}>`
      + `<div><time datetime="${escapeAttr(d.day)}">${d.day === today ? "Today · " : ""}${escapeText(d.day)}</time> ${result}</div>`
      + `<div>${what}</div>${pin}</li>`;
  });
  const list = items => `<ol data-bn-region="schedule" role="list">${items.join("")}</ol>`;
  const past = rows.filter((_, i) => days[i].day < today);
  const upcoming = rows.filter((_, i) => days[i].day >= today);
  return `<div data-bn-region="schedule-window">`
    + (past.length ? bnAccordion({ summary: `Previous days (${past.length})`, content: raw(list(past.reverse())) }) : "")
    + list(upcoming) + "</div>";
}

/** The Stats tab's numbers. @param {ReturnType<typeof import("../../shared/admin-stats.js").statsSummary>} s */
export function renderStatsNumbers(s) {
  const n = (v, label) => `<p data-bn-region="number"><strong>${escapeText(String(v))}</strong><small>${escapeText(label)}</small></p>`;
  const days = (s.days || []).map(d =>
    `<li><time datetime="${escapeAttr(d.day)}">${escapeText(d.day)}</time> ${escapeText(String(d.rounds))} rounds · ${escapeText(String(d.won))} won · ${escapeText(String(d.lost))} lost</li>`).join("");
  return `<div data-bn-region="numbers">`
    + n(s.roundsLast7, "rounds, last 7 days")
    + n(s.rounds, "rounds, all time")
    + n(s.dailyResults, "daily results")
    + n(s.dailyWinRateLabel, "daily win rate")
    + n(s.dailyPlayers, "daily players")
    + n(s.shareCards, "share cards")
    + n(s.puzzles, "puzzles")
    + n(s.pending, "in the queue")
    + n(s.users, "accounts")
    + `</div><ol data-bn-region="rounds-by-day" role="list">${days || "<li>No rounds in the window.</li>"}</ol>`;
}

/** Decided submissions with reasons (T4-021). */
export function renderDecidedList(items) {
  if (!items?.length) return `<p data-bn-region="status">Nothing decided yet.</p>`;
  return `<ul data-bn-region="decided" role="list">${items.map(x =>
    `<li><strong>${escapeText(x.phrase)}</strong> <small>${escapeText(x.category)} · by ${escapeText(x.submittedBy)}</small><br>`
    + `${renderBadge(escapeText(x.status), { variant: x.status === "approved" ? "success" : "error" })} `
    + `<small>${escapeText(x.decidedBy || "?")}${x.reason ? " — " + escapeText(x.reason) : ""}</small></li>`).join("")}</ul>`;
}
