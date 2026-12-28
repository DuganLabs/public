import test from 'node:test';
import assert from 'node:assert/strict';
import { registrationRoute } from '../src/registration-routes.js';
import { registrationDb } from '../../../libs/greenput/test/registration-d1.mjs';

const issuer = 'account.greenput.com';
const play = 'play.t4bs.com';
function fixture(t) {
  const portal = registrationDb(t, ['053-tenant-handoffs']);
  const env = {
    GREENPUT_DB: portal.DB, GREENPUT_SESSIONS: portal.SESSIONS, INVITATION_KEY: crypto.randomUUID(),
    LEADS: { fetch: async (url) => new URL(url).pathname === '/invitations/eligible' ? Response.json({eligible: true}) : new Response(null, {status: 404}) },
    GREENPUT_HANDOFF_KEY: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))),
  };
  const store = { getActiveByHostname: hostname => ({ hostname, role: 'public_apex', canonicalOrigin: 'https://' + hostname,
    config: { status: 'published', manifest: { siteId: hostname.split('.')[0] } } }) };
  const run = (host, path, init = {}) => registrationRoute(new Request('https://' + host + path, init), env, { store });
  const post = (host, path, cookie, body) => run(host, path, { method: 'POST', headers: {origin: 'https://' + host, cookie, 'content-type': 'application/json'}, body: JSON.stringify(body) });
  const get = (host, path, cookie) => run(host, path, {headers: {cookie}});
  return {portal, env, run, post, get};
}

test('verified original invitation grants live game access, and audited end-player removes only that grant', async t => {
  const {portal, env, run, post, get} = fixture(t);
  const admin = portal.account('manager');
  portal.assign('t4bs', admin.subject, 'admin');
  const register = (who, action, body) => post(issuer, '/api/registration/t4bs/' + action, who.cookie, body);
  async function enroll(name) {
    const visitor = portal.account(name);
    const review = await register(admin, 'review', {emails: [visitor.email]});
    assert.equal(review.status, 200);
    const {result: [{id}]} = await review.json();
    const approved = await register(admin, 'approve', {id, email: visitor.email});
    assert.equal(approved.status, 200);
    const {result: {token}} = await approved.json();
    assert.equal((await register(visitor, 'accept', {token})).status, 200);
    const auth = await post(issuer, '/api/session/authorize', visitor.cookie, { hostname: play });
    assert.equal(auth.status, 200);
    const {proof} = await auth.json();
    const claimed = await run(play, '/api/session/claim', {method: 'POST', headers: {origin: 'https://' + issuer}, body: new URLSearchParams({proof})});
    assert.equal(claimed.status, 303);
    return {...visitor, id, local: claimed.headers.get('set-cookie').split(';')[0]};
  }
  const first = await enroll('player-one');
  const second = await enroll('player-two');
  const access = who => get(play, '/api/play/access', who.local);
  assert.equal((await access(first)).status, 404); // no enabled play flag
  env.T4BS_PLAY_ENABLED = 'true';
  assert.equal((await get(play, '/api/play/access', first.cookie)).status, 403);
  const firstAccess = await access(first);
  assert.equal(firstAccess.status, 200);
  assert.match(firstAccess.headers.get('cache-control'), /no-store/);
  const {player} = await firstAccess.json();
  assert.equal(player, portal.db.prepare('SELECT claim_id FROM tenant_invitations WHERE id=?').get(first.id).claim_id);
  assert.notEqual((await (await access(second)).json()).player, player);
  assert.equal((await register(first, 'review-player', {email: first.email})).status, 403);
  const reviewed = await register(admin, 'review-player', {email: first.email});
  assert.equal(reviewed.status, 200);
  const {result: {id, confirmation}} = await reviewed.json();
  assert.equal(id, first.id);
  const before = portal.db.prepare('SELECT * FROM tenant_invitations WHERE id=?').get(id);
  const ended = await register(admin, 'end-player', {id, confirmation});
  assert.equal(ended.status, 200);
  const {result: {endedAt}} = await ended.json();
  assert.deepEqual({...portal.db.prepare("SELECT revoked_at, revoked_by FROM tenant_memberships WHERE site_id='t4bs' AND consumer_id=?").get(first.subject)}, {revoked_at: endedAt, revoked_by: admin.subject});
  assert.deepEqual(portal.db.prepare('SELECT * FROM tenant_invitations WHERE id=?').get(id), before);
  assert.equal((await access(first)).status, 403);
  assert.equal((await get(play, '/api/session/current', first.local)).status, 401);
  assert.equal((await access(second)).status, 200);
  assert.equal((await register(admin, 'end-player', {id, confirmation})).status, 409);
});

