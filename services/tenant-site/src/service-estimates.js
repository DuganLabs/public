import { effectiveDate } from './service-time.js';
// Read-only connection to GreenPut's *published* authoring format. No lead,
// appointment, quote session or payment is created by an estimate.
import { providerMapped } from './provider-grants.js';
import { bnAccordion, bnGroupedList, bnWorkspace, bnWorkspaceDirectory, html, htmlHeaders, json } from '@duganlabs/basenative';
import { bnRelationship } from '@duganlabs/basenative/relationship';
import { canAccessExperience, TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { readBoundedText } from '@duganlabs/greenput/tenant-request';
import { compileServiceDefinition } from '../../../apps/greenput-platform/workspace/libs/shared/pricing/src/service-definition.ts';
import { DURATION_GRANULARITY_MINUTES } from '../../../apps/greenput-platform/workspace/libs/shared/pricing/src/duration.ts';
import { SLOT_GRID_MINUTES } from '../../../apps/greenput-platform/workspace/libs/shared/scheduling/src/slots.ts';
import {
  ELIGIBLE_SERVICES_SQL,
  SERVICE_READY_SQL,
  validZone,
} from '../../../apps/greenput-platform/workspace/libs/shared/pricing/src/store.ts';
import { OUTSTANDING_LEAD_FEES_SQL } from '../../../apps/greenput-platform/workspace/libs/shared/models/src/lead-receive-gate.ts';
import { step } from '../../../apps/greenput-platform/workspace/libs/shared/pricing/src/session.ts';

const slugPattern = /^[a-z][a-z0-9-]{0,63}$/;
const allowedChoice = ['yes', 'no', 'unknown'];
const currency = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const errors = (status) => json({ error: status === 404 ? 'not-found' : 'estimate-unavailable' }, status);
const label = (text) =>
  typeof text === 'string' &&
  text.trim() === text &&
  text.length > 0 &&
  text.length <= 160 &&
  !/[<>\p{Cc}]/u.test(text);

// No runtime alias or ability to switch workspace or publication from a URL.
export function estimatesConfigured(env, registry, tenant) {
  const scope = env.HIPOWER_SERVICE_RELEASES;
  return (
    registry === TENANT_EXPERIENCES &&
    tenant === TENANT_EXPERIENCES.hipowerinc &&
    tenant.registration === 'owner-only' && tenant.projectMode === 'business' &&
    typeof env.GREENPUT_OWNER_ID === 'string' && !!env.GREENPUT_OWNER_ID &&
    env.ALLOW_PREVIEW_HOST !== 'true' &&
    env.HIPOWER_ESTIMATES_ENABLED === 'true' &&
    typeof scope?.workspaceId === 'string' &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(scope.workspaceId) &&
    scope.workspaceId === env.TENANT_WORKSPACES?.hipowerinc &&
    !!scope.publications &&
    typeof scope.publications === 'object' &&
    !Array.isArray(scope.publications) &&
    Object.keys(scope.publications).length > 0 &&
    Object.keys(scope.publications).length <= 12 &&
    Object.entries(scope.publications).every(
      ([slug, id]) => slugPattern.test(slug) && typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id),
    )
  );
}

function checkedDefinition(value, slug) {
  return (
    value?.slug === slug &&
    label(value.name) &&
    label(value.description) &&
    Array.isArray(value.qualification) &&
    value.qualification.length > 0 &&
    value.qualification.length <= 12 &&
    value.qualification.every(
      (item) => label(item?.question) && label(item.why) && ['yes', 'no'].includes(item.qualifiesWhen),
    ) &&
    Number.isInteger(value.durationMinutes) &&
    value.durationMinutes >= 15 &&
    value.durationMinutes <= 1440 &&
    value.durationMinutes % 15 === 0 &&
    Number.isInteger(value.hourlyRateCents) &&
    value.hourlyRateCents > 0 &&
    value.hourlyRateCents <= 100_000_000 &&
    Number.isInteger(value.spreadPercent) &&
    value.spreadPercent >= 0 &&
    value.spreadPercent <= 100
  );
}

