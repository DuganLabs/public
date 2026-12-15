import { createTenant } from '@duganlabs/greenput';
import { mountPmBoard } from '@duganlabs/pm';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';
import pm from '../../pm/pm.generated.js';

// private.boxsized.com serves the owner hub and this app's board at /pm.
export default mountPmBoard({ content, brandAssets, pm, createSite: createTenant });
