// Run a second owner action once the pending reviews have been read but
// before the first tab's response has been prepared.
export function afterReviewRead(t, site, change) {
  const prepare = site.store.DB.prepare;
  const hook = t.mock.method(site.store.DB, 'prepare', sql => {
    const stmt = prepare(sql);
    if (!sql.includes('r.rowid AS position')) return stmt;
    return { bind(...args) {
      const bound = stmt.bind(...args);
      return { async all() {
        const result = await bound.all();
        hook.mock.restore();
        await change();
        return result;
      } };
    } };
  });
}

// Synthetic tied timestamps exercise both directions of the two queues.
// Historical claims have lost their listing but must remain withdrawable.
export function seedQueues(site, count = 53) {
  const recorded = Date.now() - 1000;
  const claims = [];
  const reviews = [];
  const insert = site.store.db.prepare(`INSERT INTO listing_claims
    (claim_id,review_id,site_id,tenant_id,listing_slug,release_version,manifest_sha256,
      claimant_ref,approved_at,expires_at,recorded_at,recorded_by)
    SELECT ?,review_id,site_id,tenant_id,listing_slug,release_version,manifest_sha256,
      claimant_ref,approved_at,expires_at,?,? FROM listing_claim_reviews WHERE review_id=?`);
  for (let i = 0; i < count; i++) {
    const approved_at = recorded - 1000;
    const prior = site.review({ listing_slug: 'previous-' + i, approved_at });
    const id = crypto.randomUUID().replaceAll('-', '');
    insert.run(id, recorded, site.env.GREENPUT_OWNER_ID, prior.review_id);
    claims.unshift(id);
    reviews.unshift(site.review({ approved_at }).review_id);
  }
  return { claims, reviews };
}