// The shared readiness check measures a window's length. For this one-path
// service format the job also has to start on the local grid, with room
// after the rounded duration for travel. Live capacity remains with offerSlots.
const minutes = column => `(substr(${column},1,2)*60 + substr(${column},4,2))`;
const roundUp = (value, grid) => `((${value} + ${grid - 1}) / ${grid}) * ${grid}`;
const scheduleSql = `typeof(w.concurrent_jobs)='integer' AND w.concurrent_jobs>=1
  AND typeof(w.travel_buffer_minutes) IN ('integer','real') AND w.travel_buffer_minutes>=0
  AND typeof(w.booking_lead_hours) IN ('integer','real')
  AND typeof(w.booking_horizon_days) IN ('integer','real')
  AND w.booking_lead_hours>=0 AND w.booking_lead_hours<w.booking_horizon_days*24
  AND EXISTS (SELECT 1 FROM workspace_availability a
    WHERE a.workspace_id=w.id AND typeof(a.weekday)='integer' AND a.weekday BETWEEN 0 AND 6 AND a.is_open=1
      AND a.opens_at GLOB '[0-2][0-9]:[0-5][0-9]' AND a.opens_at<'24:00'
      AND a.closes_at GLOB '[0-2][0-9]:[0-5][0-9]' AND a.closes_at<'24:00'
      AND ${roundUp(minutes('a.opens_at'), SLOT_GRID_MINUTES)}
        + ${roundUp("json_extract(r.definition_json,'$.durationMinutes')", DURATION_GRANULARITY_MINUTES)}
        + w.travel_buffer_minutes <= ${minutes('a.closes_at')})`;
export const estimateServicesSql = `${ELIGIBLE_SERVICES_SQL} AND ${scheduleSql}`;

// Start from the bounded list of approved mappings. Only the estimate query
// supplies offer content. The remaining joins report one reason to review an
// excluded mapping, without selecting any replacement or draft details.
const reviewSql = `
  SELECT a.slug AS mapped_slug, reviewer.email_verified_at AS reviewer_verified_at, e.*,
    CASE
      WHEN e.slug IS NOT NULL THEN 'candidate'
      WHEN b.workspace_id IS NULL THEN 'business'
      WHEN b.suspended_at IS NOT NULL THEN 'suspended'
      WHEN w.id IS NULL THEN 'business'
      WHEN r.id IS NULL OR r.published_at IS NULL THEN 'mapping'
      WHEN r.withdrawn_at IS NOT NULL THEN 'withdrawn'
      WHEN EXISTS (
        SELECT 1 FROM workspace_service_revisions newer
        JOIN pricing_fsm_versions v ON v.id=newer.id AND v.fsm_id=f.id AND v.status='published'
        WHERE newer.id=f.current_version_id AND newer.workspace_id=w.id AND newer.slug=r.slug
          AND newer.revision>r.revision AND newer.published_at IS NOT NULL
      ) THEN 'replaced'
      WHEN f.current_version_id IS NOT r.id THEN 'publication'
      WHEN NOT EXISTS (SELECT 1 FROM users u WHERE u.workspace_id=w.id AND u.role='owner')
        OR NOT EXISTS (SELECT 1 FROM users u WHERE u.workspace_id=w.id AND u.id=r.published_by
          AND u.role IN ('owner','admin') AND datetime(u.email_verified_at) IS NOT NULL) THEN 'authority'
      WHEN w.billing_status IS NOT 'active' OR coalesce(length(trim(w.stripe_customer_id)),0)=0 THEN 'billing'
      WHEN typeof(w.lead_fee_override_usd)<>'integer' OR w.lead_fee_override_usd<=0 THEN 'fee'
      WHEN (${OUTSTANDING_LEAD_FEES_SQL})>0 THEN 'collection'
      WHEN json_type(r.definition_json,'$.durationMinutes') IS NOT 'integer'
        OR json_extract(r.definition_json,'$.durationMinutes') NOT BETWEEN 15 AND 1440
        OR json_extract(r.definition_json,'$.durationMinutes')%15<>0 THEN 'definition'
      WHEN (${SERVICE_READY_SQL}) IS NOT TRUE OR (${scheduleSql}) IS NOT TRUE THEN 'schedule'
      ELSE 'publication'
    END AS issue
  FROM approved a
  JOIN users reviewer ON reviewer.workspace_id=? AND reviewer.id=? AND reviewer.role='owner'
  LEFT JOIN available e ON e.slug=a.slug AND e.publication_id=a.publication_id
  LEFT JOIN consumer_data_businesses b ON b.workspace_id=? AND b.tenant_id=? AND b.source='hipowerinc'
  LEFT JOIN workspaces w ON w.id=b.workspace_id AND b.suspended_at IS NULL
  LEFT JOIN workspace_service_revisions r ON r.workspace_id=w.id AND r.slug=a.slug AND r.publication_id=a.publication_id
  LEFT JOIN pricing_fsms f ON f.workspace_id=w.id AND f.slug=r.slug`;

