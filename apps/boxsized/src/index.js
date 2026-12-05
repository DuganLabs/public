import { createSite } from '@duganlabs/coming-soon';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';

export default createSite(content, brandAssets);
