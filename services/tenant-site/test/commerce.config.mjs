// Cross-workspace acceptance only. Resolve the same platform libraries as
// the API tests. No deployed bindings are loaded by this configuration.
import { fileURLToPath } from 'node:url';
import platform from '../../../apps/greenput-platform/workspace/apps/api/vitest.config.ts';

export default {
  test: {
    ...platform.test,
    root: fileURLToPath(new URL('.', import.meta.url)),
    include: ['commercial-journey.spec.mjs', 'site-management.spec.mjs'],
  },
};