async function checkedRows(statement) {
  const { success, error, results } = await statement.all();
  if (success === false || error || !Array.isArray(results)) throw new Error('Service check unavailable');
  return results;
}

async function publicationRows(env, entry, requested, review = false) {
  const { workspaceId, publications } = env.HIPOWER_SERVICE_RELEASES;
  const db = env.GREENPUT_DB;
  if (!db?.prepare || db === env.DB) throw new Error('Service store unavailable');
  const selected = Object.entries(publications).filter(([slug]) => !requested || slug === requested);
  if (!selected.length) return [];
  const scope = `WITH eligible AS (${estimateServicesSql}),
    approved(slug,publication_id) AS (VALUES ${selected.map(() => '(?,?)').join(',')})`;
  const available = `SELECT e.*,r.definition_json,v.graph_json,rv.rates_json,r.publication_id,
      r.published_at,u.email_verified_at
    FROM eligible e
    JOIN workspace_service_revisions r ON r.id=e.current_version_id
    JOIN approved a ON a.slug=e.slug AND a.publication_id=r.publication_id
    JOIN pricing_fsm_versions v ON v.id=e.current_version_id
    JOIN rate_card_versions rv ON rv.id=e.rate_card_version_id
    JOIN consumer_data_businesses b ON b.workspace_id=e.workspace_id
    JOIN users u ON u.workspace_id=e.workspace_id AND u.id=r.published_by
    WHERE b.tenant_id=? AND b.source='hipowerinc' AND b.suspended_at IS NULL
      AND u.role IN ('owner','admin') AND u.email_verified_at IS NOT NULL
      AND length(r.definition_json)<=16000 AND length(v.graph_json)<=64000 AND length(rv.rates_json)<=4000`;
  const sql = review ? `${scope}, available AS (${available}) ${reviewSql}`
    : `${scope} ${available} ORDER BY e.name,e.slug`;
  const args = [workspaceId, workspaceId, workspaceId, ...selected.flat(), entry.tenantId];
  if (review) args.push(
    workspaceId, workspaceId, // Outstanding fees in the diagnostic query.
    workspaceId, env.GREENPUT_PROVIDER_OPERATOR.actorId, workspaceId, entry.tenantId,
  );
  const results = await checkedRows(db.prepare(sql).bind(...args));
  // An empty review has no current operator row. A partial or duplicate read
  // cannot supply evidence for the affected mapping.
  if (review && (!results.length || results.some(row => !effectiveDate(row?.reviewer_verified_at, Date.now(), true)))) {
    throw 403;
  }
  // Exclude ambiguous mappings.
  // Preserve independent, verified mappings in their original order.
  const approved = new Map(selected);
  const unique = new Map();
  for (const row of results) {
    const slug = review ? row?.mapped_slug : row?.slug;
    if (!approved.has(slug)) throw new Error('Unexpected service mapping');
    const matches = row.workspace_id === workspaceId && row.slug === slug && row.publication_id === approved.get(slug);
    const diagnostic = review && row.issue !== 'candidate';
    unique.set(slug, !unique.has(slug) && (diagnostic || matches) ? row : null);
  }
  return [...unique.values()].filter(Boolean);
}

