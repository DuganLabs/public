// F5 / duganlabs T7: the cross-app portfolio at private.duganlabs.com/pm.
// Pure model (buildPortfolio) plus an upstream for createPrivateGate (portfolioUpstream). The gate has already
// checked the owner passkey session (fail closed, 302 to /login) before this runs, so nothing here is public and
// no request reaches the legacy upstream without a session. Read-only: GET and HEAD only.
//
//   createPrivateGate(site, { domain, upstream: portfolioUpstream({ content, apps, epics, next: serviceUpstream('UPSTREAM') }) })
//
// GET /pm -> every app's column counts, open work, briefs and the epics. GET /pm.json -> the same model.
// GET /pm/<own app> (+ .json, /briefs/<F#>) -> this host's own app board, so the portfolio and F4's per-app /pm
// never compete for one URL. Anything else goes to next (the legacy site).
import { withBrand } from '@duganlabs/basenative/brand';
import { COLUMNS, acProgress, briefCardIds, cardCounts, unresolved } from './model.js';
import { pmUpstream } from './handler.js';
import { intelligence } from './intelligence.js';
import { portfolioPage } from './page.js';

export const PORTFOLIO_PATH = '/pm';
export { PORTFOLIO_LINK, ownerViews } from './navigation.js';
import { ownerViews } from './navigation.js';

const SECURITY = {
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  'cross-origin-opener-policy': 'same-origin',
  'cache-control': 'private, no-store',
  'x-robots-tag': 'noindex, nofollow',
};
const nonceOf = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));

/** P0 is highest. Anything that is not P<number> sorts last. */
export const priorityRank = (p) => { const m = /^p(\d+)$/i.exec(String(p ?? '').trim()); return m ? Number(m[1]) : 99; };

function priorityOf(card, pm) {
  if (card.props?.priority) return String(card.props.priority);
  const brief = (pm.briefs ?? []).find((b) => b.id === card.props?.brief);
  return brief?.props?.priority ? String(brief.props.priority) : '';
}

/** Where the owner opens an app's own board: this host's app at /pm/<app>, every other app on its private host. */
export function boardHref({ app, domain, mount = '' }, own) {
  return app === own ? PORTFOLIO_PATH + '/' + app : 'https://private.' + domain + mount + '/pm';
}

function appRow({ app, content = {}, pm, mount = '' }, own) {
  const domain = content.domain || app + '.com';
  const row = { app, name: content.name || pm?.product?.name || app, domain, mark: content.brand?.mark || '', href: boardHref({ app, domain, mount }, own), error: null };
  try {
    const cards = pm.project.backlog;
    const briefs = pm.briefs ?? [];
    if (!Array.isArray(cards) || !Array.isArray(briefs)) throw new TypeError('backlog and briefs must be lists');
    const counts = cardCounts(cards);
    const live = cards.filter(unresolved);
    const top = Math.min(99, ...live.map((c) => priorityRank(priorityOf(c, pm))));
    const work = COLUMNS.flatMap(([col, states]) => live.filter((c) => states.includes(c.status)).map((c) => ({
      id: c.id, title: c.title, column: col, status: c.status, priority: priorityOf(c, pm), brief: c.props.brief || '', epic: c.props.epic || '', pr: c.props.pr || '', delivery: c.props.delivery, receipt: c.props.receipt,
    })));
    return {
      ...row,
      ...counts,
      openPriority: top === 99 ? '' : 'P' + top,
      work,
      briefs: briefs.map((b) => ({ id: b.id, title: b.title, status: b.status, acceptance: acProgress(b), epic: b.props.epic || '', cards: briefCardIds(b).join(', ') })),
      openBriefs: briefs.filter(unresolved).length,
    };
  } catch (err) {
    return { ...row, error: 'Board data could not be read: ' + String(err?.message ?? err).slice(0, 120), columns: null, openPriority: '', work: [], briefs: [], openBriefs: 0 };
  }
}

/**
 * The cross-app model. apps: [{ app, content, pm, mount? }] (one per apps/<app>/pm), epics: pm/EPICS.md parsed.
 * A board that fails to read becomes a tile with error set; it never fails the whole model.
 * Counts and epic rows are computed exactly like the root BOARD.md (tools/pm/lib.mjs renderRootBoard).
 */
