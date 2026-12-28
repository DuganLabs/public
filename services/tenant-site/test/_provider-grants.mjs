import { fixture as siteFixture } from './_studio-fixture.mjs';
import { fixture as governance, start, workspaceId } from '../../../libs/greenput/test/governance-fixture.mjs';

export const origin = 'https://admin.hipowerinc.com';
export const path = 'admin.hipowerinc.com/provider-grants';
export const actorId = 'north-admin';

export async function providerFixture(t) {
  const site = await siteFixture();
  t.after(() => site.db.close());
  const data = governance(t);
  data.tick(Date.now() - start - 1000);
  data.db.prepare('UPDATE users SET email_verified_at = ? WHERE id = ?').run('2026-01-01T00:00:00Z', actorId);
  data.db.prepare("UPDATE consumer_data_businesses SET source = 'hipowerinc' WHERE workspace_id = ?").run(workspaceId);
  Object.assign(site.env, {
    GREENPUT_PROVIDER_GRANTS_ENABLED: 'true', GREENPUT_DB: data.env.GREENPUT_DB,
    TENANT_WORKSPACES: { hipowerinc: workspaceId },
    GREENPUT_PROVIDER_OPERATOR: { subject: site.env.GREENPUT_OWNER_ID, actorId, workspaceId },
    LEADS: data.env.LEADS,
  });
  const grant = () => data.account.grant({ policyId: 'quote', version: 'v1', fields: ['firstName', 'email'] });
  async function page(response) {
    const html = await response.text();
    const hidden = Object.fromEntries([...html.matchAll(/<input type="hidden"[^>]*name="([^"]+)" value="([^"]+)"/g)]
      .map(([,name,value]) => [name,value]));
    const token = response.headers.get('set-cookie')?.split(';')[0];
    return { response, html, hidden, token };
  }
  const open = async () => page(await site.get(path));
  const post = async (from, values, headers = {}) => {
    const body = new URLSearchParams(from.hidden);
    for (const [key,value] of Object.entries(values)) {
      if (Array.isArray(value)) value.forEach(item => body.append(key, item));
      else body.set(key, value);
    }
    return page(await site.run(path, {
      method: 'POST', headers: { origin, cookie: site.owner + '; ' + from.token, ...headers }, body,
    }));
  };
  const review = async grantId => post(await open(), { grantId });
  const read = (form, fields = ['firstName']) => post(form, { action: 'read', fields });
  const events = () => data.db.prepare('SELECT * FROM consumer_data_events ORDER BY rowid').all();
  return { ...site, data, grant, open, post, review, read, events };
}
