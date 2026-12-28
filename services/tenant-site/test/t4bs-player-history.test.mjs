import test from 'node:test';
import assert from 'node:assert/strict';
import { historyFixture } from './_t4bs-history.mjs';
const unavailable=/Daily results are unavailable/;
const empty=/Finish a daily puzzle to see your first result/;
async function page(x, cookie){const res=await x.read(cookie);assert.equal(res.status,200);assert.match(res.headers.get('cache-control'),/no-store/);assert.match(res.headers.get('x-robots-tag'),/noindex.*noarchive/);return res.text()}

test('real completed game results are keyed by the original invitation; reads never modify records or expose other players', async t=>{
  const x=await historyFixture(t);const a=await x.enroll('synthetic-player-first-12748'),b=await x.enroll('synthetic-player-peer-57321');
  const changes=()=>[x.game,x.portal.db,x.db.db].map(db=>db.prepare('SELECT total_changes() AS n').get().n);
  const initial=changes();assert.match(await page(x,a.accountCookie),empty);assert.deepEqual(changes(),initial);
  await x.finish(a,'free');assert.match(await page(x,a.accountCookie),empty);
  const result=await x.finish(a);const key='u:gp_'+a.claim;
  const record=x.game.prepare('INSERT INTO daily_results(player_key,day,puzzle_id,outcome,score) VALUES(?,?,1,?,?)');
  for(let i=1;i<=7;i++)record.run(key,'2000-03-0'+i,i===7?'lost':'won',i);
  record.run('a:'+a.claim,'2026-03-08','won',88881);record.run('u:'+a.subject,'2026-03-08','won',88882);record.run('u:gp_'+b.claim,'2026-03-08','lost',88883);
  const before=changes(),html=await page(x,a.accountCookie);assert.match(html,/You solved 6 of your last 7 daily puzzles/);
  assert.match(html,new RegExp('Solved · '+result.daily.score+' points')); assert.match(html,/Busted · 7 points/);
  assert.doesNotMatch(html,/8888[123]|OPEN THE BOX|player_key|puzzle_id|Testing|Mar 1, 2000/);
  for(const value of [a.subject,a.email,a.claim,a.token,b.subject,a.accountCookie,result.sessionId])if(value)assert.ok(!html.includes(value));
  assert.match(await page(x,b.accountCookie),/Busted · 88883 points/);assert.deepEqual(changes(),before);
});

test('history is exact-host/host-session scoped and fail-closed for missing, shared or invalid storage',async t=>{
  const x=await historyFixture(t),a=await x.enroll('first');
  for(const wrong of ['',a.cookie,a.gameCookie])assert.equal((await x.read(wrong)).status,403);
  assert.equal((await x.read(a.accountCookie,'/membership?player=other')).status,404);
  assert.equal((await x.read(a.accountCookie,'/membership','POST')).status,405);
  const head=await x.read(a.accountCookie,'/membership','HEAD');assert.equal(head.status,200);assert.equal(await head.text(),'');
  x.env.ALLOW_PREVIEW_HOST='true';assert.ok((await x.read(a.accountCookie)).status>=400);delete x.env.ALLOW_PREVIEW_HOST;
  const db=x.env.GAME_DB;delete x.env.GAME_DB;assert.match(await page(x,a.accountCookie),unavailable);
  for(const other of [x.env.DB,x.env.GREENPUT_DB]){x.env.GAME_DB=other;assert.match(await page(x,a.accountCookie),unavailable)}
  x.env.GAME_DB={prepare(){throw new Error('private diagnostic')}};const failed=await page(x,a.accountCookie);assert.match(failed,unavailable);assert.doesNotMatch(failed,/private diagnostic/);
  x.env.GAME_DB=db;const key='u:gp_'+a.claim;
  x.game.prepare("INSERT INTO daily_results(player_key,day,puzzle_id,outcome,score) VALUES(?,'2024-02-29',1,'won',1)").run(key);
  const valid=await page(x,a.accountCookie);assert.match(valid,/Feb 29, 2024/);assert.match(valid,/Solved · 1 point/);
  x.game.prepare("UPDATE daily_results SET day='2025-02-29'").run();assert.match(await page(x,a.accountCookie),unavailable);
  x.env.T4BS_PLAY_ENABLED='false';assert.ok((await x.read(a.accountCookie)).status>=400);
});

test('revocation during history read withholds result and subsequent account/play access is denied',async t=>{
  const x=await historyFixture(t),a=await x.enroll('first'),b=await x.enroll('second');await x.finish(a);
  const original=x.env.GAME_DB.prepare;
  x.env.GAME_DB.prepare=sql=>{if(sql.includes('daily_results')) x.portal.db.prepare("UPDATE tenant_memberships SET revoked_at=1,revoked_by='manager' WHERE role='player' AND consumer_id=?").run(a.subject);return original(sql)};
  const html=await page(x,a.accountCookie);assert.match(html,unavailable);assert.doesNotMatch(html,/Solved ·/);
  assert.equal((await x.read(a.accountCookie)).status,403);assert.equal((await x.request(a,'/api/daily')).status,403);assert.equal((await x.read(b.accountCookie)).status,200);
  assert.equal(x.game.prepare('SELECT count(*) n FROM daily_results').get().n,1);
});

test('direct, altered or replacement grants never recover the original recorded history', async t=>{
  const x=await historyFixture(t),a=await x.enroll('synthetic-former-player');await x.finish(a);
  const original=x.env.GAME_DB.prepare;let reads=0;x.env.GAME_DB.prepare=sql=>{if(sql.includes('daily_results')) reads++;return original(sql)};
  for(const sql of ["UPDATE tenant_memberships SET source='assignment' WHERE role='player'","UPDATE tenant_memberships SET source='invitation', granted_at=granted_at+1 WHERE role='player'","UPDATE tenant_memberships SET granted_at=granted_at-1, granted_by='other' WHERE role='player'"]){x.portal.db.exec(sql);assert.match(await page(x,a.accountCookie),unavailable)}
  assert.equal(reads,0);x.portal.db.exec("UPDATE tenant_memberships SET granted_by='manager' WHERE role='player'");
  const reviewed=await x.register(x.admin,'review-player',{email:a.email});assert.equal(reviewed.status,200);
  const {result:{id,confirmation}}=await reviewed.json();assert.equal((await x.register(x.admin,'end-player',{id,confirmation})).status,200);
  const fresh=await x.register(x.admin,'review',{emails:[a.email]});assert.equal(fresh.status,200);const {result:[{id:replacement}]}=await fresh.json();
  const approved=await x.register(x.admin,'approve',{id:replacement,email:a.email});assert.equal(approved.status,200);const {result:{token}}=await approved.json();
  assert.equal((await x.register(a,'accept',{token})).status,409);
  assert.equal((await x.read(a.accountCookie)).status,403);assert.equal((await x.request(a,'/api/daily')).status,403);
  assert.equal(x.game.prepare('SELECT player_key FROM daily_results').get().player_key,'u:gp_'+a.claim);
});
