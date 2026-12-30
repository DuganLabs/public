import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyChanges, parseNameStatus, getPlan } from './e2e-scope.mjs';

const gp = 'apps/greenput-platform/workspace/';
const file = (path, status = 'M') => ({status, path});
const route = (name) => file(gp + 'apps/platform/src/routes/' + name + '/' + name + '.ts');
const marketing = file(gp + 'apps/marketing/src/worker/geo/guides.ts');
const shared = file('libs/basenative/src/components.js');
const full = (v) => { assert.deepEqual(v.e2e, []); assert.equal(v.responsive, 'full'); };

test('ordinary route PR uses exact route and login specs; responsive smoke only', () => {
  assert.deepEqual(classifyChanges([route('inventory'), route('activity'), file('apps/greenput/pm/cards/T1.md')]),
    { e2e:['e2e/src/example.spec.ts','e2e/src/activity.spec.ts','e2e/src/inventory.spec.ts','e2e/src/list-controls.spec.ts'], responsive:'smoke', reason:'Verified ordinary PR scope' });
});
test('mixed marketing and safe views retain full responsive surface and named journey', () => {
  const plan=classifyChanges([marketing,route('reports')]);
  assert.deepEqual(plan.e2e,['e2e/src/example.spec.ts','e2e/src/reports.spec.ts']);
  assert.equal(plan.responsive,'full');
  assert.deepEqual(classifyChanges([marketing]).e2e,['e2e/src/example.spec.ts']);
});
test('unknown, core, security, billing, shared, schema, workflow and selector changes run full', () => {
  for (const v of [shared, route('chat'), route('settings'), route('jobs'), route('customers'), route('leads'),
    file(gp+'apps/platform/src/shell/shell.ts'), file(gp+'apps/api/src/index.ts'), file(gp+'schema.sql'),
    file(gp+'pnpm-lock.yaml'), file('.github/workflows/greenput.yml'),file(gp+'scripts/ci/e2e-scope.mjs'),
    file(gp+'apps/marketing/src/worker/styles.ts'),file(gp+'apps/platform/src/routes/activity/activity-other.ts')]) full(classifyChanges([route('activity'),v]));
});
test('empty, malformed, add/delete/rename, docs-only, arbitrary spec and traversal fail full', () => {
  for(const v of [[],null,[file('docs/readme.md')],[file(route('activity').path,'A')],[file(route('activity').path,'D')],[file(route('activity').path,'R')],[file(gp+'e2e/src/chat.spec.ts')],[file(gp+'../x')],[{status:'M',path:''}]]) full(classifyChanges(v));
});
test('NUL Git records, malformed/rename input and route test changes', () => {
  assert.deepEqual(parseNameStatus('M\0x\0D\0y\0'),[{status:'M',path:'x'},{status:'D',path:'y'}]);
  assert.equal(parseNameStatus('R100\0x\0y\0'),null);
  assert.equal(parseNameStatus('M\0x'),null);
  assert.deepEqual(classifyChanges([file(gp+'e2e/src/activity.spec.ts')]).e2e,['e2e/src/example.spec.ts','e2e/src/activity.spec.ts']);
});
test('main/dispatch full without Git; stale checkout, missing and failed evidence full', () => {
  const noGit=()=>{throw Error('not called')};
  full(getPlan({GITHUB_EVENT_NAME:'push'},noGit));
  full(getPlan({GITHUB_EVENT_NAME:'workflow_dispatch'},noGit));
  full(getPlan({GITHUB_EVENT_NAME:'pull_request'},noGit));
  const base='a'.repeat(40),head='b'.repeat(40),env={GITHUB_EVENT_NAME:'pull_request',PR_BASE_SHA:base,GITHUB_SHA:head};
  full(getPlan(env,()=>base));
  full(getPlan(env,noGit));
  const fake=(args)=>args.includes('HEAD^1')?base:args[0]==='rev-parse'?head:'M\0'+marketing.path+'\0';
  assert.deepEqual(getPlan(env,fake).e2e,['e2e/src/example.spec.ts']);
});
