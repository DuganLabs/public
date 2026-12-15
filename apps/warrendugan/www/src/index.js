import { serviceUpstream } from '@duganlabs/basenative';
import { createTenant } from '@duganlabs/greenput';
import { mountPmBoard } from '@duganlabs/pm';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';
import pm from '../../pm/pm.generated.js';

// private.warrendugan.com is the only owner area: hub at /, leads at /leads, login at /login.
// /pm is this app's board. Every other private path reaches the legacy site (Worker
// warrendugan-private) through the UPSTREAM service binding. Its home is also at /site.
const links = [{ href: '/site', icon: 'layers', title: 'WarrenDugan.com (legacy site)', text: 'Legacy site · behind the same login' }];

export default mountPmBoard({
  content,
  brandAssets,
  pm,
  createSite: createTenant,
  links,
  next: serviceUpstream('UPSTREAM'),
});