// Recompile only the narrow first-party authoring format. No arbitrary
// expressions or contact fields from a stored graph are executed.
function verifiedOffer(row, now) {
  if (!effectiveDate(row.published_at, now) || !effectiveDate(row.email_verified_at, now, true)) return null;
  if (!Number.isSafeInteger(row.revision) || row.revision < 1 ||
      ![row.current_version_id, row.rate_card_version_id, row.timezone].every(label)) return null;
  const definition = JSON.parse(row.definition_json);
  if (!validZone(row) || !checkedDefinition(definition, row.slug)) return null;
  const compiled = compileServiceDefinition(definition);
  if (
    !compiled ||
    row.name !== definition.name ||
    row.description !== definition.description ||
    compiled.machine.vertical !== row.vertical ||
    JSON.stringify(compiled.machine) !== row.graph_json ||
    JSON.stringify(compiled.rateCard) !== row.rates_json
  ) return null;
  return { ...compiled, definition, revision: row.revision, revisionId: row.current_version_id,
    rateId: row.rate_card_version_id, publicationId: row.publication_id, definitionJson: row.definition_json,
    publisherVerifiedAt: row.email_verified_at, publishedAt: row.published_at };
}

async function offers(env, entry, requested) {
  const results = await publicationRows(env, entry, requested);
  const items = [];
  const now = Date.now();
  for (const row of results) {
    const item = verifiedOffer(row, now);
    if (!item) continue;
    if (requested) {
      const bytes = new TextEncoder().encode(
        JSON.stringify([
          entry.tenantId,
          entry.config.version,
          row.slug,
          row.current_version_id,
          row.publication_id,
          row.revision,
          row.rate_card_version_id,
          row.definition_json,
        ]),
      );
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      item.token = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    }
    items.push(item);
  }
  return items;
}

export function priceLabel({ low, high }) {
  return low === high ? currency.format(low) : currency.format(low) + ' to ' + currency.format(high);
}

// The priced quantity and the time the scheduling engine reserves can
// differ. Display both using the compiled preview.
export function visitPlan({ definition, preview }) {
  const work = definition.durationMinutes;
  const length = preview.appointmentMinutes;
  return work === length ? length + ' minutes'
    : work + ' minutes of work · ' + length + ' minutes for the appointment';
}

const reviewReasons = {
  unknown: ['Status unavailable', 'The service records could not be checked. Try again before making changes.'],
  business: ['Business unverified', 'Confirm that the workspace is linked to this HiPowerInc site.'],
  suspended: ['Business suspended', 'Review the business status in GreenPut.'],
  mapping: ['Publication unverified', 'Check the reviewed mapping against the exact publication in GreenPut.'],
  withdrawn: ['Withdrawn', 'Review a new publication before offering this service again.'],
  replaced: ['Replaced', 'Review the newer publication separately before updating the mapping.'],
  publication: ['Publication check failed', 'Check the current service version and its published rate card.'],
  authority: ['Authority check failed', 'Confirm workspace ownership and the publisher’s verified role.'],
  billing: ['Billing check failed', 'Check active billing and the linked billing account.'],
  fee: ['Lead fee unavailable', 'Verify the approved whole-dollar fee in GreenPut.'],
  collection: ['Billing hold', 'Review failed or processing fees and top-ups in GreenPut.'],
  definition: ['Release details do not match', 'Compare the reviewed definition, questions and rates with the published version.'],
  schedule: ['Schedule check failed', 'Check the time zone, booking limits and crew capacity. Visits start on the hour or half hour. Allow time for the full visit and travel before closing.'],
  zone: ['Time zone unavailable', 'Review the workspace time zone before offering appointments.'],
};

