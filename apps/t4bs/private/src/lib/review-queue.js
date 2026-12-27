import { renderAdminQueueList } from "@basenative/admin/components";
import { renderAlert, renderButton, renderDialog } from "./bn-components.js";
import { h } from "./dom.js";
import { api, errorMessage } from "./api.js";

export const renderQueue = items => renderAdminQueueList({
  items, actionHandler: "mod-decide", approveLabel: "Approve", rejectLabel: "Reject",
  emptyLabel: "All caught up. New submissions will appear here.",
});

/* The two operator views share one review workflow. A dismissed rejection
   never changes a submission. Failed saves leave the explanation intact. */
export function bindReviewQueue(root, { reload, toaster, fail }) {
  let saving = false;
  let pending = null;
  const host = h("div", { html: renderDialog({
    id: "decision", title: "Reject submission?", closable: false, modal: true,
    description: "Your reason will be saved with this decision.",
    content: `<form>
      <strong id="decision-phrase" data-bn="record-title"></strong>
      <label>Reason for rejection<textarea required maxlength="500" rows="3"></textarea></label>
      ${renderAlert("", { variant: "error", attrs: "hidden" })}
      <div data-bn="button-group">
        ${renderButton("Reject submission", { type: "submit", variant: "destructive" })}
        ${renderButton("Cancel", { type: "button", variant: "secondary" })}
      </div>
    </form>`,
  }) });
  const dialog = host.querySelector("dialog");
  dialog.setAttribute("aria-describedby", "decision-phrase decision-description");
  const form = dialog.querySelector("form");
  const reason = form.querySelector("textarea");
  const error = form.querySelector("[role=alert]");
  const close = form.querySelector("[type=button]");
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", e => { if (saving) e.preventDefault(); });
  function reset() {
    form.reset();
    reason.setCustomValidity("");
    error.hidden = true;
    pending = null;
  }
  // Native close events can arrive after the next keyboard activation.
  dialog.addEventListener("close", () => { if (!dialog.open) reset(); });
  async function decide(btn, note) {
    if (saving) return;
    const status = btn.dataset.decision;
    const id = Number(btn.dataset.id);
    const index = [...root.querySelectorAll(".bn-admin-queue__item")].indexOf(btn.closest("li"));
    saving = true;
    const actions = [...root.querySelectorAll("button[data-action=mod-decide]"), ...dialog.querySelectorAll("button")];
    actions.forEach(button => { button.disabled = true; });
    reason.readOnly = true;
    error.hidden = true;
    try {
      await api.modDecide(id, status, note);
      if (dialog.open) dialog.close();
      toaster(status === "approved" ? "Submission approved" : "Submission rejected", "good");
      await reload();
      const rows = root.querySelectorAll(".bn-admin-queue__item");
      const next = rows[Math.min(index, rows.length - 1)]?.querySelector("button") ||
        root.querySelector(".bn-admin-empty") || root;
      if (!next.matches("button")) next.tabIndex = -1;
      next.focus();
    } catch (cause) {
      if (dialog.open) {
        error.querySelector("[data-bn=alert-content]").textContent = errorMessage(cause);
        error.hidden = false;
      } else fail(cause);
    } finally {
      actions.forEach(button => { button.disabled = false; });
      reason.readOnly = false;
      saving = false;
    }
  }
  root.addEventListener("click", e => {
    const btn = e.target.closest('button[data-action="mod-decide"]');
    if (!btn || saving) return;
    if (btn.dataset.decision === "approved") return decide(btn, "");
    reset();
    pending = btn;
    form.querySelector("strong").textContent = btn.closest("li").querySelector(".bn-admin-queue__phrase").textContent;
    dialog.showModal();
    reason.focus();
  });
  reason.addEventListener("input", () => reason.setCustomValidity(""));
  form.addEventListener("submit", e => {
    e.preventDefault();
    if (!reason.value.trim()) {
      reason.setCustomValidity("Enter a reason for this decision.");
      reason.reportValidity();
    } else if (pending) decide(pending, reason.value.trim());
  });
  // Keep the dialog outside the replaceable list. The caller places it
  // inside the same workspace so the native top layer inherits its type.
  return dialog;
}
