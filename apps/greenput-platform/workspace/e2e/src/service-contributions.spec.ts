import { expect, test } from '@playwright/test';
import { mockApi, mockUser } from '../fixtures/api-shapes';

test('shared proposals are keyboard reachable and fit narrow Settings panels', async ({
  page,
}) => {
  const service = {
    name: 'Level 2 EV charger install',
    slug: 'ev-charger-install',
    baseVersionId: 'base',
    version: 1,
  };
  await mockApi(page, [
    [
      '/api/workspace',
      {
        data: {
          id: mockUser.data.user.workspaceId,
          name: 'Reed fixture',
          trade: 'electrical',
          address: {},
        },
      },
    ],
    [
      '/api/services/contributions',
      { data: { services: [service], submissions: [] } },
    ],
  ]);
  await page.goto('/settings?tab=services');
  const panel = page.getByTestId('service-proposals');
  await panel.getByRole('button', { name: 'Open service proposals' }).click();
  await panel.getByRole('combobox', { name: 'Proposal type' }).press('Enter');
  await page.getByRole('option', { name: 'Branch' }).click({ timeout: 3000 });
  await panel.getByRole('button', { name: 'Add question' }).click();
  await expect(
    panel.getByLabel('Question for the customer').nth(1),
  ).toBeFocused();
  await panel.getByRole('combobox', { name: 'If yes' }).first().click();
  await page
    .getByRole('option', { name: 'Question 2' })
    .click({ timeout: 3000 });
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(
        panel.getByRole('button', { name: 'Simulate proposal' }),
      ).toBeVisible();
      expect(
        await panel.evaluate((node) => node.scrollWidth - node.clientWidth),
      ).toBeLessThanOrEqual(1);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(1);
    }
  }
  await expect(panel.getByLabel('If yes').first()).toContainText('Question 2');
});

test('shared proposals keep the shared catalog publication confirmation separate', async ({
  page,
}) => {
  const data = {
    serviceReview: true,
    administrator: 'editor@example.com',
    expiresAt: Date.now() + 60000,
    workspaces: [],
    page: 1,
    total: 0,
    perPage: 25,
    metrics: {
      workspaces: 0,
      users: 0,
      leads: 0,
      jobs: 0,
      records: {
        jobValue: null,
        customerPayments: null,
        pendingFees: null,
        paidFees: null,
      },
    },
  };
  const proposal = {
    kind: 'question',
    name: 'Level 2 EV charger install',
    slug: 'ev-charger-install',
    baseVersionId: 'base',
    questions: [
      {
        ask: 'Is a site walk needed?',
        why: 'Check access.',
        yes: 'review',
        no: 'continue',
      },
    ],
  };
  await mockApi(page, [
    ['/api/admin/portal', { data }],
    [
      '/api/admin/service-contributions',
      {
        data: {
          submissions: [
            {
              id: 'fixture',
              revision: 1,
              proposal,
              status: 'approved',
              submittedAt: '2026-12-30',
              fixtures: [{ answers: ['yes'], outcome: 'review' }],
            },
          ],
        },
      },
    ],
  ]);
  await page.goto('/settings?tab=platform');
  await page.getByRole('button', { name: 'Review provider proposals' }).click();
  await page.getByRole('button', { name: 'Publish to shared catalog' }).click();
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const width of [320, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect(
        page.getByRole('button', { name: 'Confirm publish to shared catalog' }),
      ).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        ),
      ).toBeLessThanOrEqual(1);
    }
  }
});