export function buildPortfolio({ apps, epics = [], own = 'duganlabs', now = new Date(), receipt = null }) {
  const built = apps.map((a) => appRow(a, own));
  const good = apps.filter((a, i) => !built[i].error);
  const rows = [...built];
  rows.sort((x, y) => priorityRank(x.openPriority) - priorityRank(y.openPriority) || x.name.localeCompare(y.name) || x.app.localeCompare(y.app));
  const cards = good.flatMap((a) => a.pm.project.backlog.map((c) => ({ ...c, app: a.app })));
  const epicRows = epics.map((e) => {
    const ec = cards.filter((c) => c.props.epic === e.id);
    const related = good.flatMap(a => (a.pm.briefs ?? []).filter(b => b.props.epic === e.id));
    return {
      id: e.id,
      title: e.title,
      status: e.status,
      apps: e.props.apps ?? '',
      priority: e.props.priority ?? '',
      cards: { done: ec.filter(c => c.status === 'done').length, dropped: ec.filter(c => c.status === 'dropped').length, open: ec.filter(unresolved).length, total: ec.length },
      openBriefs: related.filter(unresolved).length,
      briefs: good.flatMap((a) => (a.pm.briefs ?? []).filter((b) => b.props.epic === e.id).map((b) => a.app + '/' + b.id)),
    };
  });
  const { columns, open, active } = cardCounts(cards);
  return {
    generatedAt: now.toISOString(),
    snapshot: apps.find(a => a.app === own)?.pm?.snapshot ?? null,
    receipt,
    own,
    columns: COLUMNS.map(([c]) => c),
    totals: { apps: rows.length, failed: rows.filter((r) => r.error).length, ...columns, open, active, openBriefs: rows.reduce((n, r) => n + r.openBriefs, 0) },
    apps: rows,
    epics: epicRows,
  };
}

// Independent, historical EI evidence only. Keep the private receipt off
// other hosts and never return event payloads or unrelated target metadata.
export async function workerReceipt(db) {
  if (!db) return null;
  try {
    const row = await db.prepare(`SELECT r.source,r.recorded_at AS recordedAt,
      json_extract(r.payload,'$.promotion') AS promotion
      FROM ei_receipt r JOIN ei_source s ON s.source=r.source
      WHERE json_extract(r.payload,'$.source')=r.source AND EXISTS(
        SELECT 1 FROM json_each(r.payload,'$.items')
        WHERE json_extract(value,'$.name')='gp-tenant-site'
        AND json_extract(value,'$.status')='verified'
        AND length(json_extract(value,'$.deployment'))>0 AND length(json_extract(value,'$.version'))>0)
      ORDER BY r.recorded_at DESC,r.event_id DESC LIMIT 1`).first();
    if (row && /^[a-f0-9]{40}$/.test(row.source) && /^[1-9]\d{0,19}$/.test(row.promotion)
      && Number.isFinite(Date.parse(row.recordedAt))) return row;
  } catch { /* A missing evidence store does not take down the Git board. */ }
  return null;
}

const notFound = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', ...SECURITY } });

/** Upstream for createPrivateGate: the portfolio at /pm and /pm.json, the host's own board under /pm/<own>. */
export function portfolioUpstream({ content, apps, epics = [], own = 'duganlabs', next = notFound, home = '/', logout = '/logout', openPr = null }) {
  if (!content || !Array.isArray(apps) || !apps.length) throw new Error('portfolioUpstream needs { content, apps }');
  const mine = apps.find((a) => a.app === own);
  const c = withBrand(content);
  const ownBase = PORTFOLIO_PATH + '/' + own;
  const ownBoard = mine ? pmUpstream({ content, pm: mine.pm, base: ownBase, home, logout, next, ...(typeof openPr === 'function' ? { openPr } : {}) }) : null;
  return async (request, env, who = {}) => {
    const path = new URL(request.url).pathname.replace(/\/+$/, '') || '/';
    const ei = own === 'duganlabs' && content.domain === 'duganlabs.com' &&
      new URL(request.url).origin === 'https://private.duganlabs.com' && who.role === 'owner';
    if (path === '/pm/ei') return ei ? intelligence(request, env.DB, c, nonceOf(), ownerViews({url:new URL(request.url),who})) : notFound();
    if (ownBoard && (path === ownBase || path === ownBase + '.json' || path === ownBase + '/actions' || path.startsWith(ownBase + '/briefs/'))) return ownBoard(request, env, who);
    if (path !== PORTFOLIO_PATH && path !== PORTFOLIO_PATH + '.json') return next(request, env, who);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD', ...SECURITY } });
    }
    const receipt = ei ? await workerReceipt(env?.DB) : null;
    const model = buildPortfolio({ apps, epics, own, receipt });
    if (path === PORTFOLIO_PATH + '.json') {
      return new Response(JSON.stringify(model), { headers: { 'content-type': 'application/json; charset=utf-8', ...SECURITY } });
    }
    const nonce = nonceOf();
    return new Response(portfolioPage(c, model, { nonce, navigation: ownerViews({url:new URL(request.url),who}), email: who.email ?? '', home, logout }), {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': [
          "default-src 'none'",
          "script-src 'nonce-" + nonce + "'",
          "style-src 'nonce-" + nonce + "'",
          "img-src 'self' data:", "font-src 'self'",
          "connect-src 'self'",
          "frame-src 'none'",
          "form-action 'self'",
          "base-uri 'none'",
          "frame-ancestors 'none'",
        ].join('; '),
        ...SECURITY,
      },
    });
  };
}
