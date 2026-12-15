import { createTenant } from '@duganlabs/greenput';
import { mountPmBoard } from '@duganlabs/pm';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';
import pm from '../pm/pm.generated.js';

// private.warrendugan.com is the only owner area: hub at /, leads at /leads, login at /login.
// /pm is this app's board. Every other private path is the platform's 404: the legacy site Worker
// (warrendugan-private) is no longer forwarded to, so there is no UPSTREAM binding.
export default mountPmBoard({
  content,
  brandAssets,
  pm,
  createSite: createTenant,
});