// Walk the same choices as the estimate form, stopping at the contact
// boundary. Only the verified, single-path authoring format is supported.
function qualificationPreview({ definition, machine, rateCard, preview }, summary) {
  const items = [{
    title: 'Visit duration · ' + visitPlan({ definition, preview }),
    detail: 'Estimated price · ' + priceLabel(preview),
  }];
  const answers = {};
  let progress = step(machine, rateCard, answers);
  for (const [index, question] of definition.qualification.entries()) {
    const { ask, answer } = progress.screen;
    if (answer.type !== 'choice') throw new Error('Unexpected qualification question');
    const branches = answer.options.map(({ label, value }) => ({
      label, value, next: step(machine, rateCard, { ...answers, [answer.key]: value }),
    }));
    const pass = branches.find(choice => choice.value === question.qualifiesWhen);
    const review = branches.filter(choice => choice !== pass);
    const title = review[0]?.next.result?.title;
    const last = index + 1 === definition.qualification.length;
    if (pass?.next.status !== 'question' || (pass.next.screen.stateId === 'contact') !== last ||
        !title || review.length !== 2 || review.some(({ next }) =>
          next.status !== 'complete' || next.result.kind !== 'no_quote' || next.result.title !== title)) {
      throw new Error('Unexpected qualification outcome');
    }
    items.push(
      { title: (index + 1) + '. ' + ask.question, detail: ask.why },
      { title: 'If ' + pass.label + (last ? ', show the estimate' : ', ask the next question'),
        detail: 'If ' + review.map(choice => choice.label).join(' or ') + ', show “' + title + '”' },
    );
    answers[answer.key] = pass.value;
    progress = pass.next;
  }
  return html`${bnAccordion({ summary, content: html`
    ${bnGroupedList({ items, inset: false, className: 'workspace-stack', ariaLabel: 'Qualification for ' + definition.name })}
  ` })}`;
}

function serviceAdminView(env, rows, now) {
  const { publications } = env.HIPOWER_SERVICE_RELEASES;
  const mappings = Object.keys(publications);
  const eligible = [];
  const blocked = [];
  for (const [i, slug] of mappings.entries()) {
    const mapping = 'Mapping ' + (i + 1);
    const row = rows?.find(row => row.mapped_slug === slug);
    let issue = row?.issue;
    if (issue === 'candidate') {
      try {
        const offer = verifiedOffer(row, now);
        if (offer) {
          const summary = 'Qualification preview · ' + mapping + (mappings.length > 1 ? ' · ' + offer.definition.name : '');
          eligible.push([{
            title: offer.definition.name,
            detail: [mapping, 'Revision ' + offer.revision, priceLabel(offer.preview)].join(' · '),
            href: '/services/' + slug,
          }, qualificationPreview(offer, summary)]);
          continue;
        }
        issue = validZone(row) ? 'definition' : 'zone';
      } catch {
        issue = 'unknown';
      }
    }
    const [status, detail] = Object.hasOwn(reviewReasons, issue) ? reviewReasons[issue] : reviewReasons.unknown;
    blocked.push({ title: mapping + ' · ' + status, detail });
  }
  return {
    title: 'Service readiness',
    context: 'HiPowerInc · Owner only',
    links: [
      { href: '/', label: 'Administration' },
      ...(eligible.length ? [{ href: '/services', label: 'Service estimates' }] : []),
      { href: '/logout', label: 'Sign out' },
    ],
    ...bnRelationship({
      sections: [
        {
          title: 'Eligible estimates',
          description: eligible.length + ' of ' + mappings.length + ' verified for private review. Public estimates remain off.',
          items: eligible.flat(),
        },
        ...(blocked.length ? [{
          title: 'Needs review',
          description: 'Numbers follow the reviewed mapping order. Check each issue in GreenPut, then run the checks again.',
          items: blocked,
        }] : []),
      ],
      sidebar: [
        {
          title: 'Release review',
          description:
            'These checks are read-only. Confirm payment arrangements and appointment capacity separately.',
          items: [{ title: 'Check again', href: '/service-readiness' }],
        },
      ],
    }),
  };
}

async function readAnswers(request, release) {
  if (request.method !== 'POST') return [];
  if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/x-www-form-urlencoded')
    throw 415;
  const form = new URLSearchParams(await readBoundedText(request, 512));
  if (
    form.size !== 4 ||
    !['action', 'token', 'previous', 'answer'].every((key) => form.getAll(key).length === 1) ||
    form.get('action') !== 'next'
  )
    throw 400;
  if (form.get('token') !== release.token) throw 409;
  const values = form.get('previous') ? form.get('previous').split(',') : [];
  values.push(form.get('answer'));
  if (
    values.length > release.definition.qualification.length ||
    !values.every((v) => allowedChoice.includes(v))
  )
    throw 400;
  return values;
}

