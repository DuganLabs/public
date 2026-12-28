// Only the release step reads the Pages credential. Public checks have a separate request path.
const domains = { t4bs: 'private.t4bs.com', 'greenput-app': 'app.greenput.com' };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const validProject = project => typeof project === 'string' && Object.hasOwn(domains, project);
const names = (obj, list = '') => Object.keys(obj ?? {}).sort().join(' ') === list;
const options = () => ({ method: 'GET', credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(12000) });

function settingsMatch(project, config) {
  if (!config || !names(config.r2_buckets) || !names(config.durable_object_namespaces)) return false;
  const { d1_databases: db, kv_namespaces: kv, services, env_vars: vars } = config;
  if (project === 'greenput-app') return names(db) && names(kv) && names(services) && names(vars);
  // Public D1 and KV identifiers from apps/t4bs/private/wrangler.toml.
  return names(db, 'DB') && db.DB?.id === '390583c4-e2b5-434b-8939-6f69d842b1af'
    && names(kv, 'OG_CACHE') && kv.OG_CACHE?.namespace_id === '2ff81a1e263a42d69cfa92584eedfa65'
    && names(services, 'OWNER') && services.OWNER?.service === 'gp-tenant-site'
    && !services.OWNER.environment && !services.OWNER.entrypoint
    && config.compatibility_date === '2024-09-23'
    && config.compatibility_flags?.length === 1 && config.compatibility_flags[0] === 'nodejs_compat'
    && names(vars, 'ADMIN_HANDLES OWNER_EMAILS OWNER_SETUP_TOKEN PUBLIC_ORIGIN RP_ID RP_NAME RP_ORIGIN SESSION_TTL_DAYS')
    && vars.RP_ID?.value === 't4bs.com'
    && vars.RP_ORIGIN?.value === 'https://private.t4bs.com'
    && vars.PUBLIC_ORIGIN?.value === 'https://private.t4bs.com';
}

export async function checkProject(project, previousId, sha, after = false, fetcher = fetch) {
  if (!validProject(project) || typeof previousId !== 'string' || !uuid.test(previousId) ||
      typeof sha !== 'string' || !/^[a-f0-9]{40}$/.test(sha) || typeof after !== 'boolean') {
    throw new Error('Invalid Pages release pins');
  }
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = process.env;
  if (!/^[a-f0-9]{32}$/.test(account) || !token?.trim()) throw new Error('Missing Pages release configuration');
  let data;
  try {
    const response = await fetcher('https://api.cloudflare.com/client/v4/accounts/' + account + '/pages/projects/' + project,
      { ...options(), headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' } });
    if (response.status !== 200) throw new Error();
    data = await response.json();
  } catch {
    throw new Error('Pages project read failed');
  }
  const p = data?.result;
  const active = p?.canonical_deployment;
  const meta = active?.deployment_trigger?.metadata;
  if (data?.success !== true || p?.name !== project || p.production_branch !== 'main' || p.source != null ||
      !Array.isArray(p.domains) || !p.domains.includes(domains[project]) || !settingsMatch(project, p.deployment_configs?.production)) {
    throw new Error('Pages project configuration mismatch');
  }
  if (typeof active?.id !== 'string' || !uuid.test(active.id) || active.environment !== 'production' || active.latest_stage?.status !== 'success' ||
      meta?.branch !== 'main' || (after ? active.id === previousId || meta.commit_hash !== sha : active.id !== previousId)) {
    throw new Error('Pages canonical deployment mismatch');
  }
  return active.id;
}

export async function verifyPublic(project, fetcher = fetch) {
  if (!validProject(project)) throw new Error('Invalid Pages project');
  const origin = 'https://' + domains[project];
  async function check(path, status, accept) {
    let response, reason = 'request failed';
    const request = options();
    try {
      response = await fetcher(origin + path, { ...request, headers: { 'Cache-Control': 'no-cache' } });
      if (response.status !== status) {
        if (Number.isInteger(response.status)) reason = 'HTTP ' + response.status;
      } else {
        reason = status === 301 ? 'redirect' : status === 401 ? 'auth boundary' : 'page content';
        if (await accept(response)) return;
      }
    } catch {
      if (request.signal.aborted) reason = 'timeout';
      // Never include transport details, redirect locations or response content.
    } finally {
      if (response?.body && !response.bodyUsed) void response.body.cancel().catch(() => {});
    }
    throw new Error('Pages public check failed for ' + domains[project] + path + ' (' + reason + ')');
  }
  const html = response => /^text\/html\b/i.test(response.headers.get('content-type') ?? '');
  if (project === 'greenput-app') {
    // Static login shells only. No attempt to sign in or access a workspace.
    for (const path of ['/login', '/portal/login']) {
      await check(path, 200, async response => {
        if (!html(response)) return false;
        const body = await response.text();
        return /<title>GreenPut<\/title>/i.test(body) && /<div data-bn-app(?:="")?>/.test(body) &&
          /<script type="module"[^>]* src="\/assets\/[\w.-]+\.js"/.test(body);
      });
    }
    return;
  }
  await check('/login', 301, r => new URL(r.headers.get('location'), origin).href === origin + '/owner/login?next=%2F');
  for (const [path, role] of [['/moderate', 'moderator'], ['/admin', 'admin']]) {
    await check(path, 200, async r => html(r) && r.headers.get('x-t4bs-ssr') === 'bn' &&
      (await r.text()).includes('You need ' + role + ' access'));
  }
  for (const path of ['/api/moderate/pending', '/api/admin/catalogue']) {
    await check(path, 401, async r => r.headers.get('cache-control') === 'no-store' &&
      (await r.json()).error === 'auth-required');
  }
}
