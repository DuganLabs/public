import { isApiError } from '@basenative/fetch';
import type { PlatformDeps } from '../../deps.js';
import { el } from '../../lib/dom.js';
import { formatCurrency, parseDollars } from '../../lib/format.js';
import { field } from '../shared/field.js';
import type {
  AnswerSpec,
  GroupField,
} from '../../../../../libs/shared/pricing/src/types.js';

const path = '/api/intake/vertical';
type Rate<T> = T | { value: T };
interface Rates {
  labor: { electrician_hourly: Rate<number> };
  fees: {
    minimum_job: Rate<number>;
    trip_charge: Rate<number>;
    trip_charge_policy: Rate<string>;
  };
  materials: {
    markup_pct: Rate<number>;
    catalog: Record<string, { label: string; cost: number; unit: string }>;
  };
}
interface Listing {
  template: { id: string; rates: Rates } | null;
  currentRates: { id: string; version: number; rates: Rates } | null;
  services: {
    slug: string;
    name: string;
    version: number;
    fsmVersionId: string;
    subflows: string[];
  }[];
  subscriptions: {
    id: string;
    slug: string;
    version: number;
    rateVersion: number;
    approvedAt: string;
    qualifiedUntil: string;
    withdrawnAt: string | null;
    serviceZips: string[];
  }[];
}
type Facts = Record<string, string | string[]>;
interface Qualification {
  result:
    | {
        status: 'question';
        screen: {
          ask?: { question: string; help?: string };
          answer: AnswerSpec;
        };
      }
    | { status: 'review'; reason: string }
    | { status: 'quote'; low: number; high: number; durationMinutes: number };
  offer: { timezone: string; slots: { startUtc: string }[] } | null;
}

const value = <T extends number | string>(rate: Rate<T>) =>
  typeof rate === 'object' ? rate.value : rate;
const text = (message: string) => el('p', {}, message);
const button = (label: string, act: () => void) => {
  const control = el(
    'button',
    { type: 'button', 'data-bn-button': '', 'data-bn-variant': 'secondary' },
    label,
  );
  control.addEventListener('click', act);
  return control;
};
const input = (
  name: string,
  type = 'text',
  extra: Record<string, string> = {},
) => el('input', { name, type, required: true, 'data-bn-input': '', ...extra });
const confirm = (name: string, label: string) =>
  el(
    'label',
    {},
    el('input', { name, type: 'checkbox', required: true }),
    ' ' + label,
  );
function form(
  title: string,
  label: string,
  controls: HTMLElement[],
  submit: (body: FormData) => void,
) {
  const node = el(
    'form',
    { method: 'post', action: path, 'aria-label': title, 'data-bn-card': '' },
    el('h4', {}, title),
    ...controls,
    el(
      'button',
      { type: 'submit', 'data-bn-button': '', 'data-bn-variant': 'primary' },
      label,
    ),
  );
  node.addEventListener('submit', (event) => {
    event.preventDefault();
    if (node.isConnected && node.reportValidity()) submit(new FormData(node));
  });
  return node;
}

/** Keep a provider's controls separate from legacy workspace definitions.
 * No registry read on page load or mutation on a selector change. */
