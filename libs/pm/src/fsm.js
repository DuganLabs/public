// Lifecycle FSM for every PM item: kanban cards, feature briefs, roadmap items, metrics,
// milestones and cross-app epics.
//
// Same shape as GreenPut's settled status tables (explicit row per state + a pure
// canTransition), plus role guards so agents can run the loop on their own while the
// few owner-only moves stay with the owner:
//   - anything that can spend money (`spend: yes`) is accepted only by the owner;
//   - `done` needs proof: a merged PR (`pr:`) via CI, or the owner;
//   - agents never delete history: `dropped` keeps the item, `done` is terminal.

export const STATES = /** @type {const} */ ([
  'idea', 'proposed', 'accepted', 'in_progress', 'blocked', 'review', 'done', 'dropped',
]);

/** from -> allowed next states (a same-state write is always a no-op and allowed). */
export const TRANSITIONS = Object.freeze({
  idea: ['proposed', 'dropped'],
  proposed: ['accepted', 'idea', 'dropped'],
  accepted: ['in_progress', 'blocked', 'proposed', 'dropped'],
  in_progress: ['review', 'blocked', 'accepted'],
  blocked: ['accepted', 'in_progress', 'dropped'],
  review: ['done', 'in_progress'],
  done: [],
  dropped: ['idea'],
});

export const ROLES = /** @type {const} */ ([
  'owner', // Warren, through the passkey-gated /pm page or a PR he merges
  'product-manager', // agent: vision, personas, roadmap, specs, metrics
  'project-manager', // agent: milestones, backlog, tasks, status
  'worker', // agent that does a task (Hermes, Antigravity, Chief's executors)
  'ci', // the merge-on-green pipeline
]);

/** Which roles may move an item INTO a state (before item-specific guards). */
const ENTER = Object.freeze({
  idea: ['owner', 'product-manager', 'project-manager', 'worker'],
  proposed: ['owner', 'product-manager', 'project-manager'],
  accepted: ['owner', 'product-manager', 'project-manager'],
  in_progress: ['owner', 'project-manager', 'worker'],
  blocked: ['owner', 'project-manager', 'worker', 'ci'],
  review: ['owner', 'project-manager', 'worker'],
  done: ['owner', 'ci', 'project-manager'],
  dropped: ['owner', 'product-manager', 'project-manager'],
});

/** Product-level kinds belong to the product manager; delivery kinds to the project manager. */
const PRODUCT_KINDS = new Set(['roadmap', 'spec', 'metric', 'brief']);

export const isState = (s) => STATES.includes(s);

export function canTransition(from, to) {
  if (!isState(from) || !isState(to)) return false;
  return from === to || TRANSITIONS[from].includes(to);
}

/**
 * Why a move is refused, or null when it is allowed.
 * @param {{kind?:string,status:string,props?:Record<string,string>}} item
 * @param {string} to
 * @param {{role:string}} who
 */
export function refusal(item, to, { role }) {
  const from = item.status;
  if (!ROLES.includes(role)) return `unknown role '${role}'`;
  if (!canTransition(from, to)) return `${from} -> ${to} is not a lifecycle move (allowed: ${TRANSITIONS[from]?.join(', ') || 'none'})`;
  if (from === to) return null;
  if (!ENTER[to].includes(role)) return `${role} may not move an item to ${to}`;
  const props = item.props ?? {};
  if (role === 'product-manager' && item.kind && !PRODUCT_KINDS.has(item.kind) && to !== 'idea' && to !== 'proposed') {
    return `product-manager only proposes ${item.kind} items; the project-manager runs them`;
  }
  if (role === 'project-manager' && item.kind && PRODUCT_KINDS.has(item.kind) && to === 'accepted') {
    return `accepting a ${item.kind} item is the product-manager's (or owner's) call`;
  }
  if (to === 'accepted' && /^(yes|true)$/i.test(props.spend ?? '') && role !== 'owner') {
    return 'item can spend money (spend: yes); only the owner accepts it';
  }
  if (to === 'done' && role !== 'owner' && !props.pr && !props.prs) {
    return 'done needs proof: a merged PR (pr: <url>) or the owner';
  }
  return null;
}

/** Pure transition: returns the moved item (with a history entry) or throws with the refusal. */
export function transition(item, to, { role, at = new Date().toISOString(), note = '' }) {
  const why = refusal(item, to, { role });
  if (why) throw new Error(`${item.id ?? 'item'}: ${why}`);
  if (item.status === to) return item;
  const history = [...(item.history ?? []), { from: item.status, to, role, at, ...(note ? { note } : {}) }];
  return { ...item, status: to, history };
}

/** States that count as open work (for boards and the runner). */
export const OPEN = new Set(['proposed', 'accepted', 'in_progress', 'blocked', 'review']);
