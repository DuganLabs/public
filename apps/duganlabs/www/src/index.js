import { createPrivateGate, serviceUpstream } from '@duganlabs/basenative';
import { createTenant } from '@duganlabs/greenput';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';

// private.duganlabs.com is the only owner area: hub at /, leads at /leads, login at /login.
// The legacy site (Worker duganlabs) stays behind the same passkey login at its own paths, and its
// home page is also reachable at /site. Reached through the UPSTREAM service binding.
// /pm on this host is the cross-app portfolio (brief F5). This worker does not mount a
// second single-app board in front of that URL.
const links = [{ href: '/site', icon: 'layers', title: 'DuganLabs blog and legacy site', text: 'Legacy site · behind the same login' }];

export default createPrivateGate(createTenant(content, brandAssets, { links }), {
  domain: content.domain,
  upstream: serviceUpstream('UPSTREAM'),
});
