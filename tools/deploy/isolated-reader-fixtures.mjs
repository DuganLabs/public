import { signOwnerSession } from '../../libs/basenative/src/auth/webauthn.js';
import { createDsarRequest, verifyDsarRequest } from '../../services/leads/src/dsar.js';
import { confirmCode, requestDoi } from '../../services/leads/src/doi.js';
import { ledger, recordConsentText, sha256 } from '../../services/leads/src/ledger.js';

const proof = (ok, label) => { if (!ok) throw new Error('Reader fixture: ' + label); };
const randomKey = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
export const fixtureKey = randomKey;
const sources = new Set(['boxsized', 'visitnorthwood']);
const name = /^reader-proof-(lost|revoked)-[0-9]+$/;
export const fixtureEmail = (subject) => name.test(subject) ? subject + '@example.com' : '';

export async function fixtureAccount({ account, leads, subject, ownerSecret }) {
  const email = fixtureEmail(subject);
  proof(email, 'invalid subject');
  const now = Date.now();
  const verified = new Date(now).toISOString();
  const created = await createDsarRequest(leads, {
    requestType: 'access', contact: email, source: 'greenput', intakeChannel: 'web_form',
  }, now);
  proof(created.status === 201 && created.body.verification.dispatched === false, 'unexpected request or delivery');
  const { requestUid, subjectId, clock } = created.body.request;
  const verifiedRequest = await verifyDsarRequest(leads, requestUid, { code: 'fixture' }, now, {
    verifier: { checkCode: async ({ code }) => code === 'fixture' },
  });
  proof(verifiedRequest.status === 200, 'synthetic verification failed');
  const check = await sha256(JSON.stringify([requestUid, subjectId, email]));
  const sql = (text, ...values) => account.prepare(text).bind(...values);
  await sql("INSERT INTO consumer_accounts (id,email,email_verified_at,first_name,last_name) VALUES (?,?,?,'','')",
    subject, email, verified).run();
  const link = () => account.batch([
    sql("INSERT INTO consumer_data_requests (request_uid,consumer_id,verified_at,subject_id,account_check,request_type,received_at) VALUES (?,?,?,?,?,'access',?)",
      requestUid, subject, verified, subjectId, check, clock.receivedAt),
    sql('INSERT INTO consumer_data_subject_links (consumer_id,verified_at,subject_id) VALUES (?,?,?)', subject, verified, subjectId),
    sql("INSERT INTO consumer_data_request_events (id,request_uid,action,actor_id,review_id,occurred_at) VALUES (?,?,'link','fixture-operator','fixture-link',?)",
      crypto.randomUUID(), requestUid, now),
  ]);
  const ownerCookie = 'dl_owner_session=' + await signOwnerSession(email, ownerSecret, now);
  return { subject, email, requestUid, subjectId, ownerCookie, link };
}

export async function signup(env, email, source, { confirm = false } = {}) {
  proof(email === fixtureEmail(email.split('@')[0]) && sources.has(source), 'invalid signup scope');
  const version = 'reader-proof-v1';
  // Place the original fixture before the ordinary resend cooldown.
  const now = Date.now() - (confirm ? 0 : 120_000);
  const textHash = await recordConsentText(env, version, 'Synthetic reader email checkbox.', now);
  const host = source + '.com';
  const request = {
    source, host, email, consentVersion: version,
    doi: { ttlDays: 7, resendMinSeconds: 60, maxSendsPerAddress: 3 },
  };
  const offer = await requestDoi(env, request, null, textHash, now, row =>
    ledger(env, row, 'submit', row.doi_nonce, {
      consentVersion: version, textHash, host, checkbox: 1, turnstile: 'pass',
    }, now));
  const { doi } = await offer.json();
  proof(offer.ok && /^\d{6}$/.test(doi?.code ?? ''), 'no synthetic opt-in challenge');
  if (!confirm) return;
  const confirmed = await confirmCode(env, { source, email, code: doi.code }, null, undefined, now);
  proof(confirmed.ok && (await confirmed.json()).state === 'confirmed', 'synthetic signup confirmation failed');
}
