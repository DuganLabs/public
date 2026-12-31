import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tenantReleaseReceipt } from '../tenant-release-proof.mjs';
const source='a'.repeat(40),sha256='b'.repeat(64);
const artifact={sha256,uncompressedBytes:123};
const routes={publicHosts:32,routeChecks:64,privateRoutePatterns:13};
const product={...artifact,total:66,screenshots:132};
const base={source,run:'123',attempt:'1',expected:sha256,readFingerprint:()=>artifact,
  hosts:()=>routes,journeys:()=>product,summary:()=>({status:'passed',scope:'portfolio-products-offline',...product})};

test('reuse only complete exact Worker host and product receipts for this trusted source and run',()=>{
  assert.deepEqual(tenantReleaseReceipt(base),{schemaVersion:1,scope:'tenant-production-offline',source,run:'123',attempt:'1',
    ...artifact,...routes,total:66,screenshots:132});
  for(const invalid of [
    {expected:'c'.repeat(64)},{readFingerprint:()=>({...artifact,uncompressedBytes:0})},
    {hosts:()=>({...routes,routeChecks:63})},{journeys:()=>({...product,screenshots:131})},
    {summary:()=>({status:'incomplete',scope:'portfolio-products-offline',...product})},
    {summary:()=>({status:'passed',scope:'portfolio-products-offline',...product,sha256:'c'.repeat(64)})},
    {summary:()=>{throw Error('missing receipt');}},{source:'bad'}, {run:'0'},
  ])assert.throws(()=>tenantReleaseReceipt({...base,...invalid}));
  let calls=0;assert.throws(()=>tenantReleaseReceipt({...base,readFingerprint:()=>++calls<3?artifact:{...artifact,uncompressedBytes:124}}),/changed during product/);
});

test('Chromium setup installs missing libraries only, and propagates setup failures', () => {
  const root = new URL('../../../', import.meta.url);
  const workflow = readFileSync(new URL('.github/workflows/ci.yml', root), 'utf8');
  assert.ok(workflow.includes('timeout 5m bash tools/ci/prepare-chromium.sh'));
  assert.ok(workflow.includes('run: bash tools/ci/prepare-chromium.sh'));
  const fixture = `
    pnpm() {
      [[ "$1 $2 $3 $4" == "--dir tools/audit exec playwright" ]] || return 99
      shift 4
      echo "$*"
      case "$*" in
        "install-deps --dry-run chromium") return "$DRY" ;;
        "install-deps chromium") return "$DEPS" ;;
        "install chromium") return "$BROWSER" ;;
        *) return 98 ;;
      esac
    }
    source tools/ci/prepare-chromium.sh`;
  const dry = 'install-deps --dry-run chromium', deps = 'install-deps chromium', browser = 'install chromium';
  for (const [DRY, DEPS, BROWSER, expected, calls] of [
    [0, 0, 0, 0, [dry, browser]], [1, 0, 0, 0, [dry, deps, browser]],
    [1, 7, 0, 7, [dry, deps]], [0, 0, 8, 8, [dry, browser]],
  ]) {
    const result = spawnSync('bash', ['-c', fixture], { cwd: root, encoding: 'utf8',
      env: { ...process.env, DRY, DEPS, BROWSER } });
    assert.equal(result.status, expected, result.stderr);
    assert.deepEqual(result.stdout.trim().split(/\r?\n/), calls);
  }
});

test('production selection gates archive and manual release, leaves public stage and T4BS independent',()=>{
  const workflow=readFileSync(new URL('../../../.github/workflows/ci.yml',import.meta.url),'utf8');
  const proof=workflow.indexOf('- name: Verify exact compiled tenant production journeys');
  const retain=workflow.indexOf('- name: Retain exact tenant production proof separately');
  const dist=workflow.indexOf('- id: dist');
  assert.ok(proof>workflow.indexOf('- id: plan')&&proof<retain&&retain<dist);
  const production=workflow.slice(proof,retain);
  assert.match(production,/github.ref == 'refs\/heads\/main' &&\s+\(contains\(fromJSON\(steps.plan.outputs.production_apps\), 'tenant-site-worker'\)/);
  assert.ok(production.includes("github.event_name == 'push' && steps.plan.outputs.t4bs_review != ''"));
  assert.ok(production.includes("steps.game_companion.outputs.retained != 'true'"));
  assert.ok(production.includes("contains(fromJSON(steps.affected.outputs.deploy_apps), 'tenant-site-worker')"));
  assert.ok(production.includes("contains(fromJSON(steps.plan.outputs.t4bs_review).production_apps, 'tenant-site-worker')"));
  assert.ok(workflow.slice(retain,dist).includes("if: steps.tenant_proof.outcome == 'success'"));
  assert.match(production,/if ! node tools\/deploy\/tenant-release-proof\.mjs; then/);
  assert.match(production,/sha256sum dist\/apps\/tenant-site-worker\/index\.js/);
  assert.match(production,/node --test services\/tenant-site\/test\/tenant-host-matrix\.mjs/);
  assert.match(production,/node services\/tenant-site\/test\/verify-journeys\.mjs/);
  assert.doesNotMatch(production,/secrets\.|CLOUDFLARE_API_TOKEN|deploy\.sh/);
  const stageStart=workflow.indexOf('- id: public_stage_candidate');
  const stage=workflow.slice(stageStart,workflow.indexOf('\n  e2e:',stageStart));
  assert.match(stage,/public-stage-/);
  assert.doesNotMatch(stage,/tenant-product-review|verify-journeys/);
  const manual=workflow.slice(workflow.indexOf('  deploy-production:'));
  assert.ok(manual.indexOf('--check-tenant-receipt')<manual.indexOf('Install Doppler CLI'));
});
