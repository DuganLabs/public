import { effect } from '@basenative/runtime';
import { resolveGreenPutApiBase } from '@basenative/fetch';
import { BN_EDITOR_CSS } from '@greenput/shared/design';
import type { PlatformDeps } from '../../deps.js';
import { field } from '../shared/field.js';
import { el } from '../../lib/dom.js';
import { contributionReview } from './service-contributions.js';
import { adoptSheet, defineSheet } from '../../styles/sheet.js';

const sheet = defineSheet(BN_EDITOR_CSS);
type Amount = { count: number; cents: number } | null;
type Review = {
  administrator: string;
  brandingQaUntil?: number;
  serviceReview?: boolean;
  // Supplied only by the offline acceptance fixture. No deployed adapter.
  rehearsal?: { siteId: 't4bs'; role: 'player' };
  expiresAt: number;
  page: number;
  perPage: number;
  total: number;
  metrics: {
    workspaces: number;
    users: number;
    leads: number;
    jobs: number;
    records: {
      jobValue: Amount;
      customerPayments: Amount;
      pendingFees: Amount;
      paidFees: Amount;
    };
  };
  workspaces: {
    name: string;
    category: 'demo' | 'internal-qa' | 'unclassified';
    users: number;
    owners: number;
    leads: number;
    jobs: number;
  }[];
};
const note = (text: string) => el('p', { 'data-bn-secondary': '' }, text);
const card = (title: string, ...body: Node[]) =>
  el('section', { 'data-bn-card': '' }, el('h3', {}, title), ...body);
const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
});
const money = (label: string, amount: Amount) =>
  el(
    'p',
    {},
    label +
      ' · ' +
      (amount && Number.isSafeInteger(amount.cents)
        ? usd.format(amount.cents / 100)
        : 'Unknown'),
  );

// The server determines the available scope. No manual site, role, recipient
// list or bearer code is accepted from a URL or displayed in a receipt.
function invitationRehearsal(
  scope: NonNullable<Review['rehearsal']>,
  signal: AbortSignal,
) {
  const email = el('input', {
    type: 'email',
    required: true,
    autocomplete: 'off',
    maxlength: '254',
    'data-bn-input': '',
  });
  const submit = el(
    'button',
    { type: 'submit', 'data-bn-button': '' },
    'Review invitation',
  );
  const status = el('p', { role: 'status' });
  const controls = el('div', { 'data-bn-editor': '' });
  const form = el(
    'form',
    { 'aria-label': 'Review player invitation', 'data-bn-editor': '' },
    field('Verified player email', email),
    submit,
    status,
    controls,
  );
  let busy = false;
  let revision = 0;
  function reset() {
    revision++;
    controls.replaceChildren();
    status.textContent = '';
  }
  email.addEventListener('input', reset);
  async function run(command: string, confirmation?: string) {
    if (busy || signal.aborted || !form.reportValidity()) return;
    busy = true;
    const recipient = email.value.trim();
    reset();
    const attempt = revision;
    submit.disabled = true;
    status.textContent = 'Checking invitation…';
    try {
      const response = await fetch(
        resolveGreenPutApiBase() + '/api/admin/portal/rehearsal',
        {
          method: 'POST',
          credentials: 'include',
          redirect: 'error',
          cache: 'no-store',
          signal,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            siteId: scope.siteId,
            role: scope.role,
            recipient,
            command,
            confirmation,
          }),
        },
      );
      if (!response.ok) throw new Error();
      const {
        state,
        reference,
        when,
        actions,
        proof,
      }: {
        state: string;
        reference?: string;
        when?: number;
        actions: string[];
        proof: string;
      } = await response.json();
      if (signal.aborted || attempt !== revision) return;
      status.textContent = [
        recipient,
        'T4BS player',
        state,
        reference,
        when ? new Date(when).toISOString() : null,
      ]
        .filter(Boolean)
        .join(' · ');
      const labels: Record<string, string> = {
        issue: 'Confirm invitation',
        resend: 'Replace pending invitation',
        revoke: 'Revoke invitation',
        end: 'End player access',
      };
      for (const action of actions) {
        const label = labels[action];
        if (!Object.hasOwn(labels, action) || !label) continue;
        const button = el(
          'button',
          {
            type: 'button',
            'data-bn-button': '',
            'data-bn-variant': 'secondary',
          },
          label,
        );
        button.addEventListener('click', () => void run(action, proof));
        controls.append(button);
      }
      status.tabIndex = -1;
      status.focus();
    } catch {
      if (!signal.aborted && attempt === revision)
        status.textContent =
          'Invitation unavailable. Check the verified address and review again.';
    } finally {
      busy = false;
      submit.disabled = false;
    }
  }
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void run('review');
  });
  return card(
    'T4BS player invitation',
    note(
      'Local rehearsal only. No email or text will be sent. Player access excludes game administration and other sites.',
    ),
    form,
  );
}

