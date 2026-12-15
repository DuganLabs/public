import { originUpstream } from '@duganlabs/basenative';
import { createTenant } from '@duganlabs/greenput';
import { mountPmBoard } from '@duganlabs/pm';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';
import pm from '../../pm/pm.generated.js';

// private.basenative.com is the only owner area: hub at /, leads at /leads, login at /login.
// /pm is the product + project board (libs/pm). The BaseNative docs stay behind the same
// passkey login at their own paths (/docs, /components, ...); the docs home is also at /site.
const links = [
  { href: '/docs', icon: 'layers', title: 'BaseNative docs', text: 'Documentation · behind the same login' },
  { href: '/site', icon: 'layers', title: 'Docs site home', text: 'Components, builder and playground' },
];

export default mountPmBoard({
  content,
  brandAssets,
  pm,
  createSite: createTenant,
  links,
  next: originUpstream('https://basenative-docs.pages.dev'),
});
