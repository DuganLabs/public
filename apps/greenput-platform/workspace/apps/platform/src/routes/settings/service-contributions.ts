import { resolveGreenPutApiBase } from '@basenative/fetch';
import type {
  ServiceProposal,
  ServiceSubmission,
} from '@greenput/shared/models';
import type { PlatformDeps } from '../../deps.js';
import { el } from '../../lib/dom.js';
import { field } from '../shared/field.js';

const path = '/api/services/contributions';
type Service = Pick<ServiceProposal, 'baseVersionId' | 'slug' | 'name'> & {
  version: number;
};
type Listing = { services: Service[]; submissions: ServiceSubmission[] };
type Question = ServiceProposal['questions'][number];
const text = (value: string) => el('p', {}, value);
const button = (label: string, click: () => void) => {
  const b = el(
    'button',
    { type: 'button', 'data-bn-button': '', 'data-bn-variant': 'secondary' },
    label,
  );
  b.addEventListener('click', click);
  return b;
};
function options(select: HTMLSelectElement, values: string[][]) {
  const current = select.value;
  select.replaceChildren(
    ...values.map(([value, label]) => el('option', { value }, label)),
  );
  if (values.some(([v]) => v === current)) select.value = current;
}
const input = (name: string) =>
  el('input', {
    type: 'text',
    name,
    required: true,
    maxlength: '160',
    'data-bn-input': '',
  });
const select = (name: string) =>
  el('select', { name, required: true, 'data-bn-input': '' });
const destination = (value: Question['yes']) =>
  typeof value === 'number'
    ? 'question ' + value
    : value === 'review'
      ? 'manual review'
      : 'existing service';
const fixtures = (cases: ServiceSubmission['fixtures']) =>
  el(
    'ul',
    {},
    ...cases.map((item) =>
      el(
        'li',
        {},
        item.answers.join(' → ') + ' → ' + destination(item.outcome),
      ),
    ),
  );
function summary(row: ServiceSubmission) {
  const p = row.proposal;
  return el(
    'section',
    { 'data-bn-card': '' },
    el('h4', {}, p.name + ' · ' + p.kind + ' · draft ' + row.revision),
    text(row.status + ' · ' + row.submittedAt + ' UTC'),
    text('Based on version ' + p.baseVersionId + ' · ' + p.slug),
    text('Proposal ' + row.id),
    ...p.questions.map((q, i) =>
      el(
        'div',
        {},
        text(i + 1 + '. ' + q.ask + ' ' + q.why),
        text(
          'Yes → ' +
            destination(q.yes) +
            ' · No → ' +
            destination(q.no) +
            ' · Not sure → manual review',
        ),
      ),
    ),
    row.fixtures.length > 0 && fixtures(row.fixtures),
    row.decidedAt && text('Decision recorded ' + row.decidedAt + ' UTC'),
    row.releaseId &&
      text('Version ' + row.version + ' · release ' + row.releaseId),
  );
}