test('BaseNative invitation screens use CSRF-protected explicit confirmation and one-use destination forms', async t => {
  const {portal, env, run, post, get} = fixture(t);
  env.T4BS_PLAY_ENABLED = 'true';
  const admin = portal.account('manager');
  const member = portal.account('member');
  portal.assign('t4bs',admin.subject,'admin');
  const register = (who, action, body) => post(issuer, '/api/registration/t4bs/'+action, who.cookie, body);
  const {result:[{id}]} = await (await register(admin,'review',{emails:[member.email]})).json();
  const {result:{token}} = await (await register(admin,'approve',{id,email:member.email})).json();
  const join = '/join/t4bs';
  const manage = join+'/invitations';
  const open = async (who,path) => {
    const res = await get(issuer,path,who.cookie);
    assert.equal(res.status,200);
    const html = await res.text();
    assert.match(res.headers.get('cache-control'),/no-store/);
    const csrf = html.match(/name="csrf"[^>]*value="([a-f0-9]{32})"/)?.[1];
    assert.ok(csrf);
    const cookie = who.cookie+'; '+res.headers.get('set-cookie').split(';')[0];
    const submit = (command,fields={},origin='https://'+issuer)=> run(issuer,path,{method:'POST',headers:{origin,cookie},body:new URLSearchParams({command,csrf,...fields})});
    return {html,submit};
  };
  assert.equal((await get(issuer,join,'')).status,401);
  const memberForm = await open(member,join);
  assert.match(memberForm.html,/Invitation code/);
  assert.equal((await memberForm.submit('accept',{code:token},'https://example.com')).status,403);
  const accept = await memberForm.submit('accept',{code:token});
  assert.equal(accept.status,200);
  const active = await accept.text();
  assert.match(active,/Open game/);
  assert.match(active,/View game history/);
  const accountConfirm = await memberForm.submit('account');
  assert.equal(accountConfirm.status,200);
  assert.match(accountConfirm.headers.get('content-security-policy'),/form-action 'self' https:\/\/account\.t4bs\.com/);
  const accountHtml = await accountConfirm.text();
  assert.match(accountHtml,/Continue to account\.t4bs\.com/);
  const accountProof=accountHtml.match(/name="proof"[^>]*value="([A-Za-z0-9_-]{43})"/)?.[1];
  assert.ok(accountProof && !accountHtml.includes(member.email));
  const accountClaim=await run('account.t4bs.com','/api/session/claim',{method:'POST',headers:{origin:'https://'+issuer},body:new URLSearchParams({proof:accountProof})});
  assert.equal(accountClaim.status,303);
  assert.equal(accountClaim.headers.get('location'),'/membership');
  const accountCookie=accountClaim.headers.get('set-cookie').split(';')[0];
  const accountHistory=await get('account.t4bs.com','/membership',accountCookie);
  assert.equal(accountHistory.status,200);
  assert.match(await accountHistory.text(),/Daily results are unavailable/);
  const confirm = await memberForm.submit('play');
  assert.equal(confirm.status,200);
  assert.match(confirm.headers.get('content-security-policy'),/form-action 'self' https:\/\/play\.t4bs\.com/);
  const html = await confirm.text();
  const proof = html.match(/name="proof"[^>]*value="([A-Za-z0-9_-]{43})"/)?.[1];
  assert.ok(proof);
  assert.ok(!html.includes(member.email) && !html.includes(member.token));
  const claim=await run(play,'/api/session/claim',{method:'POST',headers:{origin:'https://'+issuer},body:new URLSearchParams({proof})});
  assert.equal(claim.status,303);
  const cookie=claim.headers.get('set-cookie').split(';')[0];
  assert.equal((await get(play,'/api/play/access',cookie)).status,200);
  const adminForm=await open(admin,manage);
  assert.match(adminForm.html,/Review player access/);
  const reviewed=await adminForm.submit('review-player',{email:member.email});
  assert.equal(reviewed.status,200);
  const review=await reviewed.text();
  assert.match(review,/End T4BS player access\?/);
  assert.ok(!review.includes(member.email));
  const reviewedId=review.match(/name="id"[^>]*value="([^"]+)"/)?.[1];
  const confirmation=review.match(/name="confirmation"[^>]*value="([^"]+)"/)?.[1];
  assert.equal(reviewedId,id);
  assert.ok(confirmation);
  const ended=await adminForm.submit('end-player',{id,confirmation});
  assert.equal(ended.status,200);
  assert.match(await ended.text(),/Player access ended/);
  assert.equal((await get(play,'/api/play/access',cookie)).status,403);
  const owner=await get(play,'/owner/login','');
  assert.equal(owner.status,200);
  assert.match(await owner.text(),/Sign in with passkey/);
  assert.equal((await get(play,'/owner/api/auth/login/options','')).status,405);
});