function questions(release, values, path) {
  const { machine, rateCard, token, definition, preview } = release;
  const answers = {};
  let progress = step(machine, rateCard, answers);
  for (const value of values) {
    if (progress.status !== 'question' || progress.screen.answer.type !== 'choice') throw 400;
    answers[progress.screen.answer.key] = value;
    progress = step(machine, rateCard, answers);
  }
  if (progress.status === 'complete') {
    if (progress.result.kind !== 'no_quote') throw 409;
    return {
      sections: [
        {
          title: progress.result.title,
          description: 'No estimate is available for these answers. No request has been submitted.',
        },
      ],
    };
  }
  // The bounded compiler produces exactly one priced branch. Stop before
  // contact collection. Display the compiler's range for this verified path.
  if (progress.screen.stateId === 'contact' && values.length === definition.qualification.length) {
    return {
      sections: [
        {
          title: 'Estimated price',
          description: priceLabel(preview),
          items: [
            { title: 'Visit duration', detail: visitPlan(release) },
            { title: 'What this covers', detail: definition.description },
            {
              title: 'Estimate only',
              detail: 'No contact details were collected. No appointment, payment or follow-up was requested.',
            },
          ],
        },
      ],
    };
  }
  const { screen } = progress;
  if (screen.answer.type !== 'choice') throw 409;
  return {
    token,
    action: path,
    sections: [
      {
        title: 'Question ' + (values.length + 1) + ' of ' + definition.qualification.length,
        forms: [
          {
            title: screen.ask.question,
            description: screen.ask.why,
            name: 'answer',
            choices: screen.answer.options,
            values: { previous: values.join(',') },
            command: 'next',
            button: values.length + 1 === definition.qualification.length ? 'See estimate' : 'Continue',
          },
        ],
      },
    ],
  };
}

// Called only after privateApplication has resolved the canonical published
// site and checked its primary owner. A release never changes public routing.
export async function serviceEstimatePage(request, env, { entry, tenant, principal, nonce }) {
  const url = new URL(request.url);
  const path = url.pathname;
  const readiness = path === '/service-readiness' && providerMapped(env, tenant, TENANT_EXPERIENCES);
  const slug = path.match(/^\/services\/([a-z][a-z0-9-]{0,63})$/)?.[1];
  if (url.origin !== 'https://admin.hipowerinc.com' || url.search || (!slug && !readiness && path !== '/services')
    || !estimatesConfigured(env, TENANT_EXPERIENCES, tenant)
    || !entry.customDomainActive || !Number.isSafeInteger(entry.tenantId) || entry.tenantId < 1
    || !Number.isSafeInteger(entry.config.version) || entry.config.version < 1)
    return errors(404);
  if (!principal?.owner || principal.subject !== env.GREENPUT_OWNER_ID ||
      !canAccessExperience(tenant, url.hostname, principal)) return errors(403);
  if (request.method === 'POST' && request.headers.get('origin') !== url.origin) return errors(403);
  if (!['GET', 'HEAD'].includes(request.method) && !(slug && request.method === 'POST')) return errors(405);
  const page = (view, status = 200) =>
    new Response(
      request.method === 'HEAD'
        ? null
        : bnWorkspace({
            manifest: entry.config.manifest,
            nonce,
            privateApp: true,
            context: 'Service estimates',
            links: [
              { href: '/', label: 'Administration' },
              ...(slug
                ? [
                    { href: '/services', label: 'Services' },
                    { href: path, label: 'Start over' },
                  ]
                : []),
            ],
            ...view,
          }),
      {
        status,
        headers: htmlHeaders(nonce, {
          extra: {
            'cache-control': 'private, no-store, no-transform',
            'x-robots-tag': 'noindex, nofollow, noarchive',
            'referrer-policy': 'same-origin',
          },
        }),
      },
    );
  try {
    if (readiness) {
      const rows = await publicationRows(env, entry, null, true);
      return page(serviceAdminView(env, rows, Date.now()));
    }
    if (!slug) {
      const list = await offers(env, entry);
      if (!list.length) return errors(404);
      return page({
        title: 'Choose a service',
        content: bnWorkspaceDirectory({
          title: 'Available estimates',
          description: 'Answer a few questions without providing contact details. Your answers are not saved.',
          items: list.map(({ definition: d }) => ({
            title: d.name,
            detail: d.description,
            href: '/services/' + d.slug,
          })),
        }),
      });
    }
    const [release] = await offers(env, entry, slug);
    if (!release && request.method === 'POST') throw 409;
    if (!release) return errors(404);
    const values = await readAnswers(request, release);
    const detail = questions(release, values, path);
    // A revision reference carries neither contact data nor authority.
    // The account shows the only qualifying path for explicit confirmation.
    const continuation = requestsConfigured(env, TENANT_EXPERIENCES, TENANT_EXPERIENCES.hipowerinc)
      && values.length === release.definition.qualification.length
      && values.every((value, i) => value === release.definition.qualification[i].qualifiesWhen);
    if (continuation) detail.sections.push({
      title: 'Request an appointment',
      description: 'Already linked to HiPowerInc? Review the answers and sharing terms in your account before sending a request.',
      items: [{ title: 'Review in your HiPower account', href: 'https://account.hipowerinc.com/requests/estimate/' + slug + '/' + release.token }],
    });
    return page({
      title: release.definition.name,
      ...bnRelationship({
        ...detail,
        sidebar: [
          {
            title: 'About this estimate',
            description: 'This preview cannot book a visit. An unverified address cannot confirm service area eligibility or availability.',
          },
        ],
      }),
    });
  } catch (error) {
    const status = Number.isInteger(error) ? error : error?.status;
    if (readiness && status !== 403) {
      return page({
        title: 'Service readiness',
        error: 'Service records are unavailable. Check again before making changes.',
        links: [{ href: '/', label: 'Administration' }, { href: path, label: 'Check again' }],
        content: '',
      }, 503);
    }
    if (status === 409)
      return page(
        { title: 'Service changed', error: 'Start over to check the current service details.', content: '' },
        409,
      );
    return errors([400, 403, 413, 415].includes(status) ? status : 503);
  }
}

