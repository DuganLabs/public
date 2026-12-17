// Owner write actions on /pm (duganlabs T9 / brief F7).
// Pure action planner (planOwnerAction) plus a zero-dependency GitHub REST PR client
// (openActionPullRequest) that runs on Cloudflare Workers and Node.
//
// Security invariants:
//   - Only role === 'owner' is allowed; readers (svc-test-owner), unknown, or missing roles fail closed.
//   - Every status transition goes through libs/pm/src/fsm.js refusal() + transition().
//   - The GitHub token is read from env at runtime (Doppler PM_GITHUB_TOKEN) and never appears
//     in HTML, PR bodies, error responses, or logs.
import { refusal, transition } from './fsm.js';
import { cardFile, cardOrder, columnOf, serializeCard, serializeBrief } from './model.js';

export const OWNER_ACTIONS = /** @type {const} */ (['accept', 'drop', 'prioritize', 'done']);
export const PRIORITIZE_COLUMNS = new Set(['Backlog', 'Ready']);
export const DEFAULT_REPO = 'DuganLabs/public';
export const DEFAULT_BASE_BRANCH = 'main';

const ID_RE = /^[TF]\d+$/;

function findItem(pm, id) {
  const card = (pm.project?.backlog ?? []).find((c) => c.id === id);
  if (card) return { kind: 'card', item: card };
  const brief = (pm.briefs ?? []).find((b) => b.id === id);
  if (brief) return { kind: 'brief', item: brief };
  return null;
}

function shortTitle(text, max = 72) {
  const clean = String(text ?? '').replace(/[\r\n]+/g, ' ').trim();
  return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
}

