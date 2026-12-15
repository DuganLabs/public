import { createTenant } from '@duganlabs/greenput';
import { mountPmBoard } from '@duganlabs/pm';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';
import pm from '../../pm/pm.generated.js';

// The PendingBusiness app owns private.pendingbusiness.com (its own login and
// cookie). The shared owner hub is mounted next to it at /owner, and apex /app
// 301s there. The board is /owner/pm on that hub. Unifying the app login with
// the shared BaseNative session is the next step: not done here because the
// app has its own D1, cookie, and /login.
const links = [
  { href: '/', icon: 'layers', title: 'PendingBusiness app', text: 'The product · still uses its own login' },
];

export default mountPmBoard({
  content,
  brandAssets,
  pm,
  createSite: createTenant,
  links,
  siteOptions: { ownerMount: '/owner' },
});
