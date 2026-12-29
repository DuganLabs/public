export const origin = 'https://account.greenput.com';
export const path = '/reader/email';
export const internal = 'https://leads.internal';
export const readerStep = 'Synthetic reader withdrawal and reconciliation';
const closed = () => new Response(null, { status: 404 });
const missing = () => { throw new Error('Synthetic subscription response was interrupted'); };
const requireCheck = (ok, label) => { if (!ok) throw new Error('Reader proof: ' + label); };

export async function leadsRequest(worker, request, { DB, ctx }, fixture) {
  if (request.url === internal + '/dsar/requests/' + fixture.requestUid && request.method === 'GET') {
    return worker.fetch(request, { DB }, ctx);
  }
  if (request.method !== 'POST' || !['/reader/email', '/reader/withdraw'].some(p => request.url === internal + p)) return closed();
  const body = await request.clone().json();
  if (body.email !== fixture.email) return closed();
  return worker.fetch(request, { DB, GREENPUT_READER_EMAIL_ENABLED: 'true' }, ctx);
}

export async function tenantRequest(worker, request, { site, account, ctx, leads }, fixture, ownerSecret, failure) {
  if (request.url !== origin + path || !['GET', 'POST'].includes(request.method)) return closed();
  return worker.fetch(request, {
    DB: site, GREENPUT_DB: account, GREENPUT_OWNER_ID: fixture.subject, OWNER_EMAILS: fixture.email,
    OWNER_AUTH_SECRET: ownerSecret, GREENPUT_READER_ENABLED: 'true', GREENPUT_DSAR_MODE: 'reviewed',
    GREENPUT_ACCOUNT_PERMISSIONS_ENABLED: 'true', GREENPUT_READER_EMAIL_ENABLED: 'true',
    LEADS: {
      async fetch(input, options) {
        const call = new Request(input, options);
        const response = await leads(call, fixture);
        if (call.url !== internal + '/reader/withdraw' || !response.ok) return response;
        if (failure === 'lost') missing();
        if (failure === 'revoked') {
          await account.prepare('UPDATE consumer_accounts SET email_verified_at=? WHERE id=? AND email=?')
            .bind(new Date(Date.now() + 1000).toISOString(), fixture.subject, fixture.email).run();
        }
        return response;
      },
    },
  }, ctx);
}

const endpoint = origin + path;
const ownForm = /<form[^>]*aria-label="Stop BoxSized email"[^>]*>[\s\S]*?<\/form>/;
const matches = (body, pattern) => body.match(pattern)?.[1];
const secretPattern = /@example\.com|sub_[a-f0-9]{64}|dsar_[a-f0-9]{16,64}/i;

export async function verifyReaderPrivacy({ tenant, leads, account, signup, create, ownerSecret, run }) {
  const results = {};
  const rows = async (fixture) => (await leads.prepare('SELECT source,status,marketing_outbound FROM leads WHERE email=? ORDER BY source')
    .bind(fixture.email).all()).results;
  const auditCount = async (fixture) => (await leads.prepare(`
    SELECT COUNT(*) AS n FROM compliance_audit_log WHERE event_action='reader_account_unsubscribe'
      AND seller_id='boxsized' AND subject_id=?
  `).bind(fixture.subjectId).first()).n;
  for (const [failure, status] of [['lost', 503], ['revoked', 409]]) {
    const fixture = await create({ account, leads, subject: 'reader-proof-' + failure + '-' + run, ownerSecret });
    const request = (req, mode) => tenant(req, fixture, ownerSecret, mode);
    const signed = () => new Request(endpoint, { headers: { cookie: fixture.ownerCookie } });
    const anon = await request(new Request(endpoint));
    requireCheck(anon.status === 403 && (await auditCount(fixture)) === 0, 'anonymous account check');
    const before = await request(signed());
    requireCheck(before.status === 200 && /withdrawal are unavailable/.test(await before.text()), 'unlinked fixture check');
    await fixture.link();
    await signup(fixture.email, 'boxsized');
    await signup(fixture.email, 'visitnorthwood');
    const initial = await request(signed());
    const form = (await initial.text()).match(ownForm)?.[0];
    const csrf = matches(form ?? '', /name="csrf" value="([^"]+)"/);
    const command = matches(form ?? '', /name="command" value="([^"]+)"/);
    const cookie = initial.headers.get('set-cookie')?.split(';')[0];
    requireCheck(initial.status === 200 && csrf && command && cookie, 'owner withdrawal form');
    const submit = () => new Request(endpoint, {
      method: 'POST', headers: { origin, cookie: fixture.ownerCookie + '; ' + cookie },
      body: new URLSearchParams({ csrf, command }),
    });
    const withdrawal = await request(submit(), failure);
    const message = await withdrawal.text();
    requireCheck(withdrawal.status === status && withdrawal.headers.get('cache-control')?.includes('no-store')
      && /We could not confirm the withdrawal/.test(message) && !secretPattern.test(message), 'ambiguous withdrawal recovery');
    const receipt = await rows(fixture);
    requireCheck(receipt.length === 2 && receipt[0].source === 'boxsized' && receipt[0].status === 'unsubscribed'
      && receipt[1].source === 'visitnorthwood' && receipt[1].status === 'pending'
      && (await auditCount(fixture)) === 1, 'seller scope and one audit entry');
    const current = await request(signed());
    const html = await current.text();
    requireCheck(current.status === 200 && !ownForm.test(html) && !secretPattern.test(html)
      && (failure === 'lost' ? /Unsubscribed/.test(html) : /withdrawal are unavailable/.test(html)), 'fresh account status');
    if (failure === 'lost') await signup(fixture.email, 'boxsized', { confirm: true });
    const retry = await request(submit());
    const after = await rows(fixture);
    requireCheck(retry.status === (failure === 'lost' ? 409 : 403) && (await auditCount(fixture)) === 1
      && after[0]?.status === (failure === 'lost' ? 'confirmed' : 'unsubscribed')
      && after[1]?.status === 'pending', 'stale retry and signup continuity');
    requireCheck(after.every(row => row.marketing_outbound === 'blocked'), 'subscription does not activate outbound delivery');
    results[failure] = { status, retry: retry.status, sellerAudits: 1, otherSeller: 'pending', selectedSeller: after[0].status,
      outboundDelivery: 'blocked' };
  }
  return results;
}
