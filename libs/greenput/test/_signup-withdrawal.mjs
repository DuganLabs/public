// T213586 / T940406. A single synthetic study window and one fixed readout.
// All references are local object identities. No participant data or storage.
import { signupWindow } from './_signup-contract.mjs';

export function withdrawalRehearsal(config) {
  const study = signupWindow(config);
  let cached = null;
  let retired = false;

  function invalidate() {
    // A second release could disclose the removed contribution by subtraction,
    // even if both groups still meet the minimum after the removal.
    if (cached) retired = true;
    cached = null;
  }

  function refresh() {
    // Always check the underlying grants, even on a direct link or cache hit.
    const totals = study.totals();
    if (cached && totals?.visits !== cached.summary.visits) invalidate();
    return totals;
  }

  function receive(token, batch) {
    const result = study.receive(token, batch);
    // All additions enter here. A new contribution can mask an expiry if
    // only the final visit count is compared. Replays leave evidence intact.
    if (result === 'accepted') invalidate();
    refresh();
    return result;
  }

  function remove(token) {
    const removed = study.revoke(token);
    refresh();
    return removed;
  }

  function links(...filters) {
    const totals = refresh();
    if (!totals || retired || filters.length) return null;
    const { visits, codeSteps } = totals;
    const withoutCodeStep = visits - codeSteps;
    if (codeSteps < 10 || withoutCodeStep < 10) return null;
    if (!cached) {
      const handles = Object.freeze({ summary: Object.freeze({}), draft: Object.freeze({}) });
      cached = {
        handles,
        summary: Object.freeze({ visits, codeSteps, withoutCodeStep }),
        draft: Object.freeze({ state: 'synthetic-draft', evidence: handles.summary }),
      };
    }
    return cached.handles;
  }

  function resolve(handle) {
    refresh();
    if (!cached) return null;
    if (handle === cached.handles.summary) return cached.summary;
    if (handle === cached.handles.draft) return cached.draft;
    return null;
  }

  function search() {
    refresh();
    return cached ? [cached.handles.draft] : [];
  }

  return Object.freeze({
    open: study.open, seal: study.seal, receive, withdraw: remove, erase: remove,
    links, resolve, search,
    syntheticCounts: refresh, // unsuppressed counts for fixture assertions only
  });
}