export function contributionPanel(deps: PlatformDeps, allowed: () => boolean) {
  const body = el('div', { 'data-bn-editor': '' });
  const status = el('p', { role: 'status', tabindex: '-1' });
  const problem = el('p', { role: 'alert', tabindex: '-1' });
  const root = el(
    'section',
    { 'data-bn-card': '', 'data-testid': 'service-proposals' },
    el('h3', {}, 'Suggest a shared service change'),
    text(
      'Verified providers can propose electrical services and questions. GreenPut reviews each draft. Your rates and registrations stay the same.',
    ),
    status,
    problem,
    body,
  );
  let busy = false;
  function fail(message: string) {
    problem.textContent = message;
    problem.focus();
  }
  function active() {
    return allowed() && root.isConnected;
  }
  async function load(message = '') {
    if (!active() || busy) return;
    busy = true;
    problem.textContent = '';
    status.textContent = message || 'Loading proposals…';
    try {
      const { data } = await deps.api.get<{ data: Listing }>(path);
      if (!active()) return;
      status.textContent =
        message ||
        (data.services.length
          ? ''
          : 'No shared electrical services are available.');
      body.replaceChildren();
      if (data.services.length) body.append(editor(data));
      body.append(...data.submissions.map(summary));
      if (message) status.focus();
      else body.querySelector('select')?.focus();
    } catch {
      if (active()) {
        if (!message) status.textContent = '';
        fail(
          'Could not load proposals. Check provider verification and try again.',
        );
        body.replaceChildren(
          button('Reload proposals', () => void load(message)),
        );
      }
    } finally {
      busy = false;
    }
  }

  function editor(data: Listing) {
    const kind = select('kind'),
      base = select('service');
    options(kind, [
      ['question', 'Question'],
      ['branch', 'Branch'],
      ['subflow', 'Subflow'],
      ['service', 'New service'],
    ]);
    options(
      base,
      data.services.map((s) => [s.baseVersionId, s.name + ' · v' + s.version]),
    );
    const name = input('name'),
      slug = input('slug');
    slug.maxLength = 64;
    slug.pattern = '[a-z][a-z0-9\\-]*';
    const details = el(
      'div',
      {},
      field('New service name', name),
      field('Service code (lowercase letters, numbers and hyphens)', slug),
    );
    const questions = el('div', { 'data-bn-editor': '' });
    const rows: {
      ask: HTMLInputElement;
      why: HTMLInputElement;
      yes: HTMLSelectElement;
      no: HTMLSelectElement;
    }[] = [];
    const preview = el('div', { 'data-bn-editor': '' });
    const add = button('Add question', () => {
      append();
      reset();
      rows.at(-1)?.ask.focus();
    });
    const remove = button('Remove last question', () => {
      if (rows.length === 1) return;
      rows.pop();
      questions.lastElementChild?.remove();
      update();
      reset();
      rows.at(-1)?.ask.focus();
    });
    const form = el(
      'form',
      {
        method: 'post',
        action: path,
        'data-bn-editor': '',
        'aria-label': 'Shared service proposal',
      },
      field('Proposal type', kind),
      field('Service to build on', base),
      text(
        'All fields are required. Continue follows the existing service checks and pricing. Unsure answers always go to manual review. Leave out customer and business details.',
      ),
      details,
      questions,
      el('div', { 'data-bn-editor-actions': '' }, add, remove),
      el(
        'button',
        { type: 'submit', 'data-bn-button': '' },
        'Simulate proposal',
      ),
      preview,
    );
    function reset() {
      preview.replaceChildren();
      problem.textContent = '';
    }
    function update() {
      details.hidden = slug.disabled = name.disabled = kind.value !== 'service';
      add.hidden = rows.length >= 6 || kind.value === 'question';
      remove.hidden = rows.length === 1;
      for (const [index, row] of rows.entries()) {
        const choices = [
          ['continue', 'Continue to service'],
          ['review', 'Manual review'],
          ...rows
            .slice(index + 1)
            .map((_, i) => [
              String(i + index + 2),
              'Question ' + (i + index + 2),
            ]),
        ];
        options(row.yes, choices);
        options(row.no, choices);
      }
    }
    function append() {
      if (rows.length >= 6) return;
      const i = rows.length + 1;
      const row = {
        ask: input('ask' + i),
        why: input('why' + i),
        yes: select('yes' + i),
        no: select('no' + i),
      };
      rows.push(row);
      questions.append(
        el(
          'fieldset',
          { 'data-bn-editor': '' },
          el('legend', {}, 'Question ' + i),
          field('Question for the customer', row.ask),
          field('Why it matters', row.why),
          field('If yes', row.yes),
          field('If no', row.no),
        ),
      );
      update();
      row.no.value = 'review';
    }
    append();
    kind.addEventListener('change', update);
    form.addEventListener('input', reset);
    form.addEventListener('change', reset);
    const route = (value: string) =>
      value === 'continue' || value === 'review' ? value : Number(value);
    function command() {
      const source = data.services[base.selectedIndex];
      if (!source) return null;
      const proposal: ServiceProposal = {
        kind: kind.value as ServiceProposal['kind'],
        baseVersionId: source.baseVersionId,
        slug: slug.disabled ? source.slug : slug.value,
        name: name.disabled ? source.name : name.value.trim(),
        questions: rows.map((q) => ({
          ask: q.ask.value.trim(),
          why: q.why.value.trim(),
          yes: route(q.yes.value),
          no: route(q.no.value),
          fallback: 'review',
        })),
      };
      const expectedRevision = Math.max(
        0,
        ...data.submissions
          .filter((row) => row.proposal.slug === proposal.slug)
          .map((row) => row.revision),
      );
      return { proposal, expectedRevision };
    }
    async function send(
      action: 'preview' | 'submit',
      draft: NonNullable<ReturnType<typeof command>>,
    ) {
      if (
        !active() ||
        busy ||
        !body.contains(form) ||
        JSON.stringify(draft) !== JSON.stringify(command())
      )
        return;
      busy = true;
      reset();
      const controls = Array.from(
        form.querySelectorAll<HTMLInputElement>(
          'input:enabled,select:enabled,button:enabled',
        ),
      );
      controls.forEach((node) => (node.disabled = true));
      try {
        const { data: result } = await deps.api.post<{
          data: {
            fixtures: ServiceSubmission['fixtures'];
            id: string;
            revision: number;
          };
        }>(path, { action, ...draft });
        if (!active()) return;
        if (action === 'submit') {
          busy = false;
          await load(
            'Draft ' + result.revision + ' submitted for review · ' + result.id,
          );
          return;
        }
        const heading = el(
          'h4',
          { tabindex: '-1' },
          'Simulated paths for ' + draft.proposal.name,
        );
        preview.append(
          heading,
          fixtures(result.fixtures),
          text(
            'Submitting creates draft ' +
              (draft.expectedRevision + 1) +
              ' and replaces any pending draft for this service in your workspace.',
          ),
          button(
            'Submit for GreenPut review',
            () => void send('submit', draft),
          ),
        );
        heading.focus();
      } catch {
        if (active())
          fail(
            action === 'preview'
              ? 'Use distinct yes and no paths. Reach each question and continue to the service at least once. Check the service code and use plain text.'
              : 'Submission unconfirmed. Reload proposals before trying again.',
          );
      } finally {
        controls.forEach((node) => (node.disabled = false));
        busy = false;
      }
    }
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (busy || !form.reportValidity()) return;
      const draft = command();
      if (!draft) return fail('Choose a current service first.');
      if (kind.value === 'question' && rows.length !== 1)
        return fail('Choose Branch or Subflow for more than one question.');
      void send('preview', draft);
    });
    return form;
  }
  body.append(button('Open service proposals', () => void load()));
  return root;
}

