import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildTestDeps,
  createFakeFetch,
  jsonResponse,
  tick,
} from '../../test/helpers.js';
import { renderVerifyEmailRoute } from './verify-email.js';

describe('email verification destinations', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it.each([
    ['consumer', '/portal'],
    ['customer', '/portal'],
    ['user', '/dashboard'],
  ])('continues a verified %s to %s', async (subjectType, destination) => {
    window.history.replaceState(null, '', '/verify-email?token=fixture');
    const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({
        data: { verified: true, subjectType, email: 'test@example.com' },
      }),
    );
    const view = renderVerifyEmailRoute(
      buildTestDeps({ fetch: createFakeFetch().fetch }),
    );
    try {
      const link = view.element.querySelector<HTMLAnchorElement>(
        '[data-testid="verify-email-continue"]',
      );
      expect(link?.hidden).toBe(true);
      await tick();
      expect(request).toHaveBeenCalledExactlyOnceWith(
        expect.stringMatching(/\/api\/auth\/email\/verify\?token=fixture$/),
        { credentials: 'include' },
      );
      expect(link?.hidden).toBe(false);
      expect(link?.getAttribute('href')).toBe(destination);
    } finally {
      view.dispose();
    }
  });
});
