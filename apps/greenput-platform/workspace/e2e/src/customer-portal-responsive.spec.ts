import { expect, test } from '@playwright/test';

const provider =
  'VeryLongCustomerProviderNameWithoutAnyBreakingSpacesElectricalAndHVACServices';
const customer = {
  consumer: {
    id: 'fixture-consumer',
    email: 'fixture@example.org',
    firstName: 'FirstnameWithAnExceptionallyLongGivenName',
    lastName: 'LastNameWithAnExceptionallyLongFamilyName',
  },
};
const rooms = [
  {
    id: 'room-one',
    name: 'First sample room',
    providerName: provider,
    createdAt: '2026-01-01',
  },
  {
    id: 'room-two',
    name: 'Second sample room',
    providerName: 'Second sample provider',
    createdAt: '2026-01-01',
  },
];
const longMessage =
  'InspectionReferenceWithoutAnyBreakingSpaces012345678901234567890123456789';
const rows = [
  {
    id: 'sample',
    title: 'VeryLongProjectTitleWithoutSpacesReplacementServiceAndInspection',
    providerName: provider,
    status: 'scheduled',
    total: 12345.67,
    scheduled_start: '2026-04-01T09:00:00Z',
    scheduled_end: '2026-04-01T17:00:00Z',
    valid_until: '2026-04-30',
    sent_at: '2026-04-01T09:00:00Z',
    invoiced_at: '2026-04-01T09:00:00Z',
    paid_at: '2026-04-02T09:00:00Z',
  },
];

test.use({ serviceWorkers: 'block', hasTouch: true });

