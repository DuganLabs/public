import { ownerViews } from './navigation.js';
// Mount the PM board on an owner-only host. It is an upstream for createPrivateGate,
// so the gate has already checked the passkey session (fail closed) before we run:
//
//   createPrivateGate(site, { domain, upstream: pmUpstream({ content, pm, next: originUpstream(...) }) })
//
// GET /pm -> kanban + briefs, /pm/briefs/<F#> -> one brief, /pm.json -> the model.
// POST /pm/actions -> owner-only write actions (accept, drop, prioritize, done) that open a PR.
// Anything else goes to `next`.
import { withBrand } from '@duganlabs/basenative/brand';
import { cardCounts } from './model.js';
import { pmPage, briefPage } from './page.js';
import { planOwnerAction, openActionPullRequest, DEFAULT_REPO, DEFAULT_BASE_BRANCH } from './actions.js';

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
const notFound = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', ...SECURITY } });
const jsonRes = (body, status = 200, extraHeaders = {}) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', ...SECURITY, ...extraHeaders },
});

function checkSameOrigin(request, url) {
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return 'Cross-origin request rejected';
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') return 'Cross-site request rejected';
  return null;
}

export function pmUpstream({ content, pm, next = notFound, base = '/pm', home = '/', logout = '/logout', openPr = null }) {
  if (!content || !pm) throw new Error('pmUpstream needs { content, pm }');
  const c = withBrand(content);
  const paths = { home, logout };
  const actionsPath = `${base}/actions`;

  return async (request, env = {}, who = {}) => {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (path === actionsPath) {
      if (request.method !== 'POST') {
        return new Response('Method not allowed', { status: 405, headers: { allow: 'POST', ...SECURITY } });
      }
      if (who?.role !== 'owner') {
        return jsonRes({ ok: false, error: 'Owner session required' }, 403);
      }
      const csrfErr = checkSameOrigin(request, url);
      if (csrfErr) return jsonRes({ ok: false, error: csrfErr }, 403);
      const ct = (request.headers.get('content-type') ?? '').toLowerCase();
      if (!ct.includes('application/json')) {
        return jsonRes({ ok: false, error: 'Content-Type must be application/json' }, 415);
      }
      let payload = null;
      try {
        payload = await request.json();
      } catch {
        return jsonRes({ ok: false, error: 'Invalid JSON body' }, 400);
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return jsonRes({ ok: false, error: 'Request body must be a JSON object' }, 400);
      }
      const plan = planOwnerAction(pm, { id: payload.id, action: payload.action, role: who.role });
      if (!plan.ok) {
        return jsonRes({ ok: false, error: plan.error }, plan.status);
      }
      const runner = typeof openPr === 'function'
        ? openPr
        : (args) => openActionPullRequest(args);
      const result = await runner({
        plan,
        token: env.PM_GITHUB_TOKEN ?? '',
        repo: env.PM_GITHUB_REPO || DEFAULT_REPO,
        baseBranch: env.PM_GITHUB_BASE_BRANCH || DEFAULT_BASE_BRANCH,
        dryRun: env.PM_ACTIONS_DRY_RUN === '1',
      });
      if (!result?.ok) {
        return jsonRes({ ok: false, error: result?.error || 'Pull request creation failed' }, result?.status || 502);
      }
      return jsonRes({
        ok: true,
        id: plan.id,
        action: plan.action,
        from: plan.from,
        to: plan.to,
        pr: {
          number: result.number ?? 0,
          url: result.url,
          branch: result.branch ?? plan.branch,
          title: result.title ?? plan.prTitle,
          dryRun: Boolean(result.dryRun),
        },
      }, 201);
    }

    const briefId = path.startsWith(`${base}/briefs/`) ? path.slice(base.length + 8) : null;
    const brief = briefId ? (pm.briefs ?? []).find((b) => b.id === briefId) : null;
    if (path !== base && path !== `${base}.json` && !briefId) return next(request, env, who);
    if (briefId && !brief) return notFound();
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD', ...SECURITY } });
    }
    if (path === `${base}.json`) {
      return new Response(JSON.stringify({ ...pm, counts: cardCounts(pm.project.backlog) }), { headers: { 'content-type': 'application/json; charset=utf-8', ...SECURITY } });
    }
    const nonce = nonceOf();
    const canWrite = who?.role === 'owner';
    const navigation=ownerViews({url:new URL(request.url),who});
    const page = brief
      ? briefPage(c, pm, brief, { nonce, email: who.email ?? '', base, canWrite, navigation, ...paths })
      : pmPage(c, pm, { nonce, email: who.email ?? '', base, canWrite, navigation, ...paths });
    return new Response(page, {
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'content-security-policy': [
          "default-src 'none'",
          `script-src 'nonce-${nonce}'`,
          `style-src 'nonce-${nonce}'`,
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
