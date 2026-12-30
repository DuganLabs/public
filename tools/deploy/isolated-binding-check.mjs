// Account-relative, read-only metadata. The caller owns authentication and timeouts.
// This snapshot covers current Worker settings and Pages production/preview configs.
// It grants no lease on a resource. Repeat before use if configuration can change.
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const name = x => typeof x === 'string' && /^[a-z0-9_-]+$/i.test(x);
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const hex = /^[a-f0-9]{32}$/i;
const positive = x => Number.isSafeInteger(x) && x > 0;
function requireMetadata(ok) {
  if (!ok) throw new Error('Incomplete or invalid binding inventory');
}

async function inventory(read, path, size, key) {
  const items = new Map();
  let pages, total;
  for (let page = 1; page <= 32; page++) {
    const { result, result_info: info = {} } = await read(path + '?per_page=' + size + '&page=' + page);
    requireMetadata(Array.isArray(result) && object(info) && !info.cursor && !info.cursors && !info.next_cursor);
    const limit = info.per_page ?? size;
    requireMetadata(positive(limit) && result.length <= limit &&
      (info.page === undefined || info.page === page) &&
      (info.count === undefined || info.count === result.length));
    if (info.total_pages !== undefined) {
      requireMetadata((positive(info.total_pages) || (info.total_pages === 0 && !result.length)) &&
        info.total_pages <= 32 && (pages === undefined || pages === info.total_pages));
      pages = info.total_pages;
    }
    if (info.total_count !== undefined) {
      requireMetadata(Number.isSafeInteger(info.total_count) && info.total_count >= 0 &&
        (total === undefined || total === info.total_count));
      total = info.total_count;
    }
    for (const entry of result) {
      requireMetadata(object(entry));
      const id = key(entry);
      requireMetadata(name(id) && !items.has(id));
      items.set(id, entry);
    }
    requireMetadata(total === undefined || items.size <= total);
    // Single-page envelopes may omit result_info. Never assume a full page is final.
    if (pages !== undefined ? page >= pages : total !== undefined ? items.size === total : result.length < limit) {
      requireMetadata((total === undefined || items.size === total) &&
        (pages === undefined || page === Math.max(1, pages)) && !(page > 1 && pages && !result.length));
      return items;
    }
    requireMetadata(result.length > 0 && items.size !== total);
  }
  throw new Error('Binding inventory exceeded page limit');
}

export async function assertUnbound(get, ids, { reservedWorkers = [], reservedPages = [] } = {}) {
  if (typeof get !== 'function' || !(Array.isArray(ids) || ids instanceof Set) || !(ids.size || ids.length))
    throw new Error('Missing isolation targets');
  const targets = new Set();
  for (const id of ids) {
    if (typeof id !== 'string' || !(uuid.test(id) || hex.test(id))) throw new Error('Invalid isolation target');
    targets.add(id.toLowerCase());
  }
  let remaining = 300;
  async function read(path) {
    if (--remaining < 0) throw new Error('Binding inventory exceeded request limit');
    let response;
    try { response = await get(path); }
    catch { throw new Error('Binding inventory request failed'); }
    requireMetadata(object(response) && (response.success === undefined || response.success === true));
    return response;
  }
  function check(binding, kind) {
    requireMetadata(object(binding));
    const alternate = kind === 'd1' ? 'database_id' : 'namespace_id';
    const id = binding.id ?? binding[alternate];
    requireMetadata(typeof id === 'string' && (kind === 'd1' ? uuid : hex).test(id) &&
      (binding[alternate] === undefined || binding[alternate] === id));
    if (targets.has(id.toLowerCase())) throw new Error('Isolation target is already bound');
  }

  const workers = await inventory(read, '/workers/scripts', 100, s => s.id ?? s.name);
  requireMetadata(!reservedWorkers.some(script => workers.has(script)));
  for (const script of workers.keys()) {
    const { result } = await read('/workers/scripts/' + script + '/settings');
    requireMetadata(Array.isArray(result?.bindings));
    for (const binding of result.bindings) {
      requireMetadata(object(binding) && name(binding.type) && binding.type === binding.type.toLowerCase() && binding.type !== 'inherit');
      if (binding.type === 'd1' || binding.type === 'kv_namespace') check(binding, binding.type);
      else requireMetadata(binding.database_id === undefined && binding.type !== 'kv' &&
        (binding.namespace_id === undefined || binding.type === 'durable_object_namespace'));
    }
  }
  const projects = await inventory(read, '/pages/projects', 10, p => p.name);
  requireMetadata(!reservedPages.some(project => projects.has(project)));
  for (const { deployment_configs: configs } of projects.values()) {
    requireMetadata(object(configs));
    for (const env of ['production', 'preview']) {
      const config = configs?.[env];
      requireMetadata(object(config));
      for (const [key, kind] of [['d1_databases', 'd1'], ['kv_namespaces', 'kv_namespace']]) {
        if (config[key] === undefined) continue;
        requireMetadata(object(config[key]));
        for (const binding of Object.values(config[key])) check(binding, kind);
      }
    }
  }
  return { workers: workers.size, pages: projects.size };
}
