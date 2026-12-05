import { createSite, createPrivateGate, originUpstream } from '@duganlabs/coming-soon';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';

// private.basenative.com is the only owner area: hub at /, leads at /leads, login at /login.
// The BaseNative docs (Cloudflare Pages project basenative-docs) stay behind the same passkey
// login at their own paths (/docs, /components, ...); the docs home is also reachable at /site.
const links = [
  { href: '/docs', icon: 'layers', title: 'BaseNative docs', text: 'Documentation · behind the same login' },
  { href: '/site', icon: 'layers', title: 'Docs site home', text: 'Components, builder and playground' },
];

export default createPrivateGate(createSite(content, brandAssets, { links }), {
  domain: content.domain,
  upstream: originUpstream('https://basenative-docs.pages.dev'),
});
