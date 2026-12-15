// HiPowerInc is the reference GreenPut tenant (ADR 0008 P4): the Worker is
// createTenant from @duganlabs/greenput (BaseNative createSite plus the GreenPut
// lead flow), with the owner pm board mounted beside it at private.<domain>/pm.
import { createTenant } from '@duganlabs/greenput';
import { mountPmBoard } from '@duganlabs/pm';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';
import pm from '../../pm/pm.generated.js';

export default mountPmBoard({ content, brandAssets, pm, createSite: createTenant });
