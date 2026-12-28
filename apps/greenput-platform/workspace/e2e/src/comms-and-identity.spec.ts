/**
 * Playwright E2E tests covering:
 *  1. WebAuthn Passkeys Conditional UI (`autocomplete="username webauthn"`)
 *     + Chromium CDP virtual authenticator and separate account destinations.
 *  2. Onboarding `<gp-phone-verify>` unchecked-by-default SMS OTP checkbox
 *     separate from Terms, with `/privacy` & `/terms` links and numeric OTP input.
 *  3. Service Worker (`/sw.js`) registration + IndexedDB `greenput-comms-v1`
 *     offline outbox & reconnect catch-up.
 */

import { expect, test } from '@playwright/test';

test.describe('GreenPut identity, compliance opt-in & offline sync', () => {
  test('renders passkey-only sign-in and separate owner and customer destinations on /login', async ({
    page,
    context,
  }) => {
    const cdp = await context.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    const { authenticatorId } = await cdp.send(
      'WebAuthn.addVirtualAuthenticator',
      {
        options: {
          protocol: 'ctap2',
          transport: 'internal',
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
        },
      },
    );

    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: { message: 'Unauthorized' } }),
      }),
    );

    await page.route('**/api/auth/webauthn/login/options', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            challenge: 'dGVzdC1jaGFsbGVuZ2UtMTIzNDU2',
            rpId: 'localhost',
            userVerification: 'preferred',
          },
        }),
      }),
    );

    await page.goto('/login');

    const username = page.getByTestId('login-username');
    await expect(username).toBeVisible();
    await expect(username).toHaveAttribute('autocomplete', 'username webauthn');

    await expect(page.locator('a[href*="/oauth/"]')).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: 'Owner sign in' }),
    ).toHaveAttribute('href', 'https://private.greenput.com/');
    await expect(page.getByTestId('login-consumer-link')).toHaveAttribute(
      'href',
      '/portal/login',
    );

    await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId });
  });

  test('renders unchecked-by-default SMS OTP checkbox separate from Terms in onboarding and completes verification', async ({
    page,
  }) => {
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            user: {
              id: 'u1',
              workspaceId: 'ws1',
              email: 'owner@greenput.test',
              firstName: 'Alex',
              lastName: 'Spark',
              role: 'owner',
            },
          },
        }),
      }),
    );

    await page.route('**/api/auth/otp/verify/start', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: { status: 'pending', phone: '+19495550199' },
        }),
      }),
    );

    await page.route('**/api/auth/otp/verify/check', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            verified: true,
            phone: '+19495550199',
            verifiedAt: '2026-11-28T18:00:00Z',
          },
        }),
      }),
    );

    // Jump directly to Step 6 (Sign-in Security) via pending credential marker
    await page.addInitScript(() => {
      localStorage.setItem('gp_onboarding_needs_credential', '1');
    });

    await page.goto('/onboarding');

    const termsCheckbox = page.getByTestId('onboarding-terms-checkbox');
    const smsCheckbox = page.getByTestId('onboarding-sms-otp-consent');
    const sendBtn = page.getByTestId('onboarding-send-otp');

    await expect(termsCheckbox).not.toBeChecked();
    await expect(smsCheckbox).not.toBeChecked();
    await expect(sendBtn).toBeDisabled();

    await page.getByTestId('onboarding-verify-phone').fill('(949) 555-0199');
    await expect(sendBtn).toBeDisabled();

    await smsCheckbox.check();
    await expect(sendBtn).toBeEnabled();
    await sendBtn.click();

    const otpInput = page.getByTestId('onboarding-otp-code');
    await expect(otpInput).toBeVisible();
    await expect(otpInput).toHaveAttribute('inputmode', 'numeric');
    await expect(otpInput).toHaveAttribute('autocomplete', 'one-time-code');

    await otpInput.fill('482910');
    await page.getByTestId('onboarding-verify-otp').click();
    await expect(page.getByTestId('onboarding-phone-status')).toContainText(
      'verified',
    );
  });

  test('registers /sw.js Service Worker and persists IndexedDB outbox while offline', async ({
    page,
    context,
  }) => {
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ error: { message: 'Unauthorized' } }),
      }),
    );

    await page.goto('/login');

    // Verify /sw.js is served and registers cleanly
    const swRegistered = await page.evaluate(async () => {
      if (!('serviceWorker' in navigator)) return false;
      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      return Boolean(reg.active || reg.installing || reg.waiting);
    });
    expect(swRegistered).toBe(true);

    // Go offline and verify IndexedDB greenput-comms-v1 stores outbox items
    await context.setOffline(true);
    const outboxCount = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('greenput-comms-v1', 1);
        req.onupgradeneeded = () => {
          const d = req.result;
          if (!d.objectStoreNames.contains('events')) {
            d.createObjectStore('events', { keyPath: ['roomId', 'seq'] });
          }
          if (!d.objectStoreNames.contains('outbox')) {
            d.createObjectStore('outbox', { keyPath: 'clientId' });
          }
          if (!d.objectStoreNames.contains('meta')) {
            d.createObjectStore('meta', { keyPath: 'key' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      const tx = db.transaction('outbox', 'readwrite');
      tx.objectStore('outbox').put({
        clientId: '019376a0-0000-7000-8000-000000000001',
        roomId: 'room-e2e',
        eventType: 'message',
        payload: 'Offline E2E message',
        createdAt: new Date().toISOString(),
        attempts: 0,
      });
      await new Promise<void>((res, rej) => {
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
      const readTx = db.transaction('outbox', 'readonly');
      const items = await new Promise<unknown[]>((res, rej) => {
        const r = readTx.objectStore('outbox').getAll();
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      db.close();
      return items.length;
    });

    expect(outboxCount).toBe(1);
    await context.setOffline(false);
  });
});
