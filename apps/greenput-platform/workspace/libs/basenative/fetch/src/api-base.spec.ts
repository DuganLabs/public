import { describe, it, expect } from 'vitest';
import { resolveGreenPutApiBase } from './api-base.js';

describe('resolveGreenPutApiBase', () => {
  it('returns the production API host for app.greenput.com', () => {
    expect(resolveGreenPutApiBase({ hostname: 'app.greenput.com' })).toBe(
      'https://api.greenput.com',
    );
  });

  it('returns the production API host for any *.greenput.com subdomain', () => {
    expect(resolveGreenPutApiBase({ hostname: 'admin.greenput.com' })).toBe(
      'https://api.greenput.com',
    );
  });

  it('returns the staging API host for *.greenput.site', () => {
    expect(resolveGreenPutApiBase({ hostname: 'pr-42.greenput.site' })).toBe(
      'https://api.greenput.site',
    );
  });

  it('maps only the exact staging Pages project to the stage Worker', () => {
    expect(
      resolveGreenPutApiBase({ hostname: 'greenput-app-staging.pages.dev' }),
    ).toBe('https://greenput-api-staging.greenput.workers.dev');
  });

  it('preserves the two known production Pages origins', () => {
    for (const hostname of [
      'greenput-app.pages.dev',
      'greenput-admin.pages.dev',
    ]) {
      expect(resolveGreenPutApiBase({ hostname })).toBe(
        'https://greenput-api.greenput.workers.dev',
      );
    }
  });

  it('never sends an unknown Pages deployment or branch alias to production', () => {
    for (const hostname of [
      'demo-pr-1.pages.dev',
      'preview.greenput-app.pages.dev',
      'preview.greenput-admin.pages.dev',
      'preview.greenput-app-staging.pages.dev',
      'greenput-admin-staging.pages.dev',
      'greenput-app-staging.pages.dev.example.org',
    ]) {
      expect(resolveGreenPutApiBase({ hostname })).toBe('');
    }
  });

  it('returns empty string for localhost', () => {
    expect(resolveGreenPutApiBase({ hostname: 'localhost' })).toBe('');
  });

  it('returns empty string for blank hostname', () => {
    expect(resolveGreenPutApiBase({ hostname: '' })).toBe('');
  });

  it('reads window.location.hostname when no override is given', () => {
    expect(resolveGreenPutApiBase()).toBe('');
  });
});