export function verticalPanel(deps: PlatformDeps, allowed: () => boolean) {
  const status = el('p', { role: 'status' });
  const body = el('div', { 'data-bn-review-list': '' });
  const heading = el('h3', { tabindex: '-1' }, 'Residential electrical');
  const panel = el(
    'section',
    { 'data-bn-card': '', 'data-testid': 'vertical-services' },
    heading,
    text(
      'GreenPut maintains the questions. Your business sets its prices, qualifications and service area.',
    ),
    status,
    body,
  );
  let busy = false;
  const owner = () => deps.auth.user()?.role === 'owner';
  async function run(task: () => Promise<void>) {
    if (busy || !allowed() || !panel.isConnected) return;
    busy = true;
    body.inert = true;
    status.textContent = 'Checking shared services…';
    try {
      await task();
    } catch (error) {
      if (!allowed()) body.replaceChildren();
      status.textContent =
        isApiError(error) && error.status === 403
          ? 'A verified owner or administrator linked to this business is required.'
          : isApiError(error) && error.status === 409
            ? 'The subscription or rates changed. Reload and check the current versions.'
            : 'Could not confirm the result. Reload shared services before trying again.';
      if (allowed()) body.replaceChildren(reload());
    } finally {
      busy = false;
      body.inert = false;
      if (panel.isConnected) heading.focus();
    }
  }
  async function load(message = '') {
    const { data } = await deps.api.get<{ data: Listing }>(path);
    if (!allowed()) return;
    status.textContent = message;
    show(data);
  }
  const reload = () =>
    button('View shared services', () => void run(() => load()));
  const change = (command: unknown, description: string) =>
    void run(async () => {
      if (!owner()) throw Error();
      const { data } = await deps.api.post<{ data: { id: string } }>(
        path,
        command,
      );
      if (allowed()) await load(description + ' Receipt ' + data.id + '.');
    });
  function show(list: Listing) {
    const { template, currentRates, services, subscriptions } = list;
    body.replaceChildren(
      text(
        currentRates
          ? 'Current rate card v' +
              currentRates.version +
              '. Active services keep their approved rates until you withdraw and reselect them.'
          : 'Save a rate card before choosing services. Your existing estimates stay unchanged.',
      ),
    );
    if (!services.length)
      body.append(text('No shared services have been released here yet.'));
    if (owner() && template) {
      body.append(
        button(currentRates ? 'Edit rates' : 'Set rates', () => {
          if (allowed() && owner() && !busy) editRates(list, template);
        }),
      );
    } else if (!template)
      body.append(text('The electrical rate template is unavailable.'));
    for (const service of services) {
      const row = el(
        'section',
        { 'data-bn-card': '' },
        el('h4', {}, service.name + ' · v' + service.version),
        text(
          service.subflows.map((name) => name.replaceAll('_', ' ')).join(' · '),
        ),
      );
      if (
        owner() &&
        currentRates &&
        !subscriptions.some((s) => s.slug === service.slug && !s.withdrawnAt)
      ) {
        row.append(
          button('Choose ' + service.name, () => {
            if (!allowed() || busy || !owner()) return;
            const zips = input('zips', 'text', {
              pattern: '[0-9]{5}(, *[0-9]{5})*',
              maxlength: '3000',
            });
            const expiry = input('expiry', 'date', {
              min: new Date().toISOString().slice(0, 10),
            });
            body.replaceChildren(
              button('Cancel', () => show(list)),
              form(
                service.name,
                'Confirm subscription',
                [
                  text(
                    'Service v' +
                      service.version +
                      ' with rate card v' +
                      currentRates.version +
                      '. This enables internal estimates only.',
                  ),
                  field(
                    'Service ZIP codes (five digits each, separated by commas)',
                    zips,
                  ),
                  field('Qualified through (UTC)', expiry),
                  confirm(
                    'qualified',
                    'I confirm our qualifications, coverage and rates for this service.',
                  ),
                ],
                () =>
                  change(
                    {
                      action: 'subscribe',
                      fsmVersionId: service.fsmVersionId,
                      rateCardVersionId: currentRates.id,
                      serviceZips: zips.value.split(',').map((s) => s.trim()),
                      qualifiedUntil: expiry.value + 'T23:59:59Z',
                      confirmQualificationAndRates: true,
                    },
                    'Subscription confirmed.',
                  ),
              ),
            );
            zips.focus();
          }),
        );
      }
      body.append(row);
    }
    for (const s of subscriptions) {
      const name =
        services.find((service) => service.slug === s.slug)?.name ?? s.slug;
      const expired = Date.parse(s.qualifiedUntil) < Date.now();
      const state = s.withdrawnAt
        ? 'Withdrawn'
        : expired
          ? 'Qualification expired'
          : 'Subscribed';
      const row = el(
        'section',
        { 'data-bn-card': '' },
        el('h4', {}, name + ' · ' + state),
        text(
          'Service v' +
            s.version +
            ' · Rate card v' +
            s.rateVersion +
            ' · Approved ' +
            s.approvedAt +
            ' UTC',
        ),
        text(
          'ZIP codes ' +
            s.serviceZips.join(', ') +
            ' · Qualified through ' +
            s.qualifiedUntil.slice(0, 10) +
            ' UTC',
        ),
      );
      if (!s.withdrawnAt) {
        if (!expired)
          row.append(button('Try ' + name, () => void qualify(s.id, {}, list)));
        if (owner())
          row.append(
            button('Review withdrawal of ' + name, () => {
              if (!allowed() || busy || !owner()) return;
              body.replaceChildren(
                button('Cancel', () => show(list)),
                form(
                  name,
                  'Withdraw subscription',
                  [
                    confirm(
                      'withdraw',
                      'Stop new estimates for this subscription. Existing quotes keep their original terms.',
                    ),
                  ],
                  () =>
                    change(
                      { action: 'withdraw', subscriptionId: s.id },
                      'Subscription withdrawn.',
                    ),
                ),
              );
              heading.focus();
            }),
          );
      }
      body.append(row);
    }
  }
  function editRates(
    list: Listing,
    template: NonNullable<Listing['template']>,
  ) {
    const rates = list.currentRates?.rates ?? template.rates;
    const amount = (
      name: string,
      label: string,
      v: Rate<number>,
      min = '0',
      max = '1000000',
    ) => {
      const control = input(name, 'text', {
        value: String(value(v)),
        pattern: '[0-9]+([.][0-9]{1,2})?',
        inputmode: 'decimal',
      });
      const check = () => {
        const valid =
          Number(control.value) >= Number(min) &&
          Number(control.value) <= Number(max);
        control.setCustomValidity(
          valid ? '' : 'Enter an amount between ' + min + ' and ' + max + '.',
        );
      };
      control.addEventListener('input', check);
      check();
      return field(label, control);
    };
    const trip = el(
      'select',
      { name: 'tripPolicy', required: true, 'data-bn-input': '' },
      el('option', { value: 'diagnostic_only' }, 'Diagnostic visits only'),
      el('option', { value: 'always' }, 'Every job'),
      el('option', { value: 'never' }, 'Never'),
    );
    trip.value = value(rates.fees.trip_charge_policy);
    const materials = Object.entries(rates.materials.catalog);
    const controls = [
      text(
        'Review the amounts in US dollars. The starting template contains example prices. Saving leaves existing subscriptions unchanged.',
      ),
      amount(
        'hourly',
        'Hourly labor rate',
        rates.labor.electrician_hourly,
        '0.01',
      ),
      amount('minimum', 'Minimum job price', rates.fees.minimum_job),
      amount('trip', 'Trip charge', rates.fees.trip_charge),
      field('Apply the trip charge', trip),
      amount(
        'markup',
        'Material markup (%)',
        rates.materials.markup_pct,
        '0',
        '100',
      ),
      el(
        'details',
        {},
        el('summary', {}, 'Review material costs'),
        ...materials.map(([key, m]) =>
          amount('item-' + key, m.label + ' per ' + m.unit, m.cost),
        ),
      ),
      confirm(
        'terms',
        'I approve the template and these rates for new subscriptions.',
      ),
    ];
    body.replaceChildren(
      button('Cancel', () => show(list)),
      form('Rate card', 'Save rate version', controls, (data) => {
        const cents = (name: string) => parseDollars(String(data.get(name)));
        change(
          {
            action: 'rates',
            templateId: template.id,
            expectedVersion: list.currentRates?.version ?? 0,
            hourlyCents: cents('hourly'),
            minimumCents: cents('minimum'),
            tripCents: cents('trip'),
            tripPolicy: data.get('tripPolicy'),
            markupPercent: Number(data.get('markup')),
            materialCents: Object.fromEntries(
              materials.map(([key]) => [key, cents('item-' + key)]),
            ),
            confirmTemplateAndOverrides: true,
          },
          'Rates saved.',
        );
      }),
    );
    body.querySelector('input')?.focus();
  }
  function qualify(subscriptionId: string, answers: Facts, list: Listing) {
    return run(async () => {
      const { data } = await deps.api.post<{ data: Qualification }>(path, {
        action: 'qualify',
        subscriptionId,
        answers,
      });
      if (!allowed()) return;
      const { result, offer } = data;
      status.textContent =
        'Trial estimate only. No details shared, time reserved or payment taken.';
      body.replaceChildren(button('Back to shared services', () => show(list)));
      if (result.status === 'review') {
        body.append(
          text(
            result.reason === 'panel_review_required'
              ? 'A qualified reviewer must check the panel before an estimate is available.'
              : 'The job needs review before a price can be offered.',
          ),
        );
      } else if (result.status === 'quote') {
        const first = offer?.slots[0];
        body.append(
          text(
            formatCurrency(result.low) +
              ' – ' +
              formatCurrency(result.high) +
              ' · ' +
              result.durationMinutes +
              ' minutes',
          ),
          text(
            first && offer
              ? 'First available time ' +
                  new Date(first.startUtc).toLocaleString(undefined, {
                    timeZone: offer.timezone,
                  }) +
                  ' (' +
                  offer.timezone +
                  ')'
              : 'No available times.',
          ),
        );
      } else {
        const { answer, ask } = result.screen;
        const fields =
          answer.type === 'group' ? (answer.fields ?? []) : [answer];
        const controls = fields.map((spec: AnswerSpec | GroupField) => {
          const name = spec.key ?? '';
          const label = spec.label ?? ask?.question ?? name;
          if (spec.type === 'multi_choice')
            return el(
              'fieldset',
              {},
              el('legend', {}, label),
              ...(spec.options ?? []).map((option) =>
                el(
                  'label',
                  {},
                  el('input', { name, type: 'checkbox', value: option.value }),
                  ' ' + option.label,
                ),
              ),
            );
          if (spec.type === 'choice')
            return field(
              label,
              el(
                'select',
                { name, required: true, 'data-bn-input': '' },
                el('option', { value: '' }, 'Choose…'),
                ...(spec.options ?? []).map((option) =>
                  el('option', { value: option.value }, option.label),
                ),
              ),
            );
          return field(
            label,
            spec.type === 'measurement'
              ? input(name, 'number', {
                  min: String(spec.min ?? 0),
                  max: String(spec.max ?? 100000),
                  step: String(spec.step ?? 'any'),
                })
              : input(
                  name,
                  'text',
                  spec.type === 'zip'
                    ? { pattern: '[0-9]{5}', inputmode: 'numeric' }
                    : {},
                ),
          );
        });
        if (ask?.help) body.append(text(ask.help));
        body.append(
          form(
            ask?.question ?? 'Check qualification',
            'Continue',
            controls,
            (data) => {
              const next = { ...answers };
              for (const spec of fields)
                if (spec.key)
                  next[spec.key] =
                    spec.type === 'multi_choice'
                      ? data.getAll(spec.key).map(String)
                      : String(data.get(spec.key));
              void qualify(subscriptionId, next, list);
            },
          ),
        );
      }
    });
  }
  body.append(reload());
  return panel;
}
