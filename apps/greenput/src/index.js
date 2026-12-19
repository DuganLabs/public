import { serviceUpstream } from '@duganlabs/basenative';
import { createTenant } from '@duganlabs/greenput';
import { ADMIN_LINK, adminRoute } from '@duganlabs/greenput/admin';
import { consentLedgerRoute } from '@duganlabs/greenput/consent-ledger';
import { auditLogRoute } from '@duganlabs/greenput/audit-log';
import { dsarRoute } from '@duganlabs/greenput/dsar';
import { complianceRoute } from '@duganlabs/greenput/compliance';
import { preferencesRoute } from '@duganlabs/greenput/preferences';
import { envMailer } from '@duganlabs/greenput/mailer';
import { mailTestRoute } from '@duganlabs/greenput/mailtest';
import { mountPmBoard } from '@duganlabs/pm';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';
import pm from '../pm/pm.generated.js';

// private.greenput.com is the only owner area: hub at /, leads at /leads, login at /login,
// /pm for the board, and /admin for the GreenPut platform admin console (greenput T30 / F6).
// Every other private path reaches the legacy site (Worker greenput-marketing) through UPSTREAM.
const links = [
  ADMIN_LINK,
  { href: '/site', icon: 'layers', title: 'GreenPut marketing site', text: 'Legacy site · behind the same login' },
];

const site = mountPmBoard({
  content,
  brandAssets,
  pm,
  createSite: createTenant,
  links,
  next: serviceUpstream('UPSTREAM'),
});

// POST /_mail/test: the gated one-off test send (libs/greenput/src/mailtest.js). 404 unless MAIL_TEST_TOKEN and MAIL_TEST_ALLOW exist.
export default {
  async fetch(request, env, ctx) {
    const gated = await mailTestRoute(request, env, { mailer: envMailer(env, content.name), siteName: content.name, domain: content.domain });
    if (gated) return gated;
    // greenput T15 / F13: the shared CMP public endpoint POST /api/consent/preferences lives under
    // /api/consent/*, which the owner consent-ledger route answers 404 on the public apex. Let exactly this
    // CMP path reach the tenant (createTenant -> cmpRoutes) on public hosts; the owner ledger API is unchanged.
    const cmpUrl = new URL(request.url);
    const cmpPublic = cmpUrl.pathname === '/api/consent/preferences' && !cmpUrl.hostname.startsWith('private.');
    const consent = cmpPublic ? null : await consentLedgerRoute(request, env, { content });
    if (consent) return consent;
    const audit = await auditLogRoute(request, env, { content });
    if (audit) return audit;
    const dsar = await dsarRoute(request, env, { content });
    if (dsar) return dsar;
    const compliance = await complianceRoute(request, env, { content });
    if (compliance) return compliance;
    const preferences = await preferencesRoute(request, env, { content });
    if (preferences) return preferences;
    const admin = await adminRoute(request, env, { content });
    return admin ?? site.fetch(request, env, ctx);
  },
};
