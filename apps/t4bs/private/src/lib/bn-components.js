/**
 * BaseNative 3.x component rendering helpers for T4BS.
 *
 * @basenative/components 3.x replaced legacy string renderers with Holy
 * Trinity component definitions ({ name, root, create, template, styles }).
 * This module delegates state, defaults, and accessibility roles to the 3.x
 * component create() view models while emitting the [data-bn="..."] hooks
 * styled by the imported component styles and src/styles.css,
 * keeping the browser bundle small (no node-html-parser in client chunks).
 */

import { dismissButton, iconReference } from "../../../../../libs/basenative/src/icon-reference.js";
import { button } from "@basenative/components/button";
import { alert } from "@basenative/components/alert";
import { badge } from "@basenative/components/badge";
import { card } from "@basenative/components/card";
import { dialog } from "@basenative/components/dialog";
import { accordion } from "@basenative/components/accordion";
import { table } from "@basenative/components/table";
import { tabs } from "@basenative/components/tabs";
import { nextId } from "@basenative/components/ids";
import { escapeAttr, escapeText } from "@basenative/runtime/shared/escape";

/**
 * @param {{ variant?: string, width?: string, height?: string, lines?: number, attrs?: string }} [opts]
 */
export function renderSkeleton(opts = {}) {
  const variant = opts.variant ?? "text";
  const width = opts.width ?? "100%";
  const height = opts.height ?? (variant === "circle" ? width : "1rem");
  const count = Math.max(1, opts.count ?? opts.lines ?? 1);
  const item = (w) => `<div data-bn="skeleton" data-variant="${escapeAttr(variant)}" data-width="${escapeAttr(w)}" data-height="${escapeAttr(height)}" aria-hidden="true"${extra(opts.attrs)}></div>`;
  if (count === 1) return item(width);
  return Array.from({ length: count }, () => item(width)).join("");
}

const extra = (attrs) => (attrs ? " " + String(attrs).trim() : "");

/**
 * @param {string} label
 * @param {{ variant?: string, size?: string, type?: "button"|"submit"|"reset", disabled?: boolean, attrs?: string }} [opts]
 */
export function renderButton(label, opts = {}) {
  const vm = button.create({
    label: label || " ",
    // Both SSR and interactive callers still use the legacy secondary name.
    variant: opts.variant === "secondary" ? "default" : opts.variant ?? "primary",
    type: opts.type ?? "button",
    disabled: Boolean(opts.disabled),
  });
  const size = opts.size ?? "md";
  const dis = vm.isDisabled() ? " disabled" : "";
  return `<button data-bn="button" data-variant="${escapeAttr(vm.variant())}" data-size="${escapeAttr(size)}" type="${escapeAttr(vm.type())}"${dis}${extra(opts.attrs)}>${label}</button>`;
}

/**
 * @param {string} content
 * @param {{ variant?: string, title?: string, dismissible?: boolean, attrs?: string }} [opts]
 */
export function renderAlert(content, opts = {}) {
  const variant = opts.variant ?? "info";
  const vm = alert.create({
    title: opts.title || " ",
    body: " ",
    variant: variant === "error" ? "danger" : variant,
  });
  const titleHtml = opts.title ? `<strong data-bn="alert-title">${escapeText(opts.title)}</strong>` : "";
  return `<div data-bn="alert" data-variant="${escapeAttr(variant)}" role="${escapeAttr(variant === "error" || variant === "danger" || variant === "warning" ? "alert" : vm.role())}"${extra(opts.attrs)}>${titleHtml}<span data-bn="alert-content">${content}</span></div>`;
}

/**
 * @param {string} label
 * @param {{ variant?: string, attrs?: string }} [opts]
 */
export function renderBadge(label, opts = {}) {
  const vm = badge.create({
    label: label || " ",
    variant: opts.variant ?? "default",
  });
  return `<span data-bn="badge" data-variant="${escapeAttr(vm.variant())}"${extra(opts.attrs)}>${label}</span>`;
}

/**
 * @param {{ header?: string, body?: string, content?: string, footer?: string, variant?: string, attrs?: string }} [opts]
 */
export function renderCard(opts = {}) {
  const vm = card.create({
    title: opts.header || " ",
    body: " ",
    variant: opts.variant ?? "default",
  });
  const headerHtml = opts.header ? `<header data-bn="card-header">${opts.header}</header>` : "";
  const bodyHtml = opts.body ?? opts.content ?? "";
  const footerHtml = opts.footer ? `<footer data-bn="card-footer">${opts.footer}</footer>` : "";
  return `<article data-bn="card" data-variant="${escapeAttr(vm.variant())}"${extra(opts.attrs)}>${headerHtml}<div data-bn="card-body">${bodyHtml}</div>${footerHtml}</article>`;
}

