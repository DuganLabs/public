// Dormant account-domain core: no HTTP endpoint, delivery or provider call.
// The caller is the verified universal account service, never a request body.
import { editorialRecord, collectionManifest, editorialPublicDetail } from './editorial-collections.js';
import { TENANT_EXPERIENCES } from './experiences.js';
import { address } from './portal-session.js';

const publishers = new Set(['boxsized', 'visitnorthwood', 'warrendugan', 'warrenmd']);
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const refPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const check = (ok, status = 403) => {
  if (!ok) throw Object.assign(new Error('reader-choice-unavailable'), { status });
};

// Re-project from the current public revision only. Draft, held, unlisted,
// scheduled, mismatched or ambiguously named rows cannot become Saved links.
export function readerPublicationProjection(entry, site, { publicationSite, launchSite, now = Date.now() } = {}) {
  if (!publishers.has(site) || publicationSite !== site || launchSite !== site) return null;
  const tenant = TENANT_EXPERIENCES[site];
  const origin = 'https://' + tenant.domain;
  const config = entry?.config;
  const manifest = config?.manifest;
  if (entry?.hostname !== tenant.domain || entry.role !== 'public_apex' || entry.slug !== site ||
      !entry.customDomainActive || entry.canonicalOrigin !== origin || config?.status !== 'published' ||
      config.slug !== site || !Number.isSafeInteger(entry.tenantId) || entry.tenantId <= 0 ||
      config.tenantId !== entry.tenantId || !Number.isSafeInteger(config.version) ||
      config.version <= 0 || manifest?.siteId !== site || !Array.isArray(manifest.pages) ||
      manifest.pages.some(page => !page || typeof page.path !== 'string') ||
      new Set(manifest.pages.map(page => page.path)).size !== manifest.pages.length ||
      manifest.pages.find(page => page.path === '/')?.meta?.noindex) return null;
  const records = new Map();
  for (const page of manifest.pages) {
    const path = page?.path;
    const record = editorialRecord(page, site, { now, listed: true, manifest });
    if (record) records.set(path, { slug: path.slice('/articles/'.length), title: record.title,
      summary: record.summary, href: origin + path, ...(record.place ? { place: record.place } : {}), ...(record.collection==='event'?{eventDetail:editorialPublicDetail(record)}:{}) });
  }
  const directoryPage = site === 'visitnorthwood' ? collectionManifest(manifest, '/directory', { now }) : null;
  const directory = (directoryPage?.pages.find(page => page.path === '/directory')?.sections[0]?.props.items ?? [])
    .map(item => records.get(item.href)).filter(Boolean);
  return { version: config.version, records: [...records.values()], directory };
}

// The resolver returns the fresh matching entry and current publication/launch settings.
// Cross-store publication and account writes are not atomic; no live writer
// may call this core until route, replay, retention and erasure review exists.
export function readerChoices({ db, consumerId, verifiedIdentity, resolvePublication }) {
  const email = verifiedIdentity?.email;
  const verifiedAt = verifiedIdentity?.email_verified_at;
  check(typeof consumerId === 'string' && refPattern.test(consumerId) && typeof email === 'string' && address(email) === email &&
    typeof verifiedAt === 'string' && Number.isFinite(Date.parse(verifiedAt)) && typeof resolvePublication === 'function');
  const scope = [consumerId, email, verifiedAt];
  const account = 'a.id=? AND a.email=? AND a.email_verified_at=?';
  const query = (sql, ...values) => db.prepare(sql).bind(...values);
  const current = async () => {
    check(await query('SELECT 1 FROM consumer_accounts a WHERE ' + account, ...scope).first());
  };
  const raw = async () => {
    const { results } = await query(`SELECT c.id,c.site_id AS site,c.kind,c.slug FROM consumer_accounts a
      LEFT JOIN consumer_reader_choices c ON c.consumer_id=a.id WHERE ${account}
      ORDER BY c.site_id,c.kind,c.slug`, ...scope).all();
    check(results.length > 0);
    return results.filter(row => row.id !== null);
  };
  const readPublication = async site => {
    try {
      const evidence = await resolvePublication(site);
      return evidence ? readerPublicationProjection(evidence.entry, site, evidence) : null;
    } catch { return null; }
  };
  async function browse(site) {
    check(publishers.has(site), 400);
    await current();
    const publication = await readPublication(site);
    await current();
    return publication;
  }
  async function list() {
    const rows = await raw();
    const projections = new Map();
    const results = [];
    for (const {id,site,kind,slug} of rows) {
      if (!projections.has(site)) projections.set(site, await readPublication(site));
      const projection = projections.get(site);
      const item = kind === 'save' && projection?.records.find(row => row.slug === slug);
      // Omit the old slug and link if publication is no longer available.
      results.push({ id, site, kind, available: kind === 'follow' ? !!projection : !!item,
        ...(item ? { ...item, version: projection.version } : {}) });
    }
    await current();
    return results;
  }
  async function add({ site, kind, slug = '', version }) {
    check(publishers.has(site) && (kind === 'follow' && slug === '' || kind === 'save' &&
      typeof slug === 'string' && slug.length <= 72 && slugPattern.test(slug)), 400);
    await current();
    const projection = await readPublication(site);
    check(projection?.version === version && Number.isSafeInteger(version) &&
      (kind === 'follow' || projection.records.some(row => row.slug === slug)), 409);
    const result = await query(`INSERT INTO consumer_reader_choices (id,consumer_id,site_id,kind,slug)
      SELECT ?,a.id,?,?,? FROM consumer_accounts a WHERE ${account}
      AND (?='follow' OR (SELECT count(*) FROM consumer_reader_choices c WHERE c.consumer_id=a.id AND c.kind='save')<40)
      ON CONFLICT(consumer_id,kind,site_id,slug) DO NOTHING`, crypto.randomUUID(), site, kind, slug, ...scope, kind).run();
    if (!result.meta.changes) {
      await current();
      check(await query(`SELECT 1 FROM consumer_reader_choices c JOIN consumer_accounts a ON a.id=c.consumer_id
        WHERE ${account} AND c.site_id=? AND c.kind=? AND c.slug=?`, ...scope, site, kind, slug).first(), 409);
    }
    return { saved: true };
  }
  // An explicit scoped choice can be removed even while its public link is
  // withheld. A publication-page decision must still match its revision.
  async function remove({ id, version, fromSaved = false }) {
    check(typeof id === 'string' && refPattern.test(id), 400);
    const choice = (await raw()).find(row => row.id === id);
    check(choice, 409);
    if (!fromSaved) {
      const projection = await readPublication(choice.site);
      check(Number.isSafeInteger(version) && projection?.version === version &&
        (choice.kind === 'follow' || projection.records.some(row => row.slug === choice.slug)), 409);
    }
    const result = await query(`DELETE FROM consumer_reader_choices WHERE id=? AND consumer_id=?
      AND EXISTS (SELECT 1 FROM consumer_accounts a WHERE ${account})`, id, consumerId, ...scope).run();
    check(result.meta.changes === 1, 409);
    return { removed: true };
  }
  return { list, browse, add, remove };
}