for (const width of [320, 390, 768, 1440])
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`customer portal: populated content fits and room selection retains focus at ${width} ${colorScheme}`, async ({
      page,
      context,
      baseURL,
    }) => {
      // This is a local artifact/serve test only. Never navigate to a remote app.
      const origin = new URL(baseURL ?? 'http://localhost:4200');
      test.skip(
        !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname),
        'local customer fixture only',
      );
      await page.setViewportSize({ width, height: 880 });
      await page.emulateMedia({ colorScheme });
      await context.routeWebSocket('**/*', (socket) => socket.close());
      await context.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.pathname.startsWith('/api/')) {
          if (url.pathname === '/api/auth/me')
            return route.fulfill({
              status: 401,
              json: { error: { message: 'Unauthorized' } },
            });
          if (route.request().method() !== 'GET')
            return route.fulfill({
              status: 405,
              json: { error: 'Synthetic read only' },
            });
          if (url.pathname === '/api/portal/comms/sync') {
            const roomId = url.searchParams.get('roomId') ?? 'room-one';
            const events = [
              {
                id: `${roomId}-provider`,
                roomId,
                seq: 1,
                clientId: `${roomId}-fixture-1`,
                senderId: 'provider:fixture',
                senderName: provider,
                eventType: 'message',
                payload: longMessage,
                createdAt: '2026-01-01T00:00:00Z',
              },
              {
                id: `${roomId}-customer`,
                roomId,
                seq: 2,
                clientId: `${roomId}-fixture-2`,
                senderId: 'consumer:fixture-consumer',
                senderName: 'Fixture customer',
                eventType: 'message',
                payload: 'Synthetic reply',
                createdAt: '2026-01-01T00:01:00Z',
              },
            ];
            return route.fulfill({
              status: 200,
              json: { data: { events, latestSeq: 2 } },
              headers: {
                'access-control-allow-origin': origin.origin,
                'access-control-allow-credentials': 'true',
              },
            });
          }
          const data =
            url.pathname === '/api/portal/me'
              ? customer
              : url.pathname === '/api/portal/rooms'
                ? rooms
                : [
                      '/api/portal/jobs',
                      '/api/portal/estimates',
                      '/api/portal/invoices',
                    ].includes(url.pathname)
                  ? rows.map((row) => ({
                      ...row,
                      status: url.pathname.endsWith('/invoices')
                        ? 'paid'
                        : url.pathname.endsWith('/estimates')
                          ? 'sent'
                          : row.status,
                    }))
                  : [];
          return route.fulfill({
            status: 200,
            json: { data },
            headers: {
              'access-control-allow-origin': origin.origin,
              'access-control-allow-credentials': 'true',
            },
          });
        }
        if (url.origin !== origin.origin) return route.abort();
        return route.continue();
      });
      await page.goto('/portal');
      const first = page.getByTestId('portal-room-room-one'),
        second = page.getByTestId('portal-room-room-two');
      await expect(first).toHaveAttribute('aria-current', 'true');
      await expect(page.getByTestId('portal-messages')).toContainText(
        longMessage,
      );
      await expect(page.getByTestId('portal-messages')).toContainText(
        'Synthetic reply',
      );
      await expect(page.getByTestId('portal-jobs-list')).toContainText(
        'VeryLongProjectTitle',
      );
      await expect(page.getByTestId('portal-estimates-list')).toContainText(
        '$12,345.67',
      );
      await expect(page.getByTestId('portal-invoices-list')).toContainText(
        'Paid',
      );
      await expect(page.getByTestId('portal-jobs-list')).toContainText(
        'Appointment:',
      );
      await expect(
        page.getByTestId('portal-jobs-list').locator('time').first(),
      ).toHaveAttribute('datetime', '2026-04-01T09:00:00Z');
      await expect(page.getByTestId('portal-estimates-list')).toContainText(
        'Valid until: Apr 30, 2026',
      );
      await expect(page.getByTestId('portal-invoices-list')).toContainText(
        'Invoiced:',
      );
      await expect(page.getByTestId('portal-invoices-list')).toContainText(
        'Paid:',
      );
      const geometry = await page.evaluate(() => {
        const card = document.querySelector(
          '[aria-label="Messages with your provider"]',
        )!;
        const input = document.querySelector(
          '[data-testid="portal-chat-input"]',
        )!;
        const send = document.querySelector(
          '[data-testid="portal-chat-send"]',
        )!;
        const box = card.getBoundingClientRect();
        const inputBox = input.getBoundingClientRect(),
          sendBox = send.getBoundingClientRect();
        return {
          root: document.documentElement.scrollWidth,
          card: card.clientWidth,
          content: card.scrollWidth,
          inputW: inputBox.width,
          inputLeft: inputBox.left,
          sendRight: sendBox.right,
          cardLeft: box.left,
          cardRight: box.right,
          sendHeight: sendBox.height,
        };
      });
      expect(geometry.root).toBeLessThanOrEqual(width);
      expect(geometry.content).toBeLessThanOrEqual(geometry.card + 1);
      expect(geometry.inputW).toBeGreaterThan(60);
      expect(geometry.inputLeft).toBeGreaterThanOrEqual(geometry.cardLeft);
      expect(geometry.sendRight).toBeLessThanOrEqual(geometry.cardRight);
      expect(geometry.sendHeight).toBeGreaterThanOrEqual(44);
      await second.focus();
      await page.keyboard.press('Enter');
      await expect(second).toBeFocused();
      await expect(second).toHaveAttribute('aria-current', 'true');
      await expect(first).toHaveAttribute('aria-current', 'false');
      await expect(page.getByTestId('portal-chat-heading')).toContainText(
        'Second sample provider',
      );
      const focus = await second.evaluate((el) => {
        const css = getComputedStyle(el);
        const luminance = (value: string) => {
          const colors =
            value
              .match(/[\d.]+/g)
              ?.slice(0, 3)
              .map(Number) ?? [];
          const [r, g, b] = colors
            .map((x) => x / 255)
            .map((x) =>
              x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4,
            );
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const ratio = (a: string, b: string) => {
          const x = luminance(a),
            y = luminance(b);
          return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
        };
        return {
          visible: el.matches(':focus-visible'),
          outline: parseFloat(css.outlineWidth),
          text: ratio(css.color, css.backgroundColor),
          ring: ratio(css.outlineColor, css.backgroundColor),
        };
      });
      expect(focus.visible).toBeTruthy();
      expect(focus.outline).toBeGreaterThanOrEqual(2);
      expect(focus.text).toBeGreaterThanOrEqual(4.5);
      expect(focus.ring).toBeGreaterThanOrEqual(3);
      await first.tap();
      await expect(first).toHaveAttribute('aria-current', 'true');
      await expect(page.getByTestId('portal-chat-heading')).toContainText(
        provider,
      );
    });
  }
