import test from 'node:test';
import assert from 'node:assert/strict';
import { routedReader } from './_reader-routed.mjs';
import { story } from './_editorial-collections.mjs';
import leads from '../../leads/src/index.js';
import { addInternalDnc } from '../../leads/src/opt-out.js';

test('actual tenant and Leads dispatch keep reader opt-ins off and enforce the existing verified primary-owner path',async t=>{
  const x=await routedReader(t);
  const path='/reader/visitnorthwood/directory/2';
  assert.equal((await x.get(path)).status,404);
  x.env.GREENPUT_READER_ENABLED='true';
  for(const cookie of ['',x.member.cookie,x.player.cookie,await x.signed('other@example.com')]) assert.equal((await x.get(path,cookie)).status,403);
  assert.equal((await x.run('account.t4bs.com'+path,{headers:{cookie:x.owner}})).status,404);
  assert.equal((await x.run('greenput.com'+path,{headers:{cookie:x.owner}})).status,404);
  assert.equal((await x.get(path+'?site=bad')).status,404);
  const page=await x.open(path);assert.match(page.res.headers.get('content-security-policy'),/default-src 'none'/);
  assert.match(page.res.headers.get('cache-control'),/no-store/);assert.match(page.html,/Area [67]/);
  assert.equal((await page.submit({headers:{origin:'https://example.org'}})).status,403);
  const stale=await x.open(path);
  assert.equal((await x.send('article',{...story,slug:'branch-6',editing:'branch-6',place:'Correction'},x.editor+'/articles')).status,303);await x.publish();
  assert.equal((await stale.submit()).status,409);
  const fresh=await x.open(path);assert.equal((await fresh.submit()).status,303);
  assert.equal(x.portal.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,1);
  const row=x.portal.db.prepare('SELECT slug FROM consumer_reader_choices').get();
  assert.equal((await x.send('hold',{slug:row.slug},x.editor+'/articles')).status,303);await x.publish();
  const held=await x.open('/reader/saved');assert.match(held.html,/Article unavailable/);assert.ok(!held.html.includes('/articles/'+row.slug));
  assert.equal((await x.send('rollback',{version:x.first})).status,303);
  assert.match((await x.open('/reader/saved')).html,/Read on VisitNorthwood/);
  assert.equal((await x.get('/reader/email')).status,200);assert.equal(x.reads.length,0);
  const binding=(host='leads.internal')=>leads.fetch(new Request('https://'+host+'/reader/email',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}),x.mail.env,{});
  assert.equal((await binding()).status,404);
  x.mail.env.GREENPUT_READER_EMAIL_ENABLED='true';assert.equal((await binding('example.org')).status,404);
  x.env.GREENPUT_READER_EMAIL_ENABLED='true';
  const unavailable=await x.get('/reader/email');assert.match(await unavailable.text(),/withdrawal are unavailable/);assert.equal(x.reads.length,0);
  await x.mail.subscribe('boxsized');await x.mail.subscribe('visitnorthwood');await x.link();
  const subscriptions=await x.open('/reader/email');assert.match(subscriptions.html,/Stop BoxSized email/);assert.doesNotMatch(subscriptions.html,/@example\.com/);
  assert.equal((await subscriptions.submit()).status,303);
  assert.deepEqual(x.mail.rows(),[{source:'boxsized',status:'unsubscribed'},{source:'visitnorthwood',status:'pending'}]);
  assert.equal(x.portal.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,1);
  const refreshed=await x.open('/reader/email');assert.doesNotMatch(refreshed.html,/Stop BoxSized email/);
  x.portal.db.prepare('UPDATE consumer_accounts SET email_verified_at=NULL WHERE id=?').run(x.member.subject);
  assert.equal((await refreshed.submit()).status,403);
});
test('BoxSized seventh article disappears from the last page, withdrawal survives hold and restoration',async t=>{
  const x=await routedReader(t,{siteId:'boxsized',count:7});x.env.GREENPUT_READER_ENABLED='true';
  const path='/reader/boxsized/2';const page=await x.open(path,'Save');assert.match(page.html,/Weekly roundup/);
  assert.equal((await page.submit()).status,303);
  const saved=x.portal.db.prepare('SELECT slug FROM consumer_reader_choices').get();assert.ok(saved);
  const stale=await x.open(path,'Remove from saved');
  assert.equal((await x.send('hold',{slug:saved.slug},x.editor+'/articles')).status,303);await x.publish();
  const missing=await x.get(path);assert.equal(missing.status,404);assert.match(await missing.text(),/Page unavailable/);
  assert.equal((await stale.submit()).status,409);
  const hidden=await x.open('/reader/saved');assert.match(hidden.html,/Article unavailable/);assert.ok(!hidden.html.includes('/articles/'+saved.slug));
  x.env.GREENPUT_READER_EMAIL_ENABLED='true';x.mail.env.GREENPUT_READER_EMAIL_ENABLED='true';
  await x.mail.subscribe('boxsized');await x.link();
  // Existing public pause and held article do not remove email preferences.
  assert.equal((await x.send('pause')).status,303);
  const prefs=await x.open('/reader/email');assert.match(prefs.html,/Stop BoxSized email/);assert.equal((await prefs.submit()).status,303);
  assert.deepEqual(x.mail.rows(),[{source:'boxsized',status:'unsubscribed'}]);
  assert.equal((await x.send('rollback',{version:x.first})).status,303);
  assert.equal((await x.send('launch')).status,303);
  const restored=await x.open('/reader/saved');assert.match(restored.html,/Read on BoxSized/);
  assert.match(restored.html,new RegExp('/articles/'+saved.slug));
  assert.match((await x.open('/reader/email')).html,/Unsubscribed/);
  assert.equal(x.portal.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,1);
});
test('the actual account route permits explicit public follows and saves for each of the four released publications only',async t=>{
  for(const siteId of ['boxsized','visitnorthwood','warrendugan','warrenmd']) await t.test(siteId,async sub=>{
    const x=await routedReader(sub,{siteId,count:1});x.env.GREENPUT_READER_ENABLED='true';
    const path='/reader/'+siteId;
    const follow=await x.open(path,'Follow');assert.equal((await follow.submit()).status,303);
    const save=await x.open(path,'Save');assert.equal((await save.submit()).status,303);
    assert.equal(x.portal.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,2);
    const visible=await x.open('/reader/saved');assert.match(visible.html,new RegExp('https://'+siteId+'\\.com/articles/branch-0'));
    x.env.TENANT_LAUNCH_SITE='unrelated';
    const withheld=await x.open('/reader/saved');assert.match(withheld.html,/Article unavailable/);assert.ok(!withheld.html.includes('/articles/branch-0'));
    assert.equal(x.portal.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,2);
  });
});
test('VisitNorthwood page-two saved branch rejects both old removal forms after a correction and preserves withdrawal through rollback',async t=>{
  const x=await routedReader(t,{count:7});x.env.GREENPUT_READER_ENABLED='true';
  const directory='/reader/visitnorthwood/directory/2',publication='/reader/visitnorthwood/2';
  const publicDirectory=await x.run('visitnorthwood.com/directory');assert.equal(publicDirectory.status,200);
  const paths=body=>[...new Set([...body.matchAll(/href="(?:https:\/\/visitnorthwood\.com)?\/articles\/(branch-[0-9]+)"/g)].map(m=>m[1]))];
  const publicPaths=paths(await publicDirectory.text());
  const privatePaths=[...paths((await x.open('/reader/visitnorthwood/directory')).html),...paths((await x.open(directory)).html)];
  assert.deepEqual(privatePaths,publicPaths);assert.equal(privatePaths.length,7);
  const save=await x.open(directory,'Save');assert.equal((await save.submit()).status,303);
  const saved=x.portal.db.prepare('SELECT slug FROM consumer_reader_choices').get();assert.equal(saved.slug,'branch-6');
  const oldDirectory=await x.open(directory,'Remove from saved');const oldPublication=await x.open(publication,'Remove from saved');
  assert.equal((await x.send('article',{...story,slug:saved.slug,editing:saved.slug,place:'Corrected area'},x.editor+'/articles')).status,303);
  const corrected=await x.publish();
  assert.equal((await oldDirectory.submit()).status,409);assert.equal((await oldPublication.submit()).status,409);
  assert.equal(x.portal.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,1);
  assert.match((await x.open('/reader/saved')).html,/Corrected area/);
  const remove=await x.open(publication,'Remove from saved');assert.equal((await remove.submit()).status,303);
  assert.equal(x.portal.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,0);
  assert.equal((await (await x.open(directory,'Save')).submit()).status,303);
  const stale=await x.open(directory,'Remove from saved');
  assert.equal((await x.send('hold',{slug:saved.slug},x.editor+'/articles')).status,303);await x.publish();
  const missing=await x.get(directory);assert.equal(missing.status,404);const recovery=await missing.text();
  assert.match(recovery,/Page unavailable/);assert.match(recovery,/href="\/reader\/visitnorthwood\/directory"/);
  assert.equal((await stale.submit()).status,409);
  const held=await x.open('/reader/saved');assert.match(held.html,/Article unavailable/);assert.ok(!held.html.includes('/articles/'+saved.slug));
  x.env.GREENPUT_READER_EMAIL_ENABLED='true';x.mail.env.GREENPUT_READER_EMAIL_ENABLED='true';await x.mail.subscribe('visitnorthwood');await x.link();
  assert.equal((await (await x.open('/reader/email','Stop VisitNorthwood email')).submit()).status,303);
  assert.equal((await x.send('rollback',{version:corrected})).status,303);
  assert.match((await x.open('/reader/saved')).html,/Corrected area/);
  assert.match((await x.open('/reader/email')).html,/Unsubscribed/);
  assert.equal(x.portal.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,1);
});

