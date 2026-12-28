import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { publicationRevisionStore } from '../../../libs/greenput/src/publication-revisions.js';
import { d1 } from './_d1.mjs';

const seed = readFileSync(new URL('../../tenant-site/seed.sql', import.meta.url), 'utf8');
const revision = headline => {
  const data = JSON.stringify({ siteId: 'boxsized', headline });
  return [data, createHash('sha256').update(data).digest('hex')];
};
const changes = async result => (await result).meta.changes;

function fixture(t) {
  const { db, DB } = d1();
  t.after(() => db.close());
  db.exec(seed);
  const id = slug => db.prepare('SELECT id FROM tenants WHERE slug=?').get(slug).id;
  const store = (slug, siteId = slug) => publicationRevisionStore(DB, { tenantId: id(slug), siteId });
  const rows = slug => db.prepare(`SELECT version,status,manifest_json,manifest_sha256,published_at
    FROM tenant_site_configs WHERE tenant_id=? ORDER BY version`).all(id(slug));
  return { db, store, rows, id };
}

test('real 0024 migration separates drafts, publication, launch, pause and rollback', async t => {
  const { store, rows, db } = fixture(t);
  const box = store('boxsized');
  const other = rows('warrenmd');
  const initial = rows('boxsized')[0];
  assert.equal((await box.draft()).site_generation, 0);
  assert.equal((await box.draft()).coming_soon, 1);
  assert.equal(await changes(box.setComingSoon(0, false)), 0);
  assert.equal(await changes(box.saveDraft(0, ...revision('First private revision'))), 1);
  assert.equal((await box.draft()).version, 2);
  assert.equal((await box.draft()).signup_version, 1);
  assert.equal((await box.draft()).site_generation, 1);
  assert.equal((await box.overview()).version, null);
  assert.deepEqual(rows('boxsized').map(row => row.status), ['published', 'draft']);
  // Stale writes, a never-published rollback and promotion of the seed fail.
  assert.equal(await changes(box.saveDraft(0, ...revision('Stale edit'))), 0);
  assert.equal(await changes(box.promote(1, 1, 'publish')), 0);
  assert.equal(await changes(box.promote(1, 2, 'rollback')), 0);
  assert.equal(await changes(box.promote(1, 2, 'publish')), 1);
  assert.equal((await box.overview()).version, null);
  assert.deepEqual(rows('boxsized').map(row => row.status), ['published', 'archived']);
  assert.equal(await changes(box.promote(1, 2, 'publish')), 0);
  assert.equal(await changes(box.setComingSoon(2, false)), 1);
  assert.equal((await box.overview()).version, 2);
  assert.deepEqual(rows('boxsized').map(row => row.status), ['archived', 'published']);
  const launched = rows('boxsized');
  db.prepare("UPDATE tenant_hostnames SET cf_hostname_id=? WHERE hostname=?").run('synthetic-host-id', 'boxsized.com');
  db.exec(seed);
  assert.deepEqual(rows('boxsized'), launched);
  assert.equal(db.prepare("SELECT cf_hostname_id FROM tenant_hostnames WHERE hostname=?").get('boxsized.com').cf_hostname_id, 'synthetic-host-id');
  assert.equal(await changes(box.saveDraft(3, ...revision('Second private revision'))), 1);
  assert.equal((await box.overview()).version, 2);
  assert.equal((await box.draft()).version, 3);
  assert.equal(await changes(box.promote(4, 3, 'publish')), 1);
  assert.equal((await box.overview()).version, 3);
  assert.equal(await changes(box.promote(5, 2, 'rollback')), 1);
  assert.equal((await box.overview()).version, 2);
  assert.equal(await changes(box.setComingSoon(6, true)), 1);
  assert.equal((await box.overview()).version, null);
  assert.deepEqual(rows('boxsized').map(row => row.status), ['published', 'archived', 'archived']);
  assert.equal((await box.draft()).site_generation, 7);
  assert.equal(rows('boxsized')[0].manifest_json, initial.manifest_json);
  // A repeated seed never overwrites revisions, pointers or any other site.
  const beforeSeed = rows('boxsized');
  db.exec(seed);
  assert.deepEqual(rows('boxsized'), beforeSeed);
  assert.deepEqual(rows('warrenmd'), other);
  assert.equal((await box.draft()).site_generation, 7);
  assert.throws(() => db.prepare('UPDATE tenant_site_configs SET manifest_json=? WHERE tenant_id=? AND version=2')
    .run('{}', fixtureTenant(db, 'boxsized')), /save a new site revision/);
});

function fixtureTenant(db, slug) {
  return db.prepare('SELECT id FROM tenants WHERE slug=?').get(slug).id;
}

test('tenant and generation predicates prevent cross-tenant and concurrent writes', async t => {
  const { db, store, rows, id } = fixture(t);
  const box = store('boxsized');
  const wrong = store('boxsized', 'warrenmd');
  const other = rows('warrenmd');
  assert.equal(await wrong.draft(), null);
  assert.equal(await wrong.overview(), null);
  assert.equal(await wrong.revision(1), null);
  assert.equal(await changes(wrong.saveDraft(0, ...revision('Wrong tenant'))), 0);
  assert.equal(await changes(wrong.promote(0, 2, 'publish')), 0);
  assert.equal(await changes(wrong.setComingSoon(0, false)), 0);
  const winners = await Promise.all([
    changes(box.saveDraft(0, ...revision('Editor one'))),
    changes(box.saveDraft(0, ...revision('Editor two'))),
  ]);
  assert.deepEqual(winners.sort(), [0, 1]);
  assert.equal((await box.draft()).site_generation, 1);
  assert.equal(rows('boxsized').length, 2);
  assert.deepEqual(rows('warrenmd'), other);
  // The trigger also aborts if a candidate site has no published launch seed.
  db.prepare('INSERT INTO tenants(name,slug) VALUES(?,?)').run('Synthetic empty', 'synthetic-empty');
  const empty = store('synthetic-empty');
  assert.equal(await changes(empty.saveDraft(0, ...revision('No launch seed'))), 0);
  assert.equal(rows('synthetic-empty').length, 0);
  assert.equal(db.prepare('SELECT site_generation FROM tenants WHERE id=?').get(id('synthetic-empty')).site_generation, 0);
});

test('ambiguous public rows withhold the editor and preserve existing publication state', async t => {
  const { db, store, rows, id } = fixture(t);
  const box = store('boxsized');
  assert.equal(await changes(box.saveDraft(0, ...revision('Private draft'))), 1);
  db.prepare("UPDATE tenant_site_configs SET status='published' WHERE tenant_id=? AND version=2").run(id('boxsized'));
  const before = rows('boxsized');
  assert.equal(await box.draft(), null);
  assert.equal(await box.overview(), null);
  assert.equal(await box.revision(2), null);
  assert.equal(await changes(box.saveDraft(1, ...revision('Withheld edit'))), 0);
  assert.equal(await changes(box.promote(1, 2, 'publish')), 0);
  assert.equal(await changes(box.setComingSoon(1, false)), 0);
  assert.deepEqual(rows('boxsized'), before);
  db.prepare("UPDATE tenant_site_configs SET status='draft' WHERE tenant_id=? AND version=2").run(id('boxsized'));
  assert.equal((await box.draft()).version, 2);
});