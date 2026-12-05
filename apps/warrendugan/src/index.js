import { createSite, createPrivateGate, serviceUpstream } from '@duganlabs/coming-soon';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';

// private.warrendugan.com: owner passkey login in front of the legacy site (Worker warrendugan-www),
// reached through the UPSTREAM service binding. Replaces the Cloudflare Access app.
export default createPrivateGate(createSite(content, brandAssets), {
  domain: content.domain,
  upstream: serviceUpstream('UPSTREAM'),
});
