import { BN_EDITOR_CSS } from '@greenput/shared/design';
import type { Workspace } from '@greenput/shared/models';
import type { PlatformDeps } from '../../deps.js';
import { el, clear } from '../../lib/dom.js';
import { adoptSheet, defineSheet } from '../../styles/sheet.js';
import { field } from '../shared/field.js';
import { renderServiceRevisions } from './services.js';
import { verticalPanel } from './vertical.js';
import { contributionPanel } from './service-contributions.js';

const sheet = defineSheet(BN_EDITOR_CSS);
const key = (s: string) =>
  s.trim().normalize('NFC').replace(/\s+/g, ' ').toLowerCase();
const profile = (ws: Workspace) =>
  JSON.stringify([
    ws.id,
    ws.trade,
    ws.serviceTypes ?? [],
    ws.serviceArea ?? null,
    ws.serviceRadiusMiles ?? null,
  ]);
const muted = (copy: string) => el('p', { 'data-bn-secondary': '' }, copy);
const action = (label: string, run: () => void, name = label) => {
  const button = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'secondary',
      'aria-label': name,
    },
    label,
  );
  button.addEventListener('click', run);
  return button;
};

export function renderServiceProfile(
  deps: PlatformDeps,
  openAvailability?: () => void,
) {
  adoptSheet(sheet);
  const root = el('div', {
    'data-bn-editor': '',
    'data-testid': 'service-profile',
  });
  const user = deps.auth.user();
  let disposed = false;
  let revisions: ReturnType<typeof renderServiceRevisions> | undefined;
  const allowed = () => {
    const current = deps.auth.user();
    return (
      !disposed &&
      !!user?.id &&
      !!user.workspaceId &&
      user.id === current?.id &&
      current.workspaceId === user.workspaceId &&
      ['owner', 'admin'].includes(current.role)
    );
  };
  const jump = el(
    'div',
    { 'data-bn-editor-actions': '' },
    action('Go to estimate pricing', () => revisions?.focus()),
  );
  function closeRevisions() {
    jump.remove();
    revisions?.dispose();
    revisions?.node.remove();
    revisions = undefined;
  }
  const dispose = () => {
    disposed = true;
    closeRevisions();
  };
  if (!allowed()) {
    root.append(
      el('h2', {}, 'Services'),
      muted('Ask a workspace owner or administrator to manage services.'),
    );
    return { node: root, dispose };
  }
  const heading = el(
    'header',
    {},
    el('h2', {}, 'Services'),
    muted(
      'Set up the work you offer and the area you cover. Use these services again when preparing an estimate.',
    ),
  );
  const status = el(
    'p',
    { role: 'status', 'aria-live': 'polite' },
    'Loading your services…',
  );
  const error = el('p', { role: 'alert', hidden: true });
  const retry = action('Try again', () => void load());
  retry.hidden = true;
  root.append(heading, status, error, retry);
  const showError = (message: string) => {
    error.textContent = message;
    error.hidden = !message;
  };
  async function load() {
    if (!allowed()) return;
    retry.hidden = true;
    showError('');
    status.textContent = 'Loading your services…';
    try {
      const { data, capabilities } = await deps.workspace.get();
      if (disposed) return;
      if (!allowed() || data.id !== user?.workspaceId) throw Error();
      status.textContent = '';
      build(data);
      root.append(verticalPanel(deps, allowed));
      root.append(contributionPanel(deps, allowed));
      // Only the authenticated workspace response may opt this profile in.
      // Older deployments keep their existing behavior without an extra GET.
      if (capabilities?.serviceRevisions === true) {
        revisions = renderServiceRevisions(deps, allowed);
        heading.append(jump);
        root.append(revisions.node);
      }
    } catch {
      if (disposed) return;
      status.textContent = '';
      showError('Could not load services for this workspace.');
      retry.hidden = false;
    }
  }
  function build(initial: Workspace) {
    let original = initial;
    const input = (id: string, max = 100) =>
      el('input', {
        id,
        type: 'text',
        maxlength: String(max),
        'data-bn-input': '',
      });
    const trade = input('service-trade');
    trade.required = true;
    const area = input('service-area', 200);
    const radius = el('input', {
      id: 'service-radius',
      type: 'number',
      inputmode: 'numeric',
      min: '1',
      max: '500',
      step: '1',
      'data-bn-input': '',
    });
    const add = input('service-name');
    const list = el('ol', {
      'data-bn-editor-list': '',
      'aria-label': 'Services offered',
    });
    const preview = el('section', {
      'aria-label': 'Service preview',
      'data-testid': 'service-preview',
    });
    const estimate = el(
      'a',
      { href: '/estimates?new=1' },
      'Prepare an estimate',
    );
    const availability = el(
      'a',
      { href: '/settings?tab=availability' },
      'Review availability',
    );
    availability.addEventListener('click', (event) => {
      if (
        !openAvailability ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      openAvailability();
    });
    const hours = el(
      'p',
      { 'data-bn-secondary': '', role: 'status' },
      'Checking working hours…',
    );
    const form = el('form', { 'data-testid': 'service-form' });
    const controls = el('fieldset', { 'aria-label': 'Manage services' });
    const save = el(
      'button',
      { type: 'submit', 'data-bn-button': '', 'data-bn-variant': 'primary' },
      'Save services',
    );
    const reset = action('Discard edits', () => {
      restore();
      status.textContent = 'Showing saved services.';
      trade.focus();
    });
    const addButton = action('Add service', addName);
    let names: string[] = [];
    let saving = false;
    function restore() {
      trade.value = original.trade ?? '';
      area.value = original.serviceArea ?? '';
      radius.value = original.serviceRadiusMiles?.toString() ?? '';
      names = (original.serviceTypes ?? []).filter(
        (n, i) => i !== 0 || key(n) !== key(trade.value),
      );
      add.value = '';
      estimate.hidden = !original.serviceTypes
        ?.slice(1)
        .some((name) => name.trim());
      showError('');
      rows();
      update();
    }
    function update() {
      const shown = names.map((n) => n.trim()).filter(Boolean);
      const coverage = [
        area.value.trim(),
        radius.value ? radius.value + ' mi radius' : '',
      ].filter(Boolean);
      preview.replaceChildren(
        el('p', { 'data-bn-kicker': '' }, 'Private preview'),
        el('h3', {}, original.name),
        el('strong', {}, trade.value.trim() || 'Your trade'),
        shown.length
          ? el('ul', {}, ...shown.map((n) => el('li', {}, n)))
          : muted('Add the services customers can ask you for.'),
        muted(coverage.length ? coverage.join(' · ') : 'No coverage area set'),
      );
      reset.disabled = saving;
      save.disabled = saving;
    }
    function changed() {
      status.textContent = 'Unsaved changes';
      showError('');
      update();
    }
    function rows(focus?: number) {
      clear(list);
      names.forEach((n, i) => {
        const label = 'Service ' + (i + 1);
        const edit = input('service-row-' + i);
        edit.value = n;
        edit.required = true;
        edit.addEventListener('input', () => {
          names[i] = edit.value;
          changed();
        });
        const move = (by: number) => {
          const j = i + by;
          if (j < 0 || j >= names.length) return;
          names.splice(j, 0, ...names.splice(i, 1));
          rows(j);
          changed();
        };
        const up = action(
          'Move up',
          () => move(-1),
          'Move ' + label.toLowerCase() + ' up',
        );
        const down = action(
          'Move down',
          () => move(1),
          'Move ' + label.toLowerCase() + ' down',
        );
        up.disabled = i === 0;
        down.disabled = i === names.length - 1;
        const remove = action(
          'Remove',
          () => {
            names.splice(i, 1);
            rows(Math.min(i, names.length - 1));
            changed();
          },
          'Remove ' + label.toLowerCase(),
        );
        list.append(
          el(
            'li',
            {},
            field(label, edit),
            el('div', { 'data-bn-editor-actions': '' }, up, down, remove),
          ),
        );
      });
      if (focus !== undefined)
        (list.querySelectorAll('input')[focus] ?? add).focus();
    }
    function addName() {
      const value = add.value.trim();
      if (
        !value ||
        value.length > 100 ||
        names.length >= 49 ||
        [trade.value, ...names].some((n) => key(n) === key(value))
      ) {
        showError(
          names.length >= 49
            ? 'You can list up to 49 services.'
            : 'Enter a distinct service name of up to 100 characters.',
        );
        add.focus();
        return false;
      }
      names.push(value);
      add.value = '';
      rows();
      changed();
      add.focus();
      return true;
    }
    add.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        addName();
      }
    });
    for (const input of [trade, area, radius, add])
      input.addEventListener('input', changed);
    controls.append(
      field('Primary trade', trade),
      el(
        'div',
        { 'data-bn-editor-row': '' },
        field('Service name', add),
        addButton,
      ),
      list,
      el(
        'div',
        { 'data-bn-editor-row': '' },
        field('Service area', area),
        field('Radius in miles', radius),
      ),
      el('div', { 'data-bn-editor-actions': '' }, save, reset),
    );
    form.append(controls);
    const aside = el(
      'aside',
      {},
      preview,
      el(
        'section',
        { 'aria-label': 'Next steps' },
        el('h3', {}, 'Next steps'),
        estimate,
        hours,
        availability,
      ),
    );
    root.append(el('div', { 'data-bn-editor-body': '' }, form, aside));
    restore();
    void deps.availability
      .get()
      .then(({ data }) => {
        if (!allowed()) return;
        if (data.bookable === true && data.timezone) {
          hours.textContent = 'Working hours are set in ' + data.timezone + '.';
        } else if (data.bookable === false) {
          hours.textContent = 'Booking needs a time zone and working hours.';
          availability.textContent = 'Set working hours';
        } else {
          hours.textContent = 'Working hours could not be verified.';
        }
      })
      .catch(() => {
        if (allowed())
          hours.textContent = 'Working hours could not be verified.';
      });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (saving || !allowed()) return;
      if (add.value.trim() && !addName()) return;
      const serviceTypes = [trade.value.trim(), ...names.map((n) => n.trim())];
      if (
        serviceTypes.some((n) => !n || n.length > 100) ||
        serviceTypes.length > 50 ||
        new Set(serviceTypes.map(key)).size !== serviceTypes.length
      ) {
        showError('Give your trade and each service a distinct name.');
        return;
      }
      const patch = {
        trade: trade.value.trim(),
        serviceTypes,
        serviceArea: area.value.trim() || null,
        serviceRadiusMiles: radius.value ? Number(radius.value) : null,
      };
      if (
        patch.serviceRadiusMiles !== null &&
        (!Number.isInteger(patch.serviceRadiusMiles) ||
          patch.serviceRadiusMiles < 1 ||
          patch.serviceRadiusMiles > 500)
      ) {
        showError('Enter a whole number from 1 to 500 miles.');
        return;
      }
      saving = true;
      controls.disabled = true;
      status.textContent = 'Saving…';
      showError('');
      try {
        const { data: current, capabilities } = await deps.workspace.get();
        if (
          capabilities?.serviceRevisions !== true ||
          current.id !== user?.workspaceId
        )
          closeRevisions();
        if (!allowed() || profile(current) !== profile(original)) {
          showError(
            'The workspace changed. Reload and review its services before saving.',
          );
          return;
        }
        const { data: saved } = await deps.workspace.update(patch);
        if (
          !allowed() ||
          profile(saved) !==
            profile({
              ...original,
              ...patch,
              serviceArea: patch.serviceArea ?? undefined,
              serviceRadiusMiles: patch.serviceRadiusMiles ?? undefined,
            })
        )
          throw Error();
        original = saved;
        restore();
        status.textContent = 'Services saved.';
      } catch {
        if (!disposed)
          showError(
            'Could not confirm the changes. Your edits are still here. Check your connection before retrying.',
          );
      } finally {
        saving = false;
        controls.disabled = false;
        if (status.textContent === 'Saving…') status.textContent = '';
        update();
      }
    });
  }
  void load();
  return { node: root, dispose };
}