/**
 * @param {{ id?: string, title?: string, description?: string, content?: string, footer?: string, modal?: boolean, closable?: boolean, attrs?: string }} [opts]
 */
export function renderDialog(opts = {}) {
  const id = opts.id || nextId("dialog");
  const vm = dialog.create({
    id,
    title: opts.title || " ",
    body: opts.description || " ",
  });
  const closable = opts.closable !== false;
  const modal = opts.modal !== false;
  const size = opts.size ?? "default";
  const openAttr = opts.open ? " open" : "";
  const modalAttrs = modal ? ' aria-modal="true" data-modal="true"' : ' data-modal="false"';
  const rawTitleId = typeof vm.titleId === 'function' ? vm.titleId() : vm.titleId;
  const titleId = rawTitleId || `${id}-title`;
  const labelledBy = opts.title ? ` aria-labelledby="${escapeAttr(titleId)}"` : "";
  const describedBy = opts.description ? ` aria-describedby="${escapeAttr(id)}-description"` : "";
  const headerHtml = `<div data-bn="dialog-header">${opts.title ? `<h2 data-bn="dialog-title" id="${escapeAttr(titleId)}">${escapeText(opts.title)}</h2>` : ""}${closable ? dismissButton("dialog") : ""}</div>`;
  const descHtml = opts.description ? `<p data-bn="dialog-description" id="${escapeAttr(id)}-description">${escapeText(opts.description)}</p>` : "";
  const bodyHtml = `<div data-bn="dialog-body">${descHtml}${opts.content ?? ""}</div>`;
  const footerHtml = opts.footer ? `<div data-bn="dialog-footer">${opts.footer}</div>` : "";
  return `<dialog data-bn="dialog" data-size="${escapeAttr(size)}" id="${escapeAttr(id)}"${openAttr}${modalAttrs}${labelledBy}${describedBy}${extra(opts.attrs)}>${headerHtml}${bodyHtml}${footerHtml}</dialog>`;
}

/**
 * @param {{ id?: string, items?: Array<{ id?: string, title: string, content: string, open?: boolean }>, attrs?: string }} [opts]
 */
export function renderAccordion(opts = {}) {
  const id = opts.id || nextId("accordion");
  const items = opts.items ?? [];
  const exclusiveName = opts.multiple ? "" : ` name="${escapeAttr(id)}"`;
  const itemsHtml = items.map((item) => {
    const vm = accordion.create({
      summary: item.title,
      bodyHtml: item.content,
      open: Boolean(item.open),
    });
    const openAttr = vm.open() ? " open" : "";
    const itemId = item.id ? ` id="${escapeAttr(item.id)}"` : "";
    return `<details data-bn="accordion-item"${exclusiveName}${itemId}${openAttr}><summary data-bn="accordion-header">${escapeText(vm.summary())}${iconReference("down")}</summary><div data-bn="accordion-content">${vm.bodyHtml()}</div></details>`;
  }).join("");
  return `<div data-bn="accordion" id="${escapeAttr(id)}"${extra(opts.attrs)}>${itemsHtml}</div>`;
}

/**
 * @param {{ caption?: string, emptyMessage?: string, columns?: Array<{ key: string, label: string, align?: string, render?: (v: any, r: any) => string }>, rows?: Array<Record<string, any>>, attrs?: string }} [opts]
 */
export function renderTable(opts = {}) {
  const columns = opts.columns ?? [];
  const rows = opts.rows ?? [];
  const vm = table.create({
    columns: columns.map((c) => c.label),
    rows: [],
    caption: opts.caption,
  });
  const captionHtml = vm.hasCaption() ? `<caption>${escapeText(vm.caption())}</caption>` : "";
  const theadHtml = `<thead><tr>${columns.map((c) => `<th scope="col"${c.align ? ` data-align="${escapeAttr(c.align)}"` : ""}>${escapeText(c.label)}</th>`).join("")}</tr></thead>`;
  let tbodyHtml;
  if (!rows.length) {
    tbodyHtml = `<tbody><tr><td data-bn="table-empty" colspan="${Math.max(1, columns.length)}">${escapeText(opts.emptyMessage ?? "No data.")}</td></tr></tbody>`;
  } else {
    tbodyHtml = `<tbody>${rows.map((row) =>
      `<tr>${columns.map((c) => {
        const val = row[c.key];
        const cell = c.render ? c.render(val, row) : escapeText(val == null ? "" : String(val));
        return `<td${c.align ? ` data-align="${escapeAttr(c.align)}"` : ""}>${cell}</td>`;
      }).join("")}</tr>`
    ).join("")}</tbody>`;
  }
  return `<div data-bn="table-container"${extra(opts.attrs)}><table data-bn="table">${captionHtml}${theadHtml}${tbodyHtml}</table></div>`;
}

