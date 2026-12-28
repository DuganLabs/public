import assert from 'node:assert/strict';

// Use the actual private generator, then tie the times of just these fixture
// rows. Insert in reverse key order to exercise the stable second sort.
export async function seedPreparations(site, count) {
  const route = 'admin.greenput.com/provision';
  const page = await site.get(route);
  assert.equal(page.status, 200);
  const csrf = (await page.text()).match(/name="csrf" value="([^"]+)"/)[1];
  const cookie = site.owner + '; ' + page.headers.get('set-cookie').split(';')[0];
  const created = Date.now();
  const keys = [];
  for (let i = count; i > 0; i--) {
    const slug = 'draft-' + String(i).padStart(2, '0');
    const response = await site.run(route, {
      method: 'POST',
      headers: { origin: 'https://admin.greenput.com', cookie },
      body: new URLSearchParams({
        csrf, command: 'stage', revision: '0', slug, domain: slug + '.example.org',
        name: 'Example shop ' + i, primary: '#354abc', headline: 'Local sample ' + i,
        summary: 'Synthetic example for preparation review.',
      }),
    });
    assert.equal(response.status, 303);
    site.db.prepare('UPDATE tenant_site_preparations SET created_at=? WHERE slug=?').run(created, slug);
    keys.unshift(slug);
  }
  return keys;
}