test('same-headline articles gain distinct visible destinations exactly at scheduled release and retain saved scope after hold',async t=>{
  const release='2096-04-18T10:00';let now=Date.parse(release+'Z')-1;t.mock.method(Date,'now',()=>now);
  const x=await routedReader(t,{siteId:'boxsized',count:1});x.env.GREENPUT_READER_ENABLED='true';
  // Same title, same summary and body deliberately provide no disambiguating text.
  assert.equal((await x.send('article',{slug:'later',title:'Weekly roundup',author:'Example desk',category:'Reviews',summary:'Local sample.',body:'Example text.',source:'https://example.org/story',release},x.editor+'/articles')).status,303);
  const published=await x.publish();const path='/reader/boxsized';
  const linkPaths=body=>[...body.matchAll(/href="https:\/\/boxsized\.com\/articles\/([a-z0-9-]+)"/g)].map(m=>m[1]);
  const before=await x.open(path);assert.deepEqual(linkPaths(before.html),['branch-0']);
  now++;const after=await x.open(path);assert.deepEqual(new Set(linkPaths(after.html)),new Set(['branch-0','later']));
  assert.equal((after.html.match(/Save · Weekly roundup · Local sample\. · Item [12]/g)??[]).length>=2,true);
  assert.equal((await (await x.open(path,'Save')).submit()).status,303);
  assert.equal((await (await x.open(path,'Save')).submit()).status,303);
  assert.equal(x.portal.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,2);
  assert.equal((await x.send('hold',{slug:'later'},x.editor+'/articles')).status,303);await x.publish();
  const held=await x.open('/reader/saved');assert.match(held.html,/Article unavailable/);assert.deepEqual(linkPaths(held.html),['branch-0']);
  assert.equal((await x.send('rollback',{version:published})).status,303);
  const restored=await x.open('/reader/saved');assert.deepEqual(new Set(linkPaths(restored.html)),new Set(['branch-0','later']));
});