/**
 * @param {{ id?: string, label?: string, active?: string, tabs?: Array<{ id: string, label: string, content?: string, disabled?: boolean }>, attrs?: string }} [opts]
 */
export function renderTabs(opts = {}) {
  const id = opts.id || nextId("tabs");
  const list = opts.tabs ?? [];
  const vm = tabs.create({
    id,
    label: opts.label ?? "Tabs",
    tabs: list.map((t) => ({
      value: t.id,
      label: t.label,
      panelHtml: t.content || " ",
      disabled: t.disabled,
    })),
    value: opts.active ?? list[0]?.id,
  });
  const buttonsHtml = vm.tabs().map((t) => {
    const selected = vm.isSelected(t);
    return `<button type="button" role="tab" data-bn="tab" id="${escapeAttr(id)}-tab-${escapeAttr(t.value)}" data-tab="${escapeAttr(t.value)}" aria-selected="${selected ? "true" : "false"}" aria-controls="${escapeAttr(id)}-panel-${escapeAttr(t.value)}" tabindex="${selected ? "0" : "-1"}"${t.disabled ? " disabled" : ""}>${escapeText(t.label)}</button>`;
  }).join("");
  const panelsHtml = vm.tabs().map((t) => {
    const orig = list.find((x) => x.id === t.value);
    const selected = vm.isSelected(t);
    return `<div role="tabpanel" data-bn="tab-panel" id="${escapeAttr(id)}-panel-${escapeAttr(t.value)}" data-tab-panel="${escapeAttr(t.value)}" aria-labelledby="${escapeAttr(id)}-tab-${escapeAttr(t.value)}"${selected ? "" : " hidden"}>${orig?.content ?? ""}</div>`;
  }).join("");
  const variant = opts.variant ?? "default";
  return `<div data-bn="tabs" data-variant="${escapeAttr(variant)}" id="${escapeAttr(id)}"${extra(opts.attrs)}><div role="tablist" data-bn="tab-list" aria-label="${escapeAttr(vm.label())}">${buttonsHtml}</div>${panelsHtml}</div>`;
}

/**
 * Wire APG tab selection and arrow/Home/End keyboard navigation on a
 * renderTabs() root element.
 *
 * @param {HTMLElement} root
 * @param {{ onChange?: (tabId: string) => void }} [opts]
 */
export function initTabs(root, opts = {}) {
  const buttons = /** @type {HTMLButtonElement[]} */ ([...root.querySelectorAll('[role="tab"]')]);
  const panels = /** @type {HTMLElement[]} */ ([...root.querySelectorAll('[role="tabpanel"]')]);
  if (!buttons.length) return () => {};

  const activate = (btn, focus = false) => {
    const tabId = btn.getAttribute("data-tab") || "";
    for (const b of buttons) {
      const on = b === btn;
      b.setAttribute("aria-selected", on ? "true" : "false");
      b.setAttribute("tabindex", on ? "0" : "-1");
    }
    for (const p of panels) {
      const on = p.getAttribute("data-tab-panel") === tabId;
      if (on) p.removeAttribute("hidden");
      else p.setAttribute("hidden", "");
    }
    if (focus) btn.focus();
    opts.onChange?.(tabId);
  };

  const onClick = (e) => {
    const btn = /** @type {HTMLElement|null} */ (e.target)?.closest?.('[role="tab"]');
    if (btn && buttons.includes(/** @type {HTMLButtonElement} */ (btn)) && !btn.hasAttribute("disabled")) {
      activate(/** @type {HTMLButtonElement} */ (btn));
    }
  };

  const onKeydown = (e) => {
    const enabled = buttons.filter((b) => !b.disabled);
    const idx = enabled.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
    if (idx < 0) return;
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % enabled.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + enabled.length) % enabled.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = enabled.length - 1;
    if (next >= 0) {
      e.preventDefault();
      activate(enabled[next], true);
    }
  };

  root.addEventListener("click", onClick);
  root.addEventListener("keydown", onKeydown);
  return () => {
    root.removeEventListener("click", onClick);
    root.removeEventListener("keydown", onKeydown);
  };
}

/**
 * @param {{ size?: string, label?: string, attrs?: string }} [opts]
 */
export function renderSpinner(opts = {}) {
  const size = opts.size ?? "default";
  const label = opts.label ?? "Loading";
  return `<span data-bn="spinner" data-size="${escapeAttr(size)}" role="status" aria-label="${escapeAttr(label)}"${extra(opts.attrs)}><span aria-hidden="true"></span></span>`;
}
