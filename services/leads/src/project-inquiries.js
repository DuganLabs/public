// Internal LEADS binding only. The tenant Worker authenticates the primary
// owner on every queue operation. A submission never enters the leads table.
import { PROJECT_INQUIRY as policy, publicProject } from '../../../libs/greenput/src/project-inquiry.js';
import { checkConsentState, subjectIdFor } from './consent-ledger.js';
import { checkInternalDnc } from './opt-out.js';
import { isSuppressed, iso, recordConsentText, seal, sha256, unseal } from './ledger.js';
import { detectSpamSignals } from './spam.js';

const source = 'warrendugan';
const hostname = 'warrendugan.com';
const reply = (body, status = 200) => Response.json(body, {
  status, headers: { 'cache-control': 'private, no-store, no-transform' },
});
const fail = status => reply({ ok: false }, status);
const restricted = async (env, email, subjectId) => {
  if (await isSuppressed(env, email)) return true;
  const dnc = await checkInternalDnc(env, { channel: 'email', email, subjectId });
  if (dnc.status !== 200 || dnc.body.blocked !== false) return true;
  const check = await checkConsentState(env, {
    subjectId, channel: 'email', purpose: policy.purpose, sellerId: source,
  });
  // A missing marketing grant is immaterial. Any actual veto takes priority.
  return check.status !== 200 || (!check.body.allowed && check.body.reason !== 'no_consent');
};

// The release pointer and hostname must still match at the time of the write.
const active = `FROM tenants t
  JOIN tenant_hostnames h ON h.tenant_id=t.id AND h.role='public_apex'
  JOIN tenant_site_configs c ON c.tenant_id=t.id AND c.version=t.marketing_version
  WHERE t.slug='warrendugan' AND t.id=? AND t.coming_soon=0 AND c.version<>t.signup_version
    AND h.hostname='warrendugan.com' AND h.ssl_status='active'
    AND c.status='published' AND c.published_at IS NOT NULL AND c.version=?`;

async function resolveProject(db, input) {
  if (!Number.isSafeInteger(input.version) || typeof input.slug !== 'string') return null;
  const row = await db.prepare('SELECT c.manifest_json,c.manifest_sha256 ' + active)
    .bind(input.tenantId, input.version).first();
  if (!row || row.manifest_sha256 !== await sha256(row.manifest_json)) return null;
  const view = JSON.parse(row.manifest_json);
  return publicProject(view, input.slug) ? row.manifest_sha256 : null;
}

function validInput(b) {
  return b.consent === true && b.consentVersion === policy.version && b.purpose === policy.purpose
    && typeof b.email === 'string' && b.email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)
    && typeof b.question === 'string' && b.question.trim() && b.question.length <= policy.questionLimit
    && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e]/.test(b.question)
    && typeof b.token === 'string' && b.token.length >= 1 && b.token.length <= 2048
    && typeof b.ip === 'string' && /^[0-9a-f.:]{3,64}$/i.test(b.ip)
    && typeof b.csrf === 'string' && /^[0-9a-f]{32}$/.test(b.csrf);
}

async function submit(env, b, digest, verifyTurnstile) {
  if (digest !== b.digest) return fail(409);
  if (!validInput(b)) return fail(422);
  if (!await verifyTurnstile(env, b.token, b.ip, fetch, b.siteKey, { hostname, action: 'project_inquiry' })) {
    return fail(403);
  }
  const now = Date.now();
  const email = b.email.trim().toLowerCase();
  const subject = await subjectIdFor(env, email);
  const held = detectSpamSignals({ email, message: b.question }).spam || await restricted(env, email, subject);
  const ipHash = await sha256(env.IP_SALT + ':inquiry:' + b.ip);
  const [address, question] = await Promise.all([seal(env, email), seal(env, b.question.trim())]);
  if (!address || !question) return fail(503);
  const text = await recordConsentText(env, policy.version, policy.statement, now);
  if (!text) return fail(503);
  const result = await env.DB.prepare(`INSERT INTO project_inquiries
    (source,tenant_id,project_slug,release_version,manifest_sha256,purpose,consent_version,consent_text_hash,
     consent_at,subject_id,email_enc,question_enc,ip_hash,submission_hash,held_at)
    SELECT t.slug,t.id,?,c.version,c.manifest_sha256,?,?,?,?,?,?,?,?,?,?
    ${active} AND c.manifest_sha256=?
      AND (SELECT count(*) FROM project_inquiries WHERE ip_hash=? AND consent_at>=?) < 5
    ON CONFLICT(submission_hash) DO NOTHING`)
    .bind(b.slug, policy.purpose, policy.version, text, iso(now), subject, address, question, ipHash,
      await sha256(b.csrf), held ? iso(now) : null, b.tenantId, b.version, digest, ipHash, iso(now - 600000)).run();
  if (result.meta.changes !== 1) return fail(409);
  return reply({ ok: true }, 201);
}

