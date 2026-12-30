import { test, expect, type Page } from '@playwright/test';

test.use({
  serviceWorkers: 'block',
  bypassCSP: false,
  ...(process.env['PLAYWRIGHT_CHANNEL']
    ? { channel: process.env['PLAYWRIGHT_CHANNEL'] }
    : {}),
});

const room = {
  id: 'layout-room',
  name: 'Synthetic team with a long room name',
  workspaceId: 'layout-workspace',
  createdBy: 'layout-user',
  createdAt: '2026-01-01T00:00:00Z',
};
const user = {
  id: 'layout-user',
  email: 'layout@example.invalid',
  firstName: 'Sample',
  lastName: 'Owner',
  role: 'owner',
  workspaceId: room.workspaceId,
};
const history = Array.from({ length: 14 }, (_, i) => ({
  id: `layout-message-${i}`,
  roomId: room.id,
  senderId: 'layout-peer',
  senderName: 'Sample Peer',
  content: `Synthetic message ${i}: ${'longword'.repeat(14)}`,
  createdAt: '2026-01-01T10:00:00Z',
}));

async function fixture(page: Page, baseURL: string) {
  const origin = new URL(baseURL).origin;
  const unexpected: string[] = [];
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && url.pathname.endsWith('/session')) {
      return route.fulfill({
        status: 402,
        json: {
          error: {
            code: 'PAYMENT_REQUIRED',
            message: 'Private provider detail',
          },
        },
      });
    }
    if (url.origin === origin && url.pathname.startsWith('/api/')) {
      const data = url.pathname.endsWith('/auth/me')
        ? { user }
        : url.pathname.endsWith('/messages')
          ? history
          : url.pathname.endsWith(`/rooms/${room.id}`)
            ? room
            : url.pathname.endsWith('/sync')
              ? { events: [] }
              : null;
      return route.fulfill({
        json: { data, meta: { total: history.length, page: 1, perPage: 50 } },
      });
    }
    if (url.origin !== origin) {
      unexpected.push(url.origin);
      return route.abort();
    }
    return route.continue();
  });
  await page.routeWebSocket('**/*', (ws) => {
    // Intentionally withhold acknowledgement: the real client must expose its
    // pending outbox after sending, without contacting a server.
    ws.onMessage((message) => {
      const frame = JSON.parse(String(message));
      if (frame.type === 'join')
        ws.send(
          JSON.stringify({
            type: 'room-state',
            messages: history,
            participants: [],
          }),
        );
    });
  });
  return unexpected;
}

async function geometry(page: Page) {
  return page.evaluate(() => {
    const rect = (selector: string) =>
      document.querySelector(selector)!.getBoundingClientRect();
    const nav = rect('[data-bn-shell-thumbbar]');
    const composer = rect('[data-bn-chat-input]');
    const status = rect('[data-bn-status-pill]');
    const transport = rect('[data-bn-transport-pill]');
    const hasQueue = transport.width > 0;
    const header = rect('[data-bn-chat-header]');
    const stream = rect('[data-bn-chat-messages]');
    const field = rect('[data-testid="chat-input"]');
    const send = rect('[data-testid="chat-send"]');
    const callPreview = rect('[data-bn-call-area]');
    const startCall = rect('[data-testid="chat-start-call"]');
    const channel = (x: number) => {
      x /= 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    };
    function luminance(value: string) {
      const numbers = value.match(/[\d.]+/g)!.map(Number);
      return (
        0.2126 * channel(numbers[0]) +
        0.7152 * channel(numbers[1]) +
        0.0722 * channel(numbers[2])
      );
    }
    const contrast = (selector: string) => {
      const style = getComputedStyle(document.querySelector(selector)!);
      const a = luminance(style.color),
        b = luminance(style.backgroundColor);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    return {
      header: header.height,
      sameRow: !hasQueue || Math.abs(status.top - transport.top) <= 1,
      noOverflow:
        document.documentElement.scrollWidth <= innerWidth + 1 &&
        transport.right <= innerWidth + 1 &&
        status.right <= innerWidth + 1,
      composerClear:
        composer.bottom <=
          (nav.height ? nav.top : window.visualViewport!.height) + 1 &&
        composer.bottom <= window.visualViewport!.height + 1,
      buttonsFit:
        field.width > 40 &&
        field.right <= send.left + 1 &&
        send.right <= innerWidth + 1,
      streamFits: stream.height >= 0 && stream.bottom <= composer.top + 1,
      idleCallFits:
        callPreview.height === 0 &&
        startCall.height >= 44 &&
        startCall.height <= send.height * 2 &&
        startCall.top >= header.top &&
        startCall.bottom <= header.bottom + 1,
      contrast: Math.min(
        contrast('[data-bn-status-pill]'),
        hasQueue ? contrast('[data-bn-transport-pill]') : Infinity,
      ),
    };
  });
}

test('mobile chat keeps the SVG back link and a keyboard-usable video call error', async ({
  page,
  baseURL,
}) => {
  // eslint-disable-next-line playwright/no-skipped-test
  test.skip(
    !baseURL || !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname),
    'Offline local app only',
  );
  if (!baseURL) throw new Error('Missing local app origin');
  await page.setViewportSize({ width: 390, height: 740 });
  await page.emulateMedia({ colorScheme: 'light' });
  const unexpected = await fixture(page, baseURL);
  await page.goto(`/chat/${room.id}`);
  await expect(page.getByTestId('chat-heading')).toHaveText(room.name);
  const back = page.getByRole('link', { name: 'Back to messages' });
  await expect(back.locator('svg[aria-hidden="true"] use')).toHaveAttribute(
    'href',
    '#bn-icon-back',
  );
  await expect(page.locator('symbol#bn-icon-back')).toHaveCount(1);
  await page.evaluate(() => {
    let permissionsRequested = 0;
    document.body.dataset['mediaRequests'] = '0';
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: async () => {
          document.body.dataset['mediaRequests'] = String(
            ++permissionsRequested,
          );
          throw new Error('Unexpected media request');
        },
      },
    });
  });
  const call = page.getByRole('button', { name: 'Start video call' });
  await call.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('chat-error')).toContainText(
    'A billing issue is blocking video calls.',
  );
  await expect(page.locator('body')).toHaveAttribute(
    'data-media-requests',
    '0',
  );
  await expect(call).toBeFocused();
  await expect(page.getByRole('button', { name: 'Send' })).toBeEnabled();
  expect(unexpected).toEqual([]);
});