export function renderPlatformReview(deps: PlatformDeps) {
  adoptSheet(sheet);
  const status = el('p', { role: 'status' });
  const body = el('div', { 'data-bn-editor': '' });
  const node = el(
    'div',
    { 'data-bn-editor': '' },
    el('h2', {}, 'Platform administration'),
    status,
    body,
  );
  const actor = deps.auth.user();
  let request: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  const current = () =>
    !disposed &&
    !!actor?.id &&
    !!actor.workspaceId &&
    actor.id === deps.auth.user()?.id &&
    actor.workspaceId === deps.auth.user()?.workspaceId;
  function clear() {
    request?.abort();
    clearTimeout(timer);
    body.replaceChildren();
    status.textContent = '';
  }
  function button(label: string, click: () => void) {
    const item = el(
      'button',
      { type: 'button', 'data-bn-button': '', 'data-bn-variant': 'secondary' },
      label,
    );
    item.addEventListener('click', click);
    return item;
  }
  function locked() {
    clear();
    if (!current()) return;
    status.textContent =
      'Platform records require a separate administrator passkey.';
    body.append(
      card(
        'Administrator sign-in',
        note(
          'Verify on the private GreenPut site to return here for a 15-minute review. Your workspace role stays the same.',
        ),
        el(
          'a',
          {
            href: 'https://private.greenput.com/admin?view=portal',
            'data-bn-button': '',
          },
          'Verify administrator access',
        ),
      ),
      card(
        'Manage this workspace',
        note(
          'Use Team for teammates and Sites for connected domains. Product invitations are separate.',
        ),
        el('a', { href: '/settings?tab=team' }, 'Open Team'),
      ),
    );
  }
  async function load(page = 1) {
    clear();
    if (!current()) return;
    const active = (request = new AbortController());
    status.textContent = 'Checking platform access…';
    try {
      // An admin refusal must never sign the user out of the business portal.
      const response = await fetch(
        resolveGreenPutApiBase() + '/api/admin/portal?page=' + page,
        {
          credentials: 'include',
          cache: 'no-store',
          redirect: 'error',
          signal: active.signal,
        },
      );
      if (!current() || active.signal.aborted) return;
      if ([401, 403].includes(response.status)) return locked();
      if (!response.ok) throw new Error();
      const { data }: { data: Review } = await response.json();
      if (!current() || active.signal.aborted) return;
      const remaining = data.expiresAt - Date.now();
      if (!Number.isSafeInteger(remaining) || remaining <= 0) return locked();
      timer = setTimeout(locked, Math.min(remaining, 900000));
      const m = data.metrics;
      status.textContent =
        (data.serviceReview === true
          ? 'Service publisher and read-only records review as '
          : 'Read-only review as ') +
        data.administrator +
        ' until ' +
        new Date(data.expiresAt).toLocaleTimeString() +
        '.';
      const plural = (n: number, label: string) =>
        n + ' ' + label + (n === 1 ? '' : 's');
      const counts = (r: { users: number; leads: number; jobs: number }) =>
        [
          plural(r.users, 'user'),
          plural(r.leads, 'lead'),
          plural(r.jobs, 'job'),
        ].join(' · ');
      body.append(
        button('Sign out of platform administration', async () => {
          clear();
          status.textContent = 'Signing out of platform administration…';
          try {
            const response = await fetch(
              resolveGreenPutApiBase() + '/api/admin/auth/logout',
              {
                method: 'POST',
                credentials: 'include',
                redirect: 'error',
                cache: 'no-store',
              },
            );
            if (!response.ok) throw new Error();
            if (current()) locked();
          } catch {
            if (current())
              status.textContent =
                'Could not confirm administrator sign-out. Reload and try again.';
          }
        }),
        card(
          'Activity outside the demo',
          note(plural(m.workspaces, 'workspace') + ' · ' + counts(m)),
          money('Job value', m.records.jobValue),
          money('Customer payments', m.records.customerPayments),
          money('Pending booking fees', m.records.pendingFees),
          money('Paid booking fees', m.records.paidFees),
          note(
            'Job value includes scheduled work. Payments and booking fees are separate. Net revenue is unverified.',
          ),
        ),
        el('h3', {}, 'Business workspaces (' + data.total + ')'),
        note(
          'Includes the demo. Each workspace has its own team and customer records. Site ownership and product memberships are separate.',
        ),
        ...data.workspaces.map((w) =>
          card(
            w.name,
            note(
              w.category === 'demo'
                ? 'Demo · excluded from totals'
                : w.category === 'internal-qa'
                  ? 'Internal branding QA'
                  : 'Purpose unclassified',
            ),
            el('p', {}, counts(w)),
            note('Workspace owners · ' + w.owners),
          ),
        ),
      );
      if (data.serviceReview === true)
        body.append(contributionReview(active.signal));
      if (
        data.rehearsal?.siteId === 't4bs' &&
        data.rehearsal.role === 'player'
      ) {
        body.append(invitationRehearsal(data.rehearsal, active.signal));
      } else {
        body.append(
          card(
            'Product memberships',
            note(
              'Invitations are disconnected. Each product needs its own approved membership policy and verified recipient. Workspace invitations belong in Team.',
            ),
          ),
        );
      }
      if (data.brandingQaUntil && data.brandingQaUntil > Date.now()) {
        body.prepend(
          card(
            'Internal branding review',
            note(
              'This workspace owner can save colors, local font and footer until ' +
                new Date(data.brandingQaUntil).toLocaleString() +
                '. Billing and provider access are unchanged.',
            ),
            el('a', { href: '/settings?tab=branding' }, 'Open Branding'),
          ),
        );
      }
      if (page > 1)
        body.append(button('Previous workspaces', () => void load(page - 1)));
      if (data.page * data.perPage < data.total)
        body.append(button('More workspaces', () => void load(page + 1)));
    } catch {
      if (!current() || active.signal.aborted) return;
      clear();
      status.textContent = 'Platform records are unavailable.';
      body.append(button('Try again', () => void load(page)));
    }
  }
  const watch = effect(() => {
    if (!current()) clear();
  });
  const hide = () => {
    if (document.hidden) locked();
  };
  document.addEventListener('visibilitychange', hide);
  window.addEventListener('pagehide', locked);
  void load();
  return {
    node,
    dispose() {
      disposed = true;
      clear();
      watch.dispose();
      document.removeEventListener('visibilitychange', hide);
      window.removeEventListener('pagehide', locked);
    },
  };
}
