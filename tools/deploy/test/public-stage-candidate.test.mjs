import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
test('dedicated archive follows generic upload and never changes deploy matrix outputs',()=>{
  const workflow=readFileSync(new URL('../../../.github/workflows/ci.yml',import.meta.url),'utf8');
  const candidate=workflow.indexOf('- id: public_stage_candidate');
  assert.ok(candidate>workflow.indexOf('name: dist-${{ github.sha }}'));
  assert.ok(candidate>workflow.indexOf('name: t4bs-review-${{ github.sha }}-${{ github.run_attempt }}'));
  const step=workflow.slice(candidate,workflow.indexOf('  # Browser tests only',candidate));
  assert.match(step,/github.event_name == 'push'.*github.run_attempt == 1.*contains\(fromJSON\(steps.affected.outputs.deploy_apps\), 'tenant-site-worker'\)/);
  assert.match(step,/public-preview.test.mjs/);
  assert.match(step,/steps.public_stage_candidate.outcome == 'success'/);
  assert.doesNotMatch(step,/nx run|--projects=tenant-site-worker/);
  assert.match(step,/name: public-stage-\$\{\{ github.sha \}\}/);
  assert.match(step,/path: dist\/apps\/tenant-site-worker\/index\.js/);
  assert.doesNotMatch(step,/deploy_apps=|staging_apps=|production_apps=|\bwrangler deploy\b/);
});

test('Python verifier extracts the exact dedicated module offline and rejects mismatches',()=>{
  const windows=process.platform==='win32';
  const result=spawnSync(windows?'py':'python3',[...(windows?['-3']:[]),'-I','-B','tools/deploy/test/release-archive-stage.py'],{encoding:'utf8'});
  assert.equal(result.status,0,result.error?.message ?? result.stdout+result.stderr);
});
