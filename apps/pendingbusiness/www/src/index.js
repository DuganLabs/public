// By path, like apps/duganlabs/private: this app's package deps stay greenput + pm.
import { withOwnerSessionProbe } from '../../../../libs/basenative/src/auth/session-probe.js';
import { createTenant } from '@duganlabs/greenput';
import { mountPmBoard } from '@duganlabs/pm';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';
import pm from '../../pm/pm.generated.js';

// The PendingBusiness app owns private.pendingbusiness.com; the shared owner hub
// is mounted next to it at /owner, and apex /app 301s there. The board is
// /owner/pm on that hub. One sign-in (brief F5): the hub's /owner/login is the
// app's login too. The app (APP binding back to this Worker as OWNER) asks the
// probe below who a dl_owner_session cookie belongs to; its own pb_auth cookie
// and /login page are retired.
const links = [
  { href: '/', icon: 'layers', title: 'PendingBusiness app', text: 'The product · same sign-in' },
];

export default withOwnerSessionProbe(mountPmBoard({
  content,
  brandAssets,
  pm,
  createSite: createTenant,
  links,
  siteOptions: { ownerMount: '/owner' },
}), { domain: content.domain });
