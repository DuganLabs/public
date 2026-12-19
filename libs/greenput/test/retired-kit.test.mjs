// ADR 0008 P6 (duganlabs T62): libs/coming-soon is gone. This replaces its shims test with
// (a) one-implementation checks, so basenative's index and subpaths hand out the same objects, and
// (b) a regression guard that fails if anything tracked mentions the retired kit again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import * as bn from '@duganlabs/basenative';
import * as bnEscape from '@duganlabs/basenative/escape';
import * as bnRender from '@duganlabs/basenative/render';
import * as bnSite from '@duganlabs/basenative/site';
import * as bnGate from '@duganlabs/basenative/auth/gate';
import * as bnWebauthn from '@duganlabs/basenative/auth/webauthn';
import * as gp from '@duganlabs/greenput';
import * as gpTenant from '@duganlabs/greenput/tenant';
import * as gpContent from '@duganlabs/greenput/content';
import * as gpStore from '@duganlabs/greenput/leads-store';
import * as gpConsent from '@duganlabs/greenput/consent';

const repo = fileURLToPath(new URL('../../..', import.meta.url));

test('BaseNative and GreenPut each hand out one implementation across index and subpaths', () => {
  assert.equal(bn.Raw, bnEscape.Raw, 'one Raw class, so html() trusts markup on every path');
  assert.equal(bn.layout, bnRender.layout);
  assert.equal(bn.createSite, bnSite.createSite);
  assert.equal(bn.createPrivateGate, bnGate.createPrivateGate);
  assert.equal(bn.verifyWebAuthnAssertion, bnWebauthn.verifyWebAuthnAssertion);
  assert.equal(gp.createTenant, gpTenant.createTenant);
  assert.equal(gp.validateContent, gpContent.validateContent);
  assert.equal(gp.leadsPasskeyStore, gpStore.leadsPasskeyStore);
  assert.equal(gp.CONSENT_VERSION, gpConsent.CONSENT_VERSION);
});

// Tracked files that may still name the retired kit: protected paths (comment-only, label-gated),
// history (ADR, product.md, boards and briefs), and this guard's own siblings.
// greenput/T698931 (F32): the archived platform workspace is no longer exempt; its dead
// verification scripts that read libs/coming-soon were retired.
const ALLOWED = [
  /(^|\/)wrangler\.[^/]+$/,
  /(^|\/)deploy\.json$/,
  /^libs\/basenative\/src\/auth\//,
  /^docs\/adr\/0008-/,
  /^apps\/[^/]+(\/[^/]+)?\/(pm\/|product\.md$)/,
  /^BOARD\.md$/,
  /^pm\//,
  /^repo-index\/(boards\.md|index\.json)$/,
  /^libs\/greenput\/test\/retired-kit\.test\.mjs$/,
  /^libs\/pm\/test\/onboarding-doc\.test\.mjs$/,
];
const RETIRED = /@duganlabs\/coming-soon|libs\/coming-soon/;

test('nothing tracked names the retired libs/coming-soon kit outside history and protected paths', (t) => {
  const ls = spawnSync('git', ['ls-files', '-z'], { cwd: repo, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (ls.status !== 0) return t.skip('not a git checkout');
  const hits = [];
  for (const f of ls.stdout.split('\0').filter(Boolean)) {
    if (ALLOWED.some((re) => re.test(f)) || !existsSync(join(repo, f))) continue;
    if (RETIRED.test(readFileSync(join(repo, f), 'latin1'))) hits.push(f);
  }
  assert.deepEqual(hits, [], 'repoint these to libs/basenative or libs/greenput');
  assert.equal(existsSync(join(repo, 'libs/coming-soon/package.json')), false, 'libs/coming-soon must stay deleted');
});
