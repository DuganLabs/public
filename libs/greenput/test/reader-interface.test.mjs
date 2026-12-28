import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, opened } from './_reader-interface.mjs';
import { story } from '../../../services/tenant-site/test/_editorial-collections.mjs';

test('dormant reader HTML is private and rejects stale, foreign and duplicate form evidence',async t=>{
  const x=await setup(t);
  const path='/reader/visitnorthwood/directory/2';
  const old=await opened(x,path);
  assert.match(old.html,/Page|Previous/);assert.match(old.html,/Read on VisitNorthwood/);assert.doesNotMatch(old.html,/member@example\.com/);
  const other=await x.request(path,{}, {identity:{...x.scope.identity,subject:'other'}});assert.equal(other.status,403);
  assert.equal((await old.submit({headers:{origin:'https://example.org'}})).status,403);
  assert.equal((await old.submit({body:{extra:'no'}})).status,400);
  assert.equal((await x.site.article({...story,slug:'branch-6',editing:'branch-6',place:'Corrected area'})).status,303);await x.site.publish();
  assert.equal((await old.submit()).status,409);
  const fresh=await opened(x,path);const saved=await fresh.submit();assert.equal(saved.status,303);
  assert.equal(saved.headers.get('location'),path);
  assert.equal(x.account.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,1);
  const row=x.account.db.prepare('SELECT slug FROM consumer_reader_choices').get();
  assert.equal((await x.site.send('hold',{slug:row.slug},x.site.editor+'/articles')).status,303);await x.site.publish();
  const held=await opened(x,'/reader/saved');assert.match(held.html,/Article unavailable/);
  assert.ok(!held.html.includes('/articles/'+row.slug));
  assert.equal((await x.site.send('rollback',{version:x.published})).status,303);
  assert.match((await opened(x,'/reader/saved')).html,/Read on VisitNorthwood/);
  const remove=await opened(x,'/reader/saved');assert.equal((await remove.submit()).status,303);
  assert.equal(x.account.db.prepare('SELECT count(*) n FROM consumer_reader_choices').get().n,0);
  const email=await x.request('/reader/email');assert.match(await email.text(),/withdrawal are unavailable/);
  x.env.GREENPUT_ACCOUNT_PERMISSIONS_ENABLED='false';assert.equal((await x.request(path)).status,404);
});
