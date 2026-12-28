import assert from 'node:assert/strict';
import { editorialFixture } from './_editorial-collections.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '@duganlabs/basenative';
import { registrationDb } from '../../../libs/greenput/test/registration-d1.mjs';

export const origin = 'https://admin.visitnorthwood.com';
export const host = 'admin.visitnorthwood.com';
export const path = host + '/claims';
export const sample = {
  slug: 'test-listing', title: 'Sample workshop', source: 'https://example.org/sample',
  author: 'Example editor', category: 'Examples', summary: 'A sample entry.', body: 'For local verification only.',
  collection: 'business', place: 'Example square',
};
const opaque = prefix => prefix + '_' + crypto.randomUUID().replaceAll('-', '');

export async function listingFixture(t) {
  const site = await editorialFixture(t);
  const store = registrationDb(t, ['056-listing-claims']);
  Object.assign(site.env,{VISITNORTHWOOD_CLAIMS_ENABLED:'true',GREENPUT_DB:store.DB,
    GREENPUT_OWNER_ID:'synthetic-primary',TENANT_LAUNCH_SITE:'visitnorthwood'});
  site.signed=async email=>OWNER_SESSION_COOKIE+'='+await signOwnerSession(email,site.env.OWNER_AUTH_SECRET);
  site.get=(target,cookie=site.owner)=>site.run(target,{headers:{cookie}});
  async function publish(command, data) {
    const response = await site.send(command,data,site.editor+(command==='article'?'/articles':''));
    assert.equal(response.status,303,command);
  }
  async function launch() {
    await publish('article', sample);
    await publish('publish', { version: 2 });
    await publish('launch');
  }
  function review(changes = {}) {
    const current = site.db.prepare(`SELECT t.id AS tenant_id,c.version AS release_version,c.manifest_sha256
      FROM tenants t JOIN tenant_site_configs c ON c.tenant_id=t.id AND c.version=t.marketing_version
      WHERE t.slug='visitnorthwood'`).get();
    const data = {
      review_id: opaque('review'), site_id: 'visitnorthwood', ...current, listing_slug: sample.slug,
      claimant_ref: opaque('claimant'), approved_at: Date.now() - 5000, expires_at: Date.now() + 3600000, ...changes,
    };
    store.db.prepare(`INSERT INTO listing_claim_reviews (${Object.keys(data).join(',')})
      VALUES (${Object.keys(data).map(() => '?').join(',')})`).run(...Object.values(data));
    return data;
  }
  async function open() {
    const response = await site.get(path);
    assert.equal(response.status, 200);
    const html = await response.text();
    const forms = [...html.matchAll(/<form[^>]*>([\s\S]*?)<\/form>/g)].map(([,form]) =>
      Object.fromEntries([...form.matchAll(/name="([^"]+)" value="([^"]+)"/g)].map(([,key,value]) => [key,value])));
    const cookie = site.owner + '; ' + response.headers.get('set-cookie')?.split(';')[0];
    const send = (form, headers = {}) => site.run(path, {
      method: 'POST', headers: { cookie, origin, ...headers }, body: new URLSearchParams(form),
    });
    return { response, html, forms, send };
  }
  return { ...site, open, store, launch, publish, review };
}