export function contributionReview(signal: AbortSignal) {
  const status = el('p', { role: 'status', tabindex: '-1' });
  const body = el('div', { 'data-bn-editor': '' });
  const root = el(
    'section',
    { 'data-bn-card': '' },
    el('h3', {}, 'Shared service review'),
    text(
      'Review changes to residential electrical services. Publication changes the version offered for new subscriptions. Existing providers and quotes keep their approved versions.',
    ),
    status,
    body,
  );
  let busy = false;
  async function request(command?: object) {
    const response = await fetch(
      resolveGreenPutApiBase() + '/api/admin/service-contributions',
      {
        credentials: 'include',
        cache: 'no-store',
        redirect: 'error',
        signal,
        ...(command
          ? {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(command),
            }
          : {}),
      },
    );
    if (!response.ok) throw Error();
    return (await response.json()).data;
  }
  async function load(command?: object) {
    if (signal.aborted || busy || !root.isConnected) return;
    busy = true;
    body.replaceChildren();
    status.textContent = 'Checking service review…';
    try {
      const result = command ? await request(command) : null;
      const { submissions }: { submissions: ServiceSubmission[] } =
        await request();
      if (signal.aborted) return;
      status.textContent = result
        ? [result.status, result.id, result.releaseId]
            .filter(Boolean)
            .join(' · ')
        : submissions.length + ' proposals';
      for (const row of submissions) {
        const node = summary(row);
        const controls = el('div', { 'data-bn-editor-actions': '' });
        const act = (label: string, action: string) =>
          button(label, () => {
            if (signal.aborted || !body.contains(node)) return;
            const release = action === 'publish' || action === 'rollback';
            const command = {
              id: row.id,
              action,
              ...(release ? { confirmSharedRelease: true } : {}),
              ...(action === 'rollback' ? { releaseId: row.releaseId } : {}),
            };
            if (action === 'simulate') return void load(command);
            const cancel = button('Cancel', () => void load());
            controls.replaceChildren(
              text(
                label +
                  ' for ' +
                  row.proposal.name +
                  ' draft ' +
                  row.revision +
                  '?',
              ),
              cancel,
              button(
                'Confirm ' + label.toLowerCase(),
                () => void load(command),
              ),
            );
            cancel.focus();
          });
        if (row.status === 'submitted')
          controls.append(act('Simulate every branch', 'simulate'));
        if (row.status === 'simulated')
          controls.append(act('Approve proposal', 'approve'));
        if (['submitted', 'simulated'].includes(row.status))
          controls.append(act('Decline proposal', 'decline'));
        if (row.status === 'approved')
          controls.append(act('Publish to shared catalog', 'publish'));
        if (row.canRollback)
          controls.append(act('Roll back shared release', 'rollback'));
        node.append(controls);
        body.append(node);
      }
    } catch {
      if (!signal.aborted) {
        status.textContent =
          'Review unconfirmed. Check administrator access and reload before continuing.';
        body.append(button('Reload service review', () => void load()));
      }
    } finally {
      busy = false;
      if (!signal.aborted) status.focus();
    }
  }
  body.append(button('Review provider proposals', () => void load()));
  return root;
}
