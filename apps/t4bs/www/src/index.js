import { createTenant } from '@duganlabs/greenput';
import { mountPmBoard } from '@duganlabs/pm';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';
import pm from '../../pm/pm.generated.js';

// The T4BS game (Pages project t4bs) owns private.t4bs.com. It has no /login
// route (auth is an in-app modal), so private.t4bs.com/login 404s — that is not
// a regression from the owner-area move. The shared owner hub is mounted at
// /owner, and apex /app 301s there. The board is /owner/pm on that hub.
// Unifying game login with the shared BaseNative session is the next step
// (separate D1 and in-app auth).
const links = [
  { href: '/', icon: 'layers', title: 'T4BS game', text: 'The product · still uses its own in-app login' },
];

export default mountPmBoard({
  content,
  brandAssets,
  pm,
  createSite: createTenant,
  links,
  siteOptions: { ownerMount: '/owner' },
});