function branchSuffix(now = new Date()) {
  const stamp = now.toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
  const rand = Array.from(crypto.getRandomValues(new Uint8Array(3)), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${stamp}-${rand}`;
}

function encodeUtf8Base64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function encodeGitHubPath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

function sanitizeError(text, token = '') {
  let out = String(text ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
  if (token) out = out.split(token).join('[redacted]');
  return out || 'request failed';
}

/**
 * Validate and plan an owner write action against the PM model.
 * Returns { ok: true, ...plan } or { ok: false, status, error }.
 */
export function planOwnerAction(pm, { id, action, role, now = new Date() }) {
  if (role !== 'owner') {
    return { ok: false, status: 403, error: 'Only a signed-in owner may perform board actions' };
  }
  if (!OWNER_ACTIONS.includes(action)) {
    return { ok: false, status: 400, error: `Unknown action '${String(action ?? '')}'` };
  }
  if (typeof id !== 'string' || !ID_RE.test(id)) {
    return { ok: false, status: 400, error: 'Invalid item id' };
  }
  const found = findItem(pm, id);
  if (!found) {
    return { ok: false, status: 404, error: `Item ${id} not found on ${pm.app}` };
  }
  const { kind, item } = found;
  const app = pm.app;
  const at = now.toISOString();

  if (action === 'prioritize') {
    if (kind !== 'card') {
      return { ok: false, status: 422, error: `${id} is a brief; prioritize applies only to Backlog or Ready cards` };
    }
    const col = columnOf(item.status);
    if (!PRIORITIZE_COLUMNS.has(col)) {
      return { ok: false, status: 422, error: `${id} is in ${col}; prioritize applies only to Backlog or Ready cards` };
    }
    const colCards = (pm.project?.backlog ?? [])
      .filter((c) => columnOf(c.status) === col)
      .slice()
      .sort(cardOrder);
    if (colCards[0]?.id === item.id) {
      return { ok: false, status: 422, error: `${id} is already first in ${col}` };
    }
    let minRank = null;
    for (const c of colCards) {
      if (c.id === item.id) continue;
      const v = c.props?.rank;
      if (v !== undefined && v !== '') {
        const n = Number(v);
        if (Number.isFinite(n) && (minRank === null || n < minRank)) minRank = n;
      }
    }
    const nextRank = minRank !== null ? minRank - 1 : 1;
    const nextItem = { ...item, props: { ...item.props, rank: String(nextRank) } };
    const path = `apps/${app}/pm/cards/${cardFile(item.id)}`;
    const content = serializeCard(nextItem);
    const branch = `pm/${app}-${item.id.toLowerCase()}-prioritize-${branchSuffix(now)}`;
    const title = `pm(${app}): prioritize ${item.id} — ${shortTitle(item.title)}`;
    const body = [
      'Owner action from `/pm` on **' + app + '**:',
      '',
      '- Item: `' + item.id + '` — ' + item.title,
      '- Action: prioritize (first in **' + col + '**, status unchanged: `' + item.status + '`)',
      '- File: `' + path + '`',
    ].join('\n');
    return {
      ok: true,
      app,
      kind,
      id: item.id,
      action,
      from: item.status,
      to: item.status,
      column: col,
      item: nextItem,
      path,
      content,
      branch,
      commitMessage: title,
      prTitle: title,
      prBody: body,
    };
  }

  const target = action === 'accept' ? 'accepted' : action === 'drop' ? 'dropped' : 'done';
  if (item.status === target) {
    return { ok: false, status: 422, error: `${item.id} is already ${target}` };
  }
  const why = refusal(item, target, { role: 'owner' });
  if (why) {
    return { ok: false, status: 422, error: why };
  }
  const moved = transition(item, target, { role: 'owner', at });
  const nextProps = { ...moved.props };
  if (target === 'done' && kind === 'card' && !nextProps.pr) {
    nextProps.closed_by = 'owner';
  }
  const nextItem = { ...moved, props: nextProps };
  const path = kind === 'card'
    ? `apps/${app}/pm/cards/${cardFile(item.id)}`
    : `apps/${app}/pm/briefs/${item.file}`;
  const content = kind === 'card' ? serializeCard(nextItem) : serializeBrief(nextItem);
  const verb = action === 'done' ? 'mark done' : action;
  const branch = `pm/${app}-${item.id.toLowerCase()}-${action}-${branchSuffix(now)}`;
  const title = `pm(${app}): ${verb} ${item.id} — ${shortTitle(item.title)}`;
  const body = [
    'Owner action from `/pm` on **' + app + '**:',
    '',
    '- Item: `' + item.id + '` — ' + item.title,
    '- Transition: `' + item.status + '` → `' + target + '` (role: `owner`)',
    '- File: `' + path + '`',
  ].join('\n');

  return {
    ok: true,
    app,
    kind,
    id: item.id,
    action,
    from: item.status,
    to: target,
    column: columnOf(target),
    item: nextItem,
    path,
    content,
    branch,
    commitMessage: title,
    prTitle: title,
    prBody: body,
  };
}

/**
 * Open a pull request on GitHub for a planned owner action.
 * Supports dryRun: true (records the PR payload without network calls) and injectable fetchImpl for tests.
 */
export async function openActionPullRequest({
  plan,
  token,
  repo = DEFAULT_REPO,
  baseBranch = DEFAULT_BASE_BRANCH,
  fetchImpl = fetch,
  dryRun = false,
}) {
  if (!plan?.ok) throw new Error('openActionPullRequest needs a valid plan');
  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      number: 0,
      url: `https://github.com/${repo}/compare/${baseBranch}...${plan.branch}`,
      branch: plan.branch,
      base: baseBranch,
      path: plan.path,
      content: plan.content,
      title: plan.prTitle,
      body: plan.prBody,
    };
  }
  if (!token) {
    return {
      ok: false,
      status: 503,
      error: 'GitHub PR token (PM_GITHUB_TOKEN) is not configured in Doppler.',
    };
  }

  const headers = {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'user-agent': 'duganlabs-pm-worker',
    'x-github-api-version': '2022-11-28',
  };
  const api = async (path, init = {}) => {
    const res = await fetchImpl(`https://api.github.com${path}`, {
      ...init,
      headers: { ...headers, ...(init.headers ?? {}) },
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    return { res, json, text };
  };

  try {
    // 1. Read base branch head SHA.
    const refRes = await api(`/repos/${repo}/git/ref/heads/${encodeURIComponent(baseBranch)}`);
    if (!refRes.res.ok || !refRes.json?.object?.sha) {
      return {
        ok: false,
        status: 502,
        error: `GitHub base ref lookup failed (HTTP ${refRes.res.status}): ${sanitizeError(refRes.json?.message ?? refRes.text, token)}`,
      };
    }
    const baseSha = refRes.json.object.sha;

    // 2. Create feature branch.
    const createRef = await api(`/repos/${repo}/git/refs`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ref: `refs/heads/${plan.branch}`, sha: baseSha }),
    });
    if (!createRef.res.ok) {
      return {
        ok: false,
        status: 502,
        error: `GitHub branch creation failed (HTTP ${createRef.res.status}): ${sanitizeError(createRef.json?.message ?? createRef.text, token)}`,
      };
    }

    // 3. Look up existing file SHA on the branch (if it exists).
    const encodedPath = encodeGitHubPath(plan.path);
    const fileRes = await api(`/repos/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(plan.branch)}`);
    if (!fileRes.res.ok && fileRes.res.status !== 404) {
      return {
        ok: false,
        status: 502,
        error: `GitHub file lookup failed (HTTP ${fileRes.res.status}): ${sanitizeError(fileRes.json?.message ?? fileRes.text, token)}`,
      };
    }
    const existingSha = fileRes.res.ok ? fileRes.json?.sha : undefined;

    // 4. Commit updated markdown file.
    const putBody = {
      message: plan.commitMessage,
      content: encodeUtf8Base64(plan.content),
      branch: plan.branch,
      ...(existingSha ? { sha: existingSha } : {}),
    };
    const putRes = await api(`/repos/${repo}/contents/${encodedPath}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(putBody),
    });
    if (!putRes.res.ok) {
      return {
        ok: false,
        status: 502,
        error: `GitHub file commit failed (HTTP ${putRes.res.status}): ${sanitizeError(putRes.json?.message ?? putRes.text, token)}`,
      };
    }

    // 5. Open pull request.
    const prRes = await api(`/repos/${repo}/pulls`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        title: plan.prTitle,
        head: plan.branch,
        base: baseBranch,
        body: plan.prBody,
      }),
    });
    if (!prRes.res.ok || !prRes.json?.html_url) {
      return {
        ok: false,
        status: 502,
        error: `GitHub pull request creation failed (HTTP ${prRes.res.status}): ${sanitizeError(prRes.json?.message ?? prRes.text, token)}`,
      };
    }
    return {
      ok: true,
      dryRun: false,
      number: prRes.json.number,
      url: prRes.json.html_url,
      branch: plan.branch,
      base: baseBranch,
      path: plan.path,
      title: plan.prTitle,
    };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: `GitHub request failed: ${sanitizeError(err?.message ?? err, token)}`,
    };
  }
}
