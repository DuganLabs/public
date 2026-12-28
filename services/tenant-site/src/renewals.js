// Owner-only household calendar. The only storage is HOUSEHOLD_DB.
import { baseSecurityHeaders, bnWorkspace, html, htmlHeaders } from '@duganlabs/basenative';
import { bnEnrollmentParts } from '../../../libs/basenative/src/enrollment.js';
import { canAccessExperience, TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { readBoundedText, TenantRequestError } from '@duganlabs/greenput/tenant-request';

const origin = 'https://app.theduganhouse.com';
const path = '/renewals';
const cookieName = '__Host-household-renewal';
const resultCookie = '__Host-renewal-result';
const settings = '; HttpOnly; Secure; SameSite=Strict; Path=/';
const tokenPattern = /^[0-9a-f]{32}$/;
const freshId = () => crypto.randomUUID().replaceAll('-', '');
const headers = {
  'cache-control': 'private, no-store, no-transform', 'referrer-policy': 'same-origin',
  'x-robots-tag': 'noindex, nofollow, noarchive',
};
const fail = (status, error) => Response.json({ error }, { status, headers: { ...baseSecurityHeaders(), ...headers } });
const validate = (ok, status = 400, field = '') => {
  if (!ok) throw new TenantRequestError(status, field);
};
const verbs = { add: 'Added', update: 'Date updated', confirm: 'Date confirmed', stop: 'Tracking stopped' };
const notices = { add: 'Renewal added.', update: 'Renewal date updated.', confirm: 'Date confirmed.',
  stop: 'Tracking stopped. This entry is still in History.' };
const pageSize = 10;

// Calendar days keep their ISO representation, even across a DST change.
function validDay(value) {
  if (!/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  try {
    if (globalThis.Temporal?.PlainDate) return Temporal.PlainDate.from(value).toString() === value;
    return new Date(value + 'T00:00:00Z').toISOString().slice(0,10) === value;
  } catch { return false; }
}

function cookie(request, name) {
  const tokens = (request.headers.get('cookie') || '').split(';').map(v => v.trim())
    .filter(v => v.startsWith(name + '='));
  return tokens.length === 1 ? tokens[0].slice(name.length + 1) : null;
}

async function form(request, csrf) {
  validate(csrf && request.headers.get('origin') === origin, 403);
  validate(request.headers.get('content-type')?.split(';')[0].trim() === 'application/x-www-form-urlencoded', 415);
  const fields = new URLSearchParams(await readBoundedText(request, 1024));
  validate(fields.get('csrf') === csrf, 403);
  const command = fields.get('command');
  validate(Object.hasOwn(verbs, command));
  const keys = ['csrf','command','id', ...(command === 'add' ? ['label','date'] : ['revision']),
    ...(command === 'update' ? ['date'] : [])];
  validate(fields.size === keys.length && keys.every(key => fields.getAll(key).length === 1));
  validate(tokenPattern.test(fields.get('id')));
  if (command !== 'add') validate(/^[1-9]\d*$/.test(fields.get('revision'))
    && Number.isSafeInteger(Number(fields.get('revision'))));
  return Object.fromEntries(fields);
}

async function change(db, owner, input) {
  const { command, id, revision, date } = input;
  const at = Date.now();
  let result;
  if (command === 'add') {
    const label = input.label.trim().normalize('NFC');
    validate(label.length <= 60 && /\p{L}/u.test(label) && /^[\p{L}\p{M}0-9 .’'&+()-]+$/u.test(label)
      && label.replace(/\D/g,'').length <= 4, 422, 'label');
    validate(validDay(date), 422, 'date');
    result = await db.prepare(`INSERT INTO household_renewals
      (owner_id,entry_id,revision,action,label,next_date,recorded_at)
      VALUES (?,?,1,'add',?,?,?) ON CONFLICT DO NOTHING`).bind(owner, id, label, date, at).run();
  } else {
    if (command === 'update') validate(validDay(date), 422, 'date');
    // One conditional append both changes the calendar and keeps the history.
    // A competing edit has already occupied the next revision and fails closed.
    result = await db.prepare(`INSERT INTO household_renewals
      (owner_id,entry_id,revision,action,label,next_date,recorded_at)
      SELECT owner_id,entry_id,revision+1,?,label,coalesce(?,next_date),?
      FROM household_renewals WHERE owner_id=? AND entry_id=? AND revision=? AND action<>'stop'
        AND (?<>'confirm' OR action<>'confirm') AND (? IS NULL OR next_date<>?)
      ON CONFLICT DO NOTHING`).bind(command, date ?? null, at, owner, id, Number(revision), command,
        date ?? null, date ?? null).run();
  }
  validate(result.meta.changes === 1, 409);
}

const hidden = (name, value) => ({ name, type: 'hidden', value: String(value) });
const day = (value, invalid, suffix = '') => ({ name: 'date', type: 'date', label: 'Next renewal date' + suffix, value, invalid });
const timestamp = value => new Date(value).toISOString().slice(0,16).replace('T',' ') + ' UTC';

// The preview and the post-save redirect must agree even for duplicate labels
// and dates. Only the current owner's latest active revisions get a position.
const active = `WHERE r.owner_id=? AND r.action<>'stop' AND NOT EXISTS (
  SELECT 1 FROM household_renewals newer WHERE newer.owner_id=r.owner_id
    AND newer.entry_id=r.entry_id AND newer.revision>r.revision)`;
const order = 'r.next_date,r.label COLLATE NOCASE,r.entry_id';
const pageOf = preceding => Math.floor(preceding / pageSize) + 1;
const pageHref = number => number === 1 ? path : path + '?page=' + number;

// Only the ordinal of an addition within this owner's append-only calendar
// appears in a link. Later corrections, stops and unrelated owners' additions
// don't move it. Resolve the ordinal again after checking access on each read.
const subscriptions = `LEFT JOIN (
  SELECT owner_id,entry_id,row_number() OVER (ORDER BY rowid) AS position
  FROM household_renewals WHERE owner_id=? AND revision=1
) s ON s.owner_id=r.owner_id AND s.entry_id=r.entry_id`;
// Detect matching active names before pagination. Use the addition number for
// labels and focus, never the row's changing position in calendar order.
const nameCount = 'count(*) OVER (PARTITION BY r.label COLLATE NOCASE) AS names';
const anchor = position => 'subscription-' + position;
async function entryLocation(db, owner, id) {
  const row = await db.prepare(`SELECT calendar_position,position,names FROM (
    SELECT r.entry_id,s.position,${nameCount},row_number() OVER (ORDER BY ${order}) AS calendar_position
    FROM household_renewals r ${subscriptions} ${active}
  ) WHERE entry_id=?`).bind(owner, owner, id).first();
  const page = row ? pageOf(row.calendar_position - 1) : 1;
  return { page, found: !!row, href: pageHref(page) + (row?.names > 1 && row.position ? '#' + anchor(row.position) : '') };
}

const reviewHref = (number, from) => path + '?subscription=' + number + (from ? '&from=' + from : '');
const historyColumns = 'r.revision,r.action,r.label,r.next_date,r.recorded_at,previous.next_date AS prior';
const historyRows = `FROM household_renewals r LEFT JOIN household_renewals previous
  ON r.action='update' AND previous.owner_id=r.owner_id
  AND previous.entry_id=r.entry_id AND previous.revision=r.revision-1`;
const changeDetail = row => (row.prior ? 'From ' + row.prior + ' to ' : 'Renewal ') +
  row.next_date + ' · ' + timestamp(row.recorded_at);

async function review(db, owner, [, number, from, direction, boundary]) {
  // Recompute both return destinations, including when the selected change
  // has moved down the feed since this link was rendered.
  const latest = await db.prepare(`SELECT r.entry_id,r.label,r.action,r.revision,r.next_date,
    (SELECT count(*) FROM household_renewals later WHERE later.owner_id=source.owner_id AND
      (later.recorded_at,later.rowid)>(source.recorded_at,source.rowid)) AS preceding
    FROM household_renewals r JOIN household_renewals source
      ON source.owner_id=r.owner_id AND source.entry_id=r.entry_id AND source.revision=coalesce(?,r.revision)
    WHERE r.owner_id=? AND r.entry_id=(SELECT entry_id FROM household_renewals
      WHERE owner_id=? AND revision=1 ORDER BY rowid LIMIT 1 OFFSET ?)
    ORDER BY r.revision DESC LIMIT 1`).bind(from ? Number(from) : null, owner, owner, Number(number) - 1).first();
  validate(latest && (!boundary || Number(boundary) <= latest.revision), 404);

  // Page by revision, never by timestamp or a shifting offset. The upper
  // bound keeps this page consistent with the state read above.
  const newer = direction === 'newer';
  const { results } = await db.prepare(`SELECT ${historyColumns} ${historyRows}
    WHERE r.owner_id=? AND r.entry_id=? AND r.revision<=?
      AND r.revision ${newer ? '>' : '<'} ?
    ORDER BY r.revision ${newer ? 'ASC' : 'DESC'} LIMIT ?`)
    .bind(owner, latest.entry_id, latest.revision, boundary ? Number(boundary) : latest.revision + 1, pageSize).all();
  validate(results.length, 404);
  if (newer) results.reverse();
  const stopped = latest.action === 'stop';
  const current = stopped ? path : (await entryLocation(db, owner, latest.entry_id)).href;
  const links = [{ href: current, label: 'Calendar' },
    { href: path + '?history=' + pageOf(latest.preceding), label: 'All changes' },
    { href: '/owner/logout', label: 'Sign out' }];
  const href = reviewHref(number, from);
  const pages = [];
  if (results[0].revision < latest.revision) pages.push({ href: href + '&newer=' + results[0].revision, title: 'Newer' });
  if (results.at(-1).revision > 1) pages.push({ href: href + '&older=' + results.at(-1).revision, title: 'Older' });
  const selected = from ? Number(from) : null;
  const rows = results.map(row => ({
    title: 'Change ' + row.revision + ' · ' + verbs[row.action],
    detail: (row.revision === selected ? 'Selected in History · ' : '') + changeDetail(row),
  }));
  // Keep the latest changes first. The exclusive older cursor puts the selected
  // revision at the top even if another change arrives before the link is used.
  if (selected && selected < results.at(-1).revision) {
    rows.unshift({ title: 'Show change ' + selected, detail: 'Selected in History', href: href + '&older=' + (selected + 1) });
  }
  const status = stopped ? 'Tracking stopped. Last date' : latest.action === 'confirm' ? 'Confirmed date' : 'Next date';
  return {
    title: 'Subscription history', links,
    ...bnEnrollmentParts({ sections: [{
      title: latest.label,
      description: 'Subscription ' + number + ' · ' + status + ' ' + latest.next_date,
      rows,
    }, ...(pages.length ? [{ title: 'More changes', rows: pages }] : [])] }),
  };
}

async function calendar(db, owner, csrf, number, history, invalid) {
  const links = [{ href: '/projects', label: 'Maintenance' },
    { href: history ? path : path + '?history=1', label: history ? 'Calendar' : 'History' },
    { href: '/owner/logout', label: 'Sign out' }];
  // A same-name renewal can have the very same date. Keep its actions and
  // the next-due shortcut off a stopped entry's conflict response.
  const stopped = invalid?.stopped;
  if (stopped) return {
    title: 'Subscription renewals', links: [{ href: path, label: 'Calendar' }, ...links],
    ...bnEnrollmentParts({ sections: [{
      title: 'Last saved date',
      rows: [{ title: 'View history for subscription ' + stopped.position,
        detail: stopped.label + ' · ' + stopped.next_date, href: reviewHref(stopped.position) }],
    }] }),
  };
  const more = history ? '?history=' : '?page=';
  const today = new Date(Date.now()).toISOString().slice(0,10);
  const bounds = [pageSize + 1, (number - 1) * pageSize];
  // Pick the first non-past subscription in the same order as the calendar.
  // The shortcut needs both its page and its stable number for tied dates.
  const query = history
    ? db.prepare(`SELECT s.position,${historyColumns} ${historyRows} ${subscriptions}
        WHERE r.owner_id=? ORDER BY r.recorded_at DESC,r.rowid DESC LIMIT ? OFFSET ?`)
      .bind(owner, owner, ...bounds)
    : db.prepare(`SELECT s.position,r.entry_id,r.revision,r.action,r.label,r.next_date,${nameCount},
        count(*) FILTER (WHERE r.next_date<?) OVER () AS past,
        min(r.next_date) FILTER (WHERE r.next_date>=?) OVER () AS upcoming,
        first_value(s.position) OVER (ORDER BY (r.next_date<?),${order}) AS due_position
        FROM household_renewals r ${subscriptions} ${active} ORDER BY ${order} LIMIT ? OFFSET ?`)
      .bind(today, today, today, owner, owner, ...bounds);
  const { results } = await query.all();
  if (number > 1) links.push({ href: path + more + (number - 1), label: 'Previous' });
  if (results.length > pageSize) links.push({ href: path + more + (number + 1), label: 'Next' });
  const items = results.slice(0, pageSize);
  if (history) return {
    title: 'Renewal history', links,
    ...bnEnrollmentParts({ sections: [{
      title: 'Changes', description: items.length ? 'Most recent first. Choose a change to see that subscription’s history.' : 'No changes recorded.',
      rows: items.map(row => ({ title: row.label + ' · ' + verbs[row.action],
        detail: (row.position ? 'Subscription ' + row.position + ' · ' : '') + 'Change ' + row.revision + ' · ' + changeDetail(row),
        href: row.position && reviewHref(row.position, row.revision) })),
    }] }),
  };
  const sections = items.map(row => {
    const revision = [hidden('id', row.entry_id), hidden('revision', row.revision)];
    const match = row.names > 1 && row.position;
    const name = match ? row.label + ' · Subscription ' + row.position : row.label;
    const suffix = match ? ' for #' + row.position : '';
    const button = (command, label, fields = []) => ({
      action: path, command, label: label + ' for ' + name, button: label + suffix,
      variant: command === 'update' ? undefined : 'ghost', fields: [...revision, ...fields],
    });
    const when = row.next_date < today ? 'Past date' : row.next_date === today ? 'Today' : 'Upcoming';
    return {
      title: row.position ? html`<span id="${anchor(row.position)}" tabindex="-1">${name}</span>` : name,
      description: when + ' · ' + row.next_date + (row.action === 'confirm' ? ' · Confirmed' : ''),
      rows: row.position ? [{ title: 'History for ' + row.label, detail: 'Subscription ' + row.position,
        href: reviewHref(row.position) }] : [],
      forms: [
        button('update', 'Update date', [day(row.next_date, invalid?.command === 'update' &&
          invalid.id === row.entry_id && invalid.field === 'date', suffix)]),
        ...(row.action === 'confirm' ? [] : [button('confirm', 'Confirm date')]),
        button('stop', 'Stop tracking'),
      ],
    };
  });
  const { past = 0, upcoming, due_position: due } = items[0] ?? {};
  const target = pageOf(past);
  // A stale form can return to a different calendar page. Point the owner
  // at the saved entry, not an unrelated next renewal. A stopped entry or
  // one that moved again has no matching row in this response.
  const conflict = invalid?.status === 409 && invalid.command !== 'add'
    && items.find(row => row.entry_id === invalid.id && row.position);
  if (conflict) {
    sections.unshift({
      title: 'Current saved date',
      rows: [{ title: 'Review subscription ' + conflict.position,
        detail: conflict.label + ' · ' + conflict.next_date,
        href: pageHref(number) + '#' + anchor(conflict.position) }],
    });
  } else if (upcoming && due && (target !== number || past % pageSize !== 0)) {
    const here = target === number;
    sections.unshift({
      title: upcoming === today ? 'Due today' : 'Next renewal',
      rows: [{ title: 'Review ' + upcoming + (here ? '' : ' on page ' + target),
        href: (here ? '' : pageHref(target)) + '#' + anchor(due) }],
    });
  }
  if (!items.length) sections.push({ title: 'No renewals to show', description: 'Use a service name and its next date to start tracking.' });
  const adding = invalid?.command === 'add' && invalid;
  return {
    title: 'Subscription renewals', links,
    ...bnEnrollmentParts({ csrf, sections, sidebar: [{
      title: 'Track a subscription', description: 'Use a short label. Leave out account numbers, payment details and passwords.',
      forms: [{ action: path, command: 'add', button: 'Add renewal', label: 'Add a renewal', fields: [
        hidden('id', freshId()), { name: 'label', type: 'text', label: 'Service name', maxlength: 60,
          invalid: adding?.field === 'label' }, day(undefined, adding?.field === 'date'),
      ] }],
    }, {
      title: 'About this calendar',
      description: 'Dates are shown in order. Today uses UTC. Confirm a date after checking it with your provider. Stop tracking removes it from the calendar and keeps the history. Manage billing and cancellation with your provider.',
    }] }),
  };
}

export async function renewalPage(request, env, { tenant, registry, principal, manifest, nonce }) {
  const url = new URL(request.url);
  if (url.origin !== origin || url.pathname !== path || env.ALLOW_PREVIEW_HOST === 'true'
    || env.HOUSEHOLD_APP_ENABLED !== 'true' || env.HOUSEHOLD_RENEWALS_ENABLED !== 'true'
    || registry !== TENANT_EXPERIENCES || tenant !== registry.theduganhouse
    || tenant.registration !== 'owner-only' || !tenant.capabilities.includes('household')
    || manifest?.siteId !== 'theduganhouse') return fail(404, 'not-found');
  if (!canAccessExperience(tenant, url.hostname, principal) || principal.owner !== true
    || principal.subject !== env.GREENPUT_OWNER_ID) return fail(403, 'forbidden');
  if (!['GET','HEAD','POST'].includes(request.method)) return fail(405, 'method-not-allowed');
  const db = env.HOUSEHOLD_DB;
  if (!db?.prepare || db === env.DB || db === env.GREENPUT_DB || db === env.GAME_DB) return fail(503, 'renewals-unavailable');
  const query = /^\?(page|history)=([1-9]\d{0,5})$/.exec(url.search);
  const selection = /^\?subscription=([1-9]\d{0,7})(?:&from=([1-9]\d{0,7}))?(?:&(older|newer)=([1-9]\d{0,7}))?$/.exec(url.search);
  if (url.search && ((!query && !selection) || request.method === 'POST')) return fail(404, 'not-found');
  const candidate = cookie(request, cookieName);
  const existing = tokenPattern.test(candidate) ? candidate : null;
  const csrf = existing ?? freshId();
  try {
    let status = 200, error, invalid;
    let number = Number(query?.[2] ?? 1);
    if (request.method === 'POST') {
      const input = await form(request, existing);
      try {
        await change(db, principal.subject, input);
        // A successful write must still redirect if the optional position read
        // fails. Showing a save error here could invite a duplicate addition.
        let location = path;
        if (input.command !== 'stop') {
          try { location = (await entryLocation(db, principal.subject, input.id)).href; }
          catch { location = path; }
        }
        return new Response(null, { status: 303, headers: { ...baseSecurityHeaders(), ...headers, location,
          'set-cookie': resultCookie + '=' + input.command + '; Max-Age=30' + settings } });
      } catch (cause) {
        if (!(cause instanceof TenantRequestError) || ![409,422].includes(cause.status)) throw cause;
        status = cause.status;
        invalid = { id: input.id, command: input.command, field: cause.message, status };
        if (input.command !== 'add') {
          const location = await entryLocation(db, principal.subject, input.id);
          number = location.page;
          if (status === 409 && !location.found) {
            const latest = await db.prepare(`SELECT s.position,r.action,r.label,r.next_date
              FROM household_renewals r ${subscriptions} WHERE r.owner_id=? AND r.entry_id=?
              ORDER BY r.revision DESC LIMIT 1`).bind(principal.subject, principal.subject, input.id).first();
            if (latest?.action === 'stop' && latest.position) invalid.stopped = latest;
          }
        }
        error = invalid.stopped ? 'No change was saved. Tracking has stopped for this subscription.'
          : status === 409 ? 'No change was saved. Review the current date and latest calendar before trying again.'
          : invalid.field === 'date' ? 'Enter a valid calendar date in YYYY-MM-DD format.'
          : 'Enter a short service name with letters and up to four digits.';
      }
    }
    const view = selection ? await review(db, principal.subject, selection)
      : await calendar(db, principal.subject, csrf, number, query?.[1] === 'history', invalid);
    const outcome = cookie(request, resultCookie);
    const notice = !error && Object.hasOwn(notices, outcome) ? notices[outcome] : undefined;
    const body = bnWorkspace({manifest, nonce, privateApp:true, context:'Household owner only', ...view, error,notice});
    const outgoing = new Headers(htmlHeaders(nonce, { extra: headers }));
    if (!existing) outgoing.append('set-cookie', cookieName + '=' + csrf + settings);
    if (outcome) outgoing.append('set-cookie', resultCookie + '=; Max-Age=0' + settings);
    return new Response(request.method === 'HEAD' ? null : body, { status, headers: outgoing });
  } catch (cause) {
    if (cause instanceof TenantRequestError) return fail(cause.status, 'request-declined');
    return fail(503, 'renewals-unavailable');
  }
}
