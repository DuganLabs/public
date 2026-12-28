import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { publicStageCandidate } from '../public-stage-candidate.mjs';
const worker='tenant-site-worker';

test('release control-only main builds one public stage candidate without changing deploy selection',()=>{
  assert.deepEqual(publicStageCandidate(['.github/workflows/promote.yml'],[]),{retain:true,build:true});
  assert.deepEqual(publicStageCandidate(['tools/deploy/auto-release.mjs'],['t4bs-game']),{retain:true,build:true});
  assert.deepEqual(publicStageCandidate(['.github/workflows/ci.yml'],[worker]),{retain:true,build:false});
  assert.deepEqual(publicStageCandidate(['services/tenant-site/src/layout.js'],[worker]),{retain:true,build:false});
  assert.deepEqual(publicStageCandidate(['apps/t4bs/private/src/views/play.js'],['t4bs-game']),{retain:false,build:false});
  assert.deepEqual(publicStageCandidate(['docs/greenput/editorial.md'],[]),{retain:false,build:false});
});

test('dedicated archive follows generic upload and never changes deploy matrix outputs',()=>{
  const workflow=readFileSync(new URL('../../../.github/workflows/ci.yml',import.meta.url),'utf8');
  const candidate=workflow.indexOf('- id: public_stage_candidate');
  assert.ok(candidate>workflow.indexOf('name: dist-${{ github.sha }}'));
  assert.ok(candidate>workflow.indexOf('name: t4bs-review-${{ github.sha }}-${{ github.run_attempt }}'));
  const step=workflow.slice(candidate,workflow.indexOf('  # Browser tests only',candidate));
  assert.match(step,/--projects=tenant-site-worker/);
  assert.match(step,/name: public-stage-\$\{\{ github.sha \}\}/);
  assert.match(step,/path: dist\/apps\/tenant-site-worker\/index\.js/);
  assert.doesNotMatch(step,/deploy_apps=|staging_apps=|production_apps=|\bwrangler deploy\b/);
});

test('Python verifier extracts the exact dedicated module offline and rejects mismatches',()=>{
  const windows=process.platform==='win32';
  const result=spawnSync(windows?'py':'python3',[...(windows?['-3']:[]),'-I','-B','tools/deploy/test/release-archive-stage.py'],{encoding:'utf8'});
  assert.equal(result.status,0,result.error?.message ?? result.stdout+result.stderr);
});