test('verified routed email states cover all four publications and fresh opt-in preserves independent delivery block',async t=>{
  const x=await routedReader(t,{count:1});x.env.GREENPUT_READER_ENABLED='true';x.env.GREENPUT_READER_EMAIL_ENABLED='true';x.mail.env.GREENPUT_READER_EMAIL_ENABLED='true';
  const {subjectId}=await x.link();
  const first=await x.mail.subscribe('boxsized'),second=await x.mail.subscribe('visitnorthwood'),third=await x.mail.subscribe('warrendugan');await x.mail.subscribe('warrenmd');
  assert.equal((await x.mail.confirm('boxsized',first,'link')).status,200);assert.equal((await x.mail.confirm('visitnorthwood',second,'code')).status,200);
  const pending=await x.open('/reader/email','Stop WarrenDugan email');assert.match(pending.html,/Email confirmation pending/);
  assert.equal((await x.mail.confirm('warrendugan',third,'link')).status,200);assert.equal((await pending.submit()).status,409);
  const followed=await x.open('/reader/visitnorthwood','Follow');assert.equal((await followed.submit()).status,303);
  assert.equal((await (await x.open('/reader/visitnorthwood','Save')).submit()).status,303);
  const before=x.mail.rows();const prefs=await x.open('/reader/email','Stop VisitNorthwood email');assert.match(prefs.html,/Email signup confirmed/);
  assert.equal((await prefs.submit()).status,303);assert.equal((await prefs.submit()).status,409);
  assert.deepEqual(x.mail.rows(),before.map(row=>row.source==='visitnorthwood'?{...row,status:'unsubscribed'}:row));
  await addInternalDnc(x.mail.env,{email:x.member.email,subjectId,channels:['email'],source:'fixture'});
  x.mail.db.exec("UPDATE leads SET doi_last_sent_at='2020-01-01T00:00:00Z' WHERE source='visitnorthwood'");
  const offer=await x.mail.subscribe('visitnorthwood');assert.ok(offer);assert.equal((await x.mail.confirm('visitnorthwood',offer,'code')).status,200);
  assert.equal((await x.get('/reader/email',x.player.cookie)).status,403);
  const account=await x.open('/reader/email');assert.match(account.html,/Delivery blocked/);assert.doesNotMatch(account.html,/@example\.com/);
  assert.deepEqual(x.mail.rows(),before);assert.equal(x.portal.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,2);
});