// Recheck opt-outs before disclosing either field. The question may itself
// contain contact details. A held inquiry is never available for follow-up.
async function visible(env, row) {
  if (!row || row.held_at || row.legal_hold || row.erased_at || row.reviewed_at) return null;
  const email = await unseal(env, row.email_enc);
  if (!email || await subjectIdFor(env, email) !== row.subject_id) throw new Error('Unavailable');
  if (await restricted(env, email, row.subject_id)) return null;
  const question = await unseal(env, row.question_enc);
  if (!question) throw new Error('Unavailable');
  return { id: row.id, slug: row.project_slug, version: row.release_version, at: row.consent_at, email, question };
}

const pending = `FROM project_inquiries WHERE source='warrendugan' AND tenant_id=?
  AND reviewed_at IS NULL AND erased_at IS NULL AND held_at IS NULL AND legal_hold=0`;

async function review(env, b) {
  if (!Number.isSafeInteger(b.id) || b.id < 1) return fail(400);
  const row = await env.DB.prepare('SELECT * ' + pending + ' AND id=?').bind(b.tenantId, b.id).first();
  if (!await visible(env, row)) return fail(409);
  const saved = await env.DB.prepare(`UPDATE project_inquiries SET reviewed_at=?
    WHERE id IN (SELECT id ${pending} AND id=?)`).bind(iso(Date.now()), b.tenantId, b.id).run();
  return saved.meta.changes === 1 ? reply({ ok: true }) : fail(409);
}

export async function projectInquiries(request, env, url, { secretFor, verifyTurnstile }) {
  if (env.WARRENDUGAN_INQUIRIES_ENABLED !== 'true' || url.origin !== 'https://leads.internal'
      || url.search || request.method !== 'POST') return fail(404);
  try {
    const b = await request.json();
    if (!Number.isSafeInteger(b?.tenantId) || b.tenantId < 1 || b.source !== source) return fail(400);
    if (!env.IP_SALT || !env.CONSENT_SUBJECT_SALT || !env.SUPPRESSION_SALT || !await seal(env, source)) return fail(503);
    if (url.pathname === '/project-inquiries/review') return await review(env, b);
    if (url.pathname === '/project-inquiries/queue') {
      if (!Number.isSafeInteger(b.after) || b.after < 0) return fail(400);
      const { results } = await env.DB.prepare('SELECT * ' + pending + ' AND id>? ORDER BY id ASC LIMIT 9')
        .bind(b.tenantId, b.after).all();
      const rows = [];
      for (const row of results.slice(0, 8)) {
        const item = await visible(env, row);
        if (item) rows.push(item);
      }
      return reply({ ok: true, rows, next: results.length > 8 ? results[7].id : null });
    }
    if (!['/project-inquiries/ready', '/project-inquiries/submit'].includes(url.pathname)) return fail(404);
    if (!b.siteKey || !secretFor(env, b.siteKey)) return fail(503);
    const digest = await resolveProject(env.DB, b);
    if (!digest) return fail(409);
    if (url.pathname === '/project-inquiries/ready') {
      await env.DB.prepare('SELECT id FROM project_inquiries LIMIT 1').first();
      return reply({ ok: true, digest });
    }
    return await submit(env, b, digest, verifyTurnstile);
  } catch {
    return fail(503);
  }
}

