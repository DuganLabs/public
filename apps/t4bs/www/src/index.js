// By path, like apps/pendingbusiness/www: this app's package deps stay greenput + pm.
import { withOwnerSessionProbe } from '../../../../libs/basenative/src/auth/session-probe.js';
import { createTenant } from '@duganlabs/greenput';
import { mountPmBoard } from '@duganlabs/pm';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';
import pm from '../../pm/pm.generated.js';
import { withGamePasskeys } from './game-passkeys.js';

// The T4BS game (Pages project t4bs) owns private.t4bs.com; the shared owner hub is
// mounted next to it at /owner, and apex /app 301s there. The board is /owner/pm.
// One sign-in (t4bs/T7, brief pendingbusiness/F5): the hub's /owner/login is the game's
// login too. The hub offers the game's own passkeys from tabs-db (GAME_DB, see
// ./game-passkeys.js), and the game (OWNER service binding back to this Worker) asks the
// probe below who a dl_owner_session cookie belongs to. The game's auth modal, its
// /api/auth/login-* routes and its own session cookie are retired; private.t4bs.com/login
// 301s to /owner/login.
const links = [
  { href: '/', icon: 'layers', title: 'T4BS game', text: 'The product · same sign-in' },
];

export default withOwnerSessionProbe(withGamePasskeys(mountPmBoard({
  content,
  brandAssets,
  pm,
  createSite: createTenant,
  links,
  siteOptions: { ownerMount: '/owner' },
})), { domain: content.domain });
