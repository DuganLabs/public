import { WorkerEntrypoint, WorkflowEntrypoint } from 'cloudflare:workers';
import tenantProduct from './tenant-site-worker.mjs';
import leadsProduct from './leads.mjs';
import { fixtureAccount, fixtureEmail, fixtureKey, signup } from './reader-fixtures.bundle.mjs';
import { leadsRequest, tenantRequest, verifyReaderPrivacy } from './isolated-reader-journey.mjs';

// This module is used exclusively by the private rehearsal Workers. Internal
// service bindings do not use global fetch. Unexpected provider calls fail.
globalThis.fetch = async () => { throw new Error('Reader proof external transport is disabled'); };
const unavailable = () => new Response(null, { status: 404 });
export default { fetch: unavailable };

const valid = fixture => fixture?.email === fixtureEmail(fixture.subject)
  && fixture.email.length > 0 && /^dsar_[a-f0-9]{16,64}$/.test(fixture.requestUid);

export class PrivateReaderLeads extends WorkerEntrypoint {
  run(request, fixture) {
    if (!valid(fixture)) return unavailable();
    return leadsRequest(leadsProduct, request, { DB: this.env.LEADS_DB, ctx: this.ctx }, fixture);
  }
}

export class PrivateReaderTenant extends WorkerEntrypoint {
  run(request, fixture, ownerSecret, failure) {
    if (!valid(fixture) || typeof ownerSecret !== 'string' || !['lost', 'revoked', undefined].includes(failure)) return unavailable();
    return tenantRequest(tenantProduct, request, {
      site: this.env.SITE_DB, account: this.env.ACCOUNT_DB, ctx: this.ctx,
      leads: (call, value) => this.env.READER_LEADS.run(call, value),
    }, fixture, ownerSecret, failure);
  }
}

export class PrivateReaderProof extends WorkflowEntrypoint {
  async run(event, step) {
    const { EXPECTED_RUN, FIXTURE_ACCOUNT, FIXTURE_LEADS, READER_TENANT } = this.env;
    if (event.instanceId !== 'reader-proof-' + EXPECTED_RUN) throw new Error('Unexpected reader proof instance');
    return step.do('Synthetic reader withdrawal and reconciliation', { retries: { limit: 0, delay: '1 second' } }, () => {
      const leads = { DB: FIXTURE_LEADS, DSAR_SIGNING_SECRET: fixtureKey(), CONSENT_ENC_KEY: fixtureKey(),
        BOOKING_LINK_SECRET: fixtureKey() };
      return verifyReaderPrivacy({
        account: FIXTURE_ACCOUNT, leads: FIXTURE_LEADS, ownerSecret: fixtureKey(), run: EXPECTED_RUN,
        create: options => fixtureAccount({ ...options, leads }),
        signup: (email, source, options) => signup(leads, email, source, options),
        tenant: (request, { subject, email, requestUid }, secret, mode) =>
          READER_TENANT.run(request, { subject, email, requestUid }, secret, mode),
      });
    });
  }
}
