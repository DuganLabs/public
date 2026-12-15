import { serviceUpstream } from '@duganlabs/basenative';
import { createTenant } from '@duganlabs/greenput';
import { envMailer } from '@duganlabs/greenput/mailer';
import { mailTestRoute } from '@duganlabs/greenput/mailtest';
import { mountPmBoard } from '@duganlabs/pm';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';
import pm from '../pm/pm.generated.js';

// private.greenput.com is the only owner area: hub at /, leads at /leads, login at /login.
// /pm is this app's board. Every other private path reaches the legacy site (Worker
// greenput-marketing) through the UPSTREAM service binding. Its home is also at /site.
const links = [{ href: '/site', icon: 'layers', title: 'GreenPut marketing site', text: 'Legacy site · behind the same login' }];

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
    return gated ?? site.fetch(request, env, ctx);
  },
};