for (const width of [320, 390, 768, 1440])
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`populated chat stays usable at ${width} ${colorScheme}`, async ({
      page,
      baseURL,
    }) => {
      // Only a loopback fixture is allowed; never open a deployed app.
      // eslint-disable-next-line playwright/no-skipped-test
      test.skip(
        !baseURL ||
          !['localhost', '127.0.0.1'].includes(new URL(baseURL).hostname),
        'Offline local app only',
      );
      await page.setViewportSize({ width, height: width < 768 ? 740 : 900 });
      await page.emulateMedia({ colorScheme });
      const unexpected = await fixture(page, baseURL!);
      await page.goto(`/chat/${room.id}`);
      await expect(page.getByTestId('chat-heading')).toHaveText(room.name);
      await expect(page.locator('[data-bn-status-pill]')).toHaveText(
        'Live updates',
      );
      await expect(
        page.getByText('Synthetic message 13:', { exact: false }),
      ).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const before = await geometry(page);
      expect(before).toMatchObject({
        sameRow: true,
        noOverflow: true,
        composerClear: true,
        buttonsFit: true,
        streamFits: true,
        idleCallFits: true,
      });
      expect(before.contrast).toBeGreaterThanOrEqual(4.5);
      await page.getByTestId('chat-input').fill('Synthetic queued message');
      await page.getByTestId('chat-input').press('Enter');
      await expect(page.getByTestId('chat-transport-status')).toContainText(
        '1 message queued',
      );
      await expect(
        page.getByText('Synthetic queued message', { exact: true }),
      ).toBeVisible();
      if (width === 390 && colorScheme === 'light') {
        await page.reload();
        const queued = page
          .locator('[data-bn-chat-msg]')
          .filter({ hasText: 'Synthetic queued message' });
        await expect(queued).toBeVisible();
        await expect(queued).toContainText(/Queued|Waiting to retry/);
        await expect(queued).toHaveCount(1);
      }
      const after = await geometry(page);
      expect(after).toMatchObject({
        sameRow: true,
        noOverflow: true,
        composerClear: true,
        buttonsFit: true,
        streamFits: true,
        idleCallFits: true,
      });
      expect(after.contrast).toBeGreaterThanOrEqual(4.5);
      expect(Math.abs(after.header - before.header)).toBeLessThanOrEqual(1);
      // Simulate the layout constraint imposed by mobile browser chrome/keyboard.
      // This is not a physical iOS keyboard test; it checks real viewport resize.
      await page.getByTestId('chat-input').focus();
      const keyboardHeight = { 320: 420, 390: 420, 768: 590, 1440: 590 }[
        width as 320 | 390 | 768 | 1440
      ];
      await page.evaluate((height) => {
        const viewport = window.visualViewport!;
        Object.defineProperty(viewport, 'height', {
          value: height,
          configurable: true,
        });
        viewport.dispatchEvent(new Event('resize'));
      }, keyboardHeight);
      await expect
        .poll(async () => (await geometry(page)).composerClear)
        .toBe(true);
      await page.evaluate(() => {
        Reflect.deleteProperty(window.visualViewport!, 'height');
        window.visualViewport!.dispatchEvent(new Event('resize'));
      });
      await page.setViewportSize({ width, height: keyboardHeight });
      await expect(page.getByTestId('chat-input')).toBeFocused();
      await expect
        .poll(async () => (await geometry(page)).composerClear)
        .toBe(true);
      const keyboard = await geometry(page);
      expect(keyboard).toMatchObject({
        sameRow: true,
        noOverflow: true,
        buttonsFit: true,
        streamFits: true,
        idleCallFits: true,
      });
      console.log(
        `${width} ${colorScheme}: minimum status contrast ${Math.min(before.contrast, after.contrast).toFixed(2)}:1; stable header ${before.header}px`,
      );
      expect(unexpected).toEqual([]);
    });
  }
