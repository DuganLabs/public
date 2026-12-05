import { createSite, createPrivateGate, serviceUpstream } from '@duganlabs/coming-soon';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';

// private.warrendugan.com is the only owner area: hub at /, leads at /leads, login at /login.
// The legacy site (Worker warrendugan-private, apps/warrendugan-private) stays behind the same passkey login at its own paths, and its
// home page is also reachable at /site. Reached through the UPSTREAM service binding.
const links = [{ href: '/site', icon: 'layers', title: 'WarrenDugan.com (legacy site)', text: 'Legacy site · behind the same login' }];

export default createPrivateGate(createSite(content, brandAssets, { links }), {
  domain: content.domain,
  upstream: serviceUpstream('UPSTREAM'),
});
