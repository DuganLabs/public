// Internal D1 revision persistence extracted from the authored tenant publisher.
// Only trusted server code may construct this store after resolving the exact
// tenant and authorizing the principal. No HTTP route, provider or role grant.
// Manifest validation, digests and authorization remain publication-layer
// responsibilities; each write additionally compares the stored generation.
export function publicationRevisionStore(db, { tenantId, siteId }) {
  if (!db?.prepare || !Number.isSafeInteger(tenantId) || tenantId < 1 ||
      typeof siteId !== 'string' || !siteId) throw new TypeError('Unknown site.');
  const query = (sql, ...params) => db.prepare(sql).bind(tenantId, siteId, ...params);

  function draft() {
    return query(`SELECT t.site_generation, t.coming_soon, t.marketing_version,
        t.draft_version, t.signup_version, c.manifest_json, c.version, c.manifest_sha256
      FROM tenants t JOIN tenant_site_configs c ON c.tenant_id=t.id
      WHERE t.id=? AND t.slug=? AND (SELECT count(*) FROM tenant_site_configs active WHERE active.tenant_id=t.id AND active.status='published')=1 AND
        (c.version=t.draft_version OR (t.draft_version IS NULL AND c.status='published'))
      ORDER BY c.version DESC LIMIT 1`).first();
  }

  function overview() {
    return query(`SELECT t.coming_soon, t.marketing_version, t.draft_version,
        c.version, c.manifest_json, c.manifest_sha256
      FROM tenants t LEFT JOIN tenant_site_configs c ON c.tenant_id=t.id
        AND t.coming_soon=0 AND c.version=t.marketing_version
        AND c.status='published' AND c.version<>t.signup_version
      WHERE t.id=? AND t.slug=? AND (SELECT count(*) FROM tenant_site_configs active WHERE active.tenant_id=t.id AND active.status='published')=1`).first();
  }

  function revision(version) {
    return query(`SELECT c.manifest_json, c.manifest_sha256, c.published_at
      FROM tenants t JOIN tenant_site_configs c ON c.tenant_id=t.id
      WHERE t.id=? AND t.slug=? AND (SELECT count(*) FROM tenant_site_configs active WHERE active.tenant_id=t.id AND active.status='published')=1 AND c.version=? AND c.version<>t.signup_version`, version).first();
  }

  // Migration 0024's trigger pins the launch signup and advances the
  // generation in the same statement that stores the immutable draft.
  function saveDraft(generation, serialized, digest) {
    return db.prepare(`INSERT INTO tenant_site_configs
        (tenant_id, version, status, manifest_json, manifest_sha256)
        SELECT id, (SELECT 1+MAX(version) FROM tenant_site_configs WHERE tenant_id=t.id),
          'draft', ?, ? FROM tenants t WHERE id=? AND slug=? AND site_generation=? AND (SELECT count(*) FROM tenant_site_configs active WHERE active.tenant_id=t.id AND active.status='published')=1`)
      .bind(serialized, digest, tenantId, siteId, generation).run();
  }

  // A caller must separately validate the selected revision and its digest.
  // Recheck eligibility in the conditional write as well as its generation:
  // publishing selects the current draft, rollback only a reviewed release.
  function promote(generation, version, action) {
    if (action !== 'publish' && action !== 'rollback') throw new TypeError('Unknown promotion.');
    return db.prepare(`UPDATE tenants SET marketing_version=?, site_generation=site_generation+1
      WHERE id=? AND slug=? AND site_generation=? AND (SELECT count(*) FROM tenant_site_configs active WHERE active.tenant_id=tenants.id AND active.status='published')=1 AND marketing_version IS NOT ?
        AND signup_version<>? AND EXISTS (
          SELECT 1 FROM tenant_site_configs c WHERE c.tenant_id=tenants.id AND c.version=?
          AND ${action === 'publish' ? 'c.version=tenants.draft_version' : 'c.published_at IS NOT NULL'}
        )`)
      .bind(version, tenantId, siteId, generation, version, version, version).run();
  }

  function setComingSoon(generation, comingSoon) {
    if (typeof comingSoon !== 'boolean') throw new TypeError('Unknown visibility.');
    return db.prepare(`UPDATE tenants SET coming_soon=?, site_generation=site_generation+1
      WHERE id=? AND slug=? AND site_generation=? AND (SELECT count(*) FROM tenant_site_configs active WHERE active.tenant_id=tenants.id AND active.status='published')=1 AND coming_soon<>?
        AND marketing_version IS NOT NULL`)
      .bind(Number(comingSoon), tenantId, siteId, generation, Number(comingSoon)).run();
  }
  return { draft, overview, revision, saveDraft, promote, setComingSoon };
}
