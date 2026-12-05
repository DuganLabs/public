import { createSite, createPrivateGate, originUpstream } from '@duganlabs/coming-soon';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';

// private.basenative.com: owner passkey login in front of the BaseNative docs
// (Cloudflare Pages project basenative-docs). Replaces the Cloudflare Access app.
export default createPrivateGate(createSite(content, brandAssets), {
  domain: content.domain,
  upstream: originUpstream('https://basenative-docs.pages.dev'),
});
