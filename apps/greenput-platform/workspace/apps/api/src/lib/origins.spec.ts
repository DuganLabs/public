import { describe, expect, it } from 'vitest';
import { appOrigin, tenantOrigin } from './origins';

describe('appOrigin', () => {
  it('uses only a configured portal for invitations', () => {
    expect(appOrigin({ ENVIRONMENT: 'production' })).toBe(
      'https://app.greenput.com',
    );
    expect(appOrigin({ ENVIRONMENT: 'development' })).toBe(
      'http://localhost:4200',
    );
  });

  it.each(['staging', 'preview', '', 'unknown'])(
    'does not guess an invitation host for %s',
    (environment) => {
      expect(appOrigin({ ENVIRONMENT: environment })).toBeNull();
    },
  );
});

describe('tenantOrigin', () => {
  it('is the slug subdomain on the environment domain', () => {
    expect(tenantOrigin({ ENVIRONMENT: 'production' }, { slug: 'demo' })).toBe(
      'https://demo.greenput.com',
    );
  });

  it.each(['staging', 'preview', 'development', 'unknown'])(
    'blocks tenant and active custom addresses on %s',
    (environment) => {
      const env = { ENVIRONMENT: environment };
      expect(tenantOrigin(env, { slug: 'demo' })).toBeNull();
      expect(
        tenantOrigin(env, {
          slug: 'demo',
          custom_hostname: 'www.demo.example',
          custom_domain_status: 'active',
        }),
      ).toBeNull();
    },
  );

  it('is the custom domain only once it is active', () => {
    expect(
      tenantOrigin(
        { ENVIRONMENT: 'production' },
        {
          slug: 'demo',
          custom_hostname: 'www.demo.example',
          custom_domain_status: 'active',
        },
      ),
    ).toBe('https://www.demo.example');
    expect(
      tenantOrigin(
        { ENVIRONMENT: 'production' },
        {
          slug: 'demo',
          custom_hostname: 'www.demo.example',
          custom_domain_status: 'verifying',
        },
      ),
    ).toBe('https://demo.greenput.com');
  });

  it('is null when the workspace has no slug', () => {
    expect(tenantOrigin({ ENVIRONMENT: 'production' }, { slug: null })).toBe(
      null,
    );
  });
});