export function requestAccountConfigured(env, registry, tenant) {
  return registry === TENANT_EXPERIENCES && tenant === registry.hipowerinc
    && tenant.registration === 'owner-only' && env.ALLOW_PREVIEW_HOST !== 'true'
    && env.HIPOWER_REQUESTS_ENABLED === 'true' && typeof env.GREENPUT_DB?.batch === 'function'
    && env.GREENPUT_DB !== env.DB && typeof env.TENANT_WORKSPACES?.hipowerinc === 'string'
    && /^[a-zA-Z0-9_-]{1,128}$/.test(env.TENANT_WORKSPACES.hipowerinc);
}

export function requestsConfigured(env, registry, tenant) {
  const operator = env.GREENPUT_PROVIDER_OPERATOR;
  const policy = env.HIPOWER_REQUEST_POLICY;
  const key = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
  return requestAccountConfigured(env, registry, tenant) && estimatesConfigured(env, registry, tenant)
    && key(operator?.subject) && operator.subject === env.GREENPUT_OWNER_ID && key(operator.actorId)
    && operator.workspaceId === env.TENANT_WORKSPACES.hipowerinc
    && key(policy?.id) && key(policy.version) && policy.workspaceId === operator.workspaceId
    && typeof env.LEADS?.fetch === 'function';
}

export async function currentOffer(env, entry, slug) {
  if (!requestsConfigured(env,TENANT_EXPERIENCES,TENANT_EXPERIENCES.hipowerinc)
    || !slugPattern.test(slug) || entry?.hostname !== 'hipowerinc.com' || entry.role !== 'public_apex'
    || entry.canonicalOrigin !== 'https://hipowerinc.com' || entry.config?.status !== 'published'
    || entry.config.manifest?.siteId !== 'hipowerinc' || entry.slug !== 'hipowerinc'
    || !entry.customDomainActive || !Number.isSafeInteger(entry.tenantId) || entry.tenantId < 1
    || !Number.isSafeInteger(entry.config.version) || entry.config.version < 1
    || entry.tenantId !== entry.config.tenantId) return null;
  return (await offers(env, entry, slug))[0] ?? null;
}
