import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { summarize } from './summary.mjs';
import { presentation } from './presentation.mjs';

test('repeated invocations, distinct consumers, missing observations and ownership are independent',()=>{
  const a = {'layout:a':{owner:'BaseNative'},'layout:b':{owner:'local'},'layout:c':{owner:'local'}};
  const pages = [{calls:{'layout:a':3}},{calls:{'layout:a':1,'layout:b':1}}];
  const domains = [{slug:'first',pages},{slug:'missing',pages:[{status:404}]},{slug:'second',pages:[pages[0]]}];
  const result = summarize({domains,definitions:a,sheets:[]});
  assert.deepEqual(result.totals.layout,{used:2,reused:1,calls:8,canonical:7,covered:3,unobserved:1});
  assert.equal(result.average,1.5);
  assert.equal(result.known,2);
  assert.equal(summarize({domains:[],definitions:a,sheets:[]}).average,null);
  assert.throws(()=>summarize({domains:[...domains,domains[0]],definitions:a,sheets:[]}));
});

test('count explicit presentation once, retain separate duplicate evidence',()=>{
  const paths = ['apps/a/src/x.css','apps/a/src/x.css','libs/basenative/src/x.css',
    'apps/a/test/x.css','apps/a/src/x.spec.js','apps/a/src/x.generated.js','apps/a/src/data.ts'];
  const result = presentation(paths,f=>f.endsWith('.ts')?'return { value: 4 };\nconst n = 1;':
    '/* comment */\n.a {\n display: block;\n color: red;\n}');
  assert.deepEqual(result.totals,{shared:4,bespoke:4,unknown:0,excluded:4});
  assert.equal(result.duplicateGroups,1);
  assert.equal(result.excludedFiles,3);
});

test('source snapshot has real render edges and no page text, credentials or raw markup',()=>{
  const file = process.env.EI_FILE;
  if (!file) throw Error('Pass EI_FILE from the collector');
  const raw = readFileSync(file,'utf8');
  const {snapshot:s} = JSON.parse(raw);
  assert.match(s.source,/^[0-9a-f]{40}$/);
  assert.ok(s.domains.length && s.summary.known === s.domains.length);
  for (const d of s.domains) {
    assert.ok(d.pages.some(p=>p.calls?.['composite:registry/site-header']));
    assert.ok(d.pages.some(p=>p.calls?.['template:kit/login']));
    assert.equal(new Set(d.pages.map(p=>p.id)).size,d.pages.length);
  }
  assert.equal(s.domains.find(d=>d.slug==='t4bs').mount.to,'play.t4bs.com/*');
  const game=s.domains.find(d=>d.slug==='t4bs');
  assert.ok(game.patterns.some(r=>r.pattern==='private.t4bs.com/play/preview' && r.kind.includes('play.t4bs.com/preview')));
  const gameViews=game.pages.filter(p=>p.renderer?.includes('/t4bs/'));
  assert.ok(gameViews.length && gameViews.every(p=>p.id.startsWith('private.t4bs.com/play/') && p.edges[0][0]===p.id));
  assert.ok(gameViews.some(p=>p.id==='private.t4bs.com/play/preview' && p.target==='t4bs'));
  assert.doesNotMatch(raw,/<(?:div|main|script)|@example\.|analyticsToken|turnstileSitekey|manifestJson|OWNER_EMAILS/i);
  assert.ok(s.regressions.every(r=>r.changes.every(c=>Number.isInteger(c.pr) && /^[0-9a-f]{8}$/.test(c.commit))));
  assert.ok(s.domains.some(d=>d.pages.some(p=>p.edges?.some(([from,to])=>
    from==='composite:registry/lead-capture-form' && to==='primitive:kit/bnField'))));
  assert.ok(s.references.some(([from,to])=>from==='primitive:kit/bnField' && to.startsWith('token:kit/')));
  const issue = s.regressions.find(r=>r.id===s.picker.signature);
  assert.ok(issue.testPresent && issue.changes.some(c=>issue.serving.source.startsWith(c.commit)));
  assert.equal(issue.confirmedReturnAfterFix,null);
  assert.deepEqual(s.summary,summarize(s));
});
