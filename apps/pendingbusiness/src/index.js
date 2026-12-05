import { createSite } from '@duganlabs/coming-soon';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';

// private.pendingbusiness.com is a separate real app with its own login, so this Worker keeps the
// owner hub on the apex /app until that app and the leads hub are merged.
export default createSite(content, brandAssets, { apexOwner: true });