test('an unconfirmed withdrawal response preserves the seller receipt and requires a fresh read', async t => {
  for (const [failure, status] of [['lost reply', 503], ['changed verified link', 409]]) {
    await t.test(failure, async t => {
      const x = await routedReader(t, { count: 1 });
      x.env.GREENPUT_READER_ENABLED = 'true';
      x.env.GREENPUT_READER_EMAIL_ENABLED = 'true';
      x.mail.env.GREENPUT_READER_EMAIL_ENABLED = 'true';
      delete x.env.GREENPUT_SESSIONS;
      await x.link();
      await x.mail.subscribe('boxsized');
      await x.mail.subscribe('visitnorthwood');
      const form = await x.open('/reader/email', 'Stop BoxSized email');
      const leadsBinding = x.env.LEADS;
      const count = () => x.mail.db.prepare(`SELECT count(*) n FROM compliance_audit_log
        WHERE event_action='reader_account_unsubscribe' AND seller_id='boxsized'`).get().n;
      let writes = 0;
      x.env.LEADS = { async fetch(input, init) {
        const response = await leadsBinding.fetch(input, init);
        if (new URL(input instanceof Request ? input.url : input).pathname !== '/reader/withdraw') return response;
        assert.equal(response.status, 200);
        writes++;
        if (failure === 'lost reply') throw new Error('synthetic reply lost after commit');
        x.portal.db.prepare('UPDATE consumer_accounts SET email_verified_at=? WHERE id=?')
          .run('2026-01-02T00:00:00Z', x.member.subject);
        return response;
      } };

      const response = await form.submit();
      assert.equal(response.status, status);
      assert.match(response.headers.get('cache-control'), /no-store/);
      const html = await response.text();
      assert.match(html, /We could not confirm the withdrawal/);
      assert.match(html, /href="\/reader\/email"/);
      assert.doesNotMatch(html, /Your change was not applied|@example\.com|sub_[a-f0-9]{64}/);
      assert.deepEqual(x.mail.rows(), [
        { source: 'boxsized', status: 'unsubscribed' }, { source: 'visitnorthwood', status: 'pending' },
      ]);
      assert.equal(count(), 1);

      const current = await x.open('/reader/email');
      assert.match(current.html, failure === 'lost reply' ? /Unsubscribed/ : /withdrawal are unavailable/);
      assert.doesNotMatch(current.html, /Stop BoxSized email/);
      if (failure === 'lost reply') {
        x.mail.db.exec("UPDATE leads SET doi_last_sent_at='2020-01-01T00:00:00Z' WHERE source='boxsized'");
        const replacement = await x.mail.subscribe('boxsized');
        assert.equal((await x.mail.confirm('boxsized', replacement, 'code')).status, 200);
        assert.equal((await form.submit()).status, 409);
        assert.equal(x.mail.rows().find(row => row.source === 'boxsized').status, 'confirmed');
      } else assert.equal((await form.submit()).status, 403);
      assert.equal(writes, 1);
      assert.equal(count(), 1);
    });
  }
});
