import test from 'node:test';
import assert from 'node:assert/strict';
import { bnProjectInquiry } from '../src/project-inquiry.js';

const policy = { version:'project-inquiry-v1', questionLimit:800,
  statement:'Only respond to this project inquiry.' };
const form = { action:'/inquiries/sample', title:'Sample project', csrf:'synthetic-token', version:2,
  digest:'synthetic-release', policy, siteKey:'synthetic-check', nonce:'synthetic-nonce' };
test('dedicated project inquiry renders one explicit consent, bound release fields and no marketing form', () => {
  const markup = String(bnProjectInquiry(form));
  assert.match(markup, /<form method="post" action="\/inquiries\/sample" aria-label="Project inquiry">/);
  for (const name of ['csrf','version','digest','consent_version','email','question','consent']) {
    assert.equal([...markup.matchAll(new RegExp('name="'+name+'"','g'))].length, 1, name);
  }
  assert.match(markup, /Only respond to this project inquiry\./);
  assert.match(markup, /No newsletter signup or account is created\. No automatic email is sent\./);
  assert.match(markup, /maxlength="800"/);
  assert.match(markup, /data-action="project_inquiry"/);
  assert.doesNotMatch(markup, /\schecked(?:\s|>)/);
  assert.match(markup, /Submit for review/);
});
