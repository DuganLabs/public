import { test, expect } from '@playwright/test';

// Measure from a visible trigger well below the top, before Playwright can
// scroll a misplaced dialog (or the trigger on return) back into view.
async function context(page, path, name) {
  await page.goto('/components/' + path + '/');
  await page.locator('html[data-bn-specimens-mounted]').waitFor();
  await page.evaluate(() => document.fonts.ready);
  const trigger = page.getByRole('button', { name, exact: true });
  const start = await trigger.evaluate((button) => {
    button.scrollIntoView({ block: 'center', behavior: 'instant' });
    return window.scrollY;
  });
  expect(start).toBeGreaterThan(100);
  async function checkScroll() {
    const y = await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(window.scrollY))),
        ),
    );
    expect(Math.abs(y - start)).toBeLessThanOrEqual(1);
  }
  async function returned() {
    await expect(page.locator('dialog:modal')).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toBeInViewport();
    await checkScroll();
  }
  return { trigger, checkScroll, returned };
}

for (const [width, height] of [
  [410, 844],
  [1440, 900],
]) {
  test.describe('Modal previews at ' + width + 'px', () => {
    test.use({ viewport: { width, height }, bypassCSP: false });

    for (const name of ['Archive this job', 'Delete this lead']) {
      test(name + ' preserves context on pointer and keyboard dismissal', async ({ page }) => {
        const { trigger, checkScroll, returned } = await context(page, 'dialog', name);
        const dialog = page.getByRole('dialog', { name: name + '?', exact: true });
        const cancel = dialog.getByRole('button', { name: 'Cancel' });
        const close = dialog.getByRole('button', { name: 'Close' });
        async function opened() {
          await expect(dialog).toBeVisible();
          await expect(dialog).toHaveJSProperty('open', true);
          await expect(page.locator('dialog:modal')).toHaveCount(1);
          await expect(close).toBeFocused();
          await checkScroll();
        }

        await trigger.click();
        await opened();
        await cancel.click();
        await returned();

        await page.keyboard.press('Enter');
        await opened();
        await page.keyboard.press('Tab');
        await expect(cancel).toBeFocused();
        await page.keyboard.press('Space');
        await returned();

        await page.keyboard.press('Space');
        await opened();
        await page.keyboard.press('Escape');
        await returned();

        await trigger.click();
        await opened();
        await close.click();
        await returned();

        await trigger.click();
        await opened();
        const box = await dialog.boundingBox();
        const x = box.x + box.width / 2;
        await page.mouse.click(x, box.y + 8); // Inside the top padding.
        await expect(dialog).toBeVisible();
        await page.mouse.click(x, box.y / 2); // Outside, on the backdrop.
        await returned();
      });
    }

    for (const [path, name] of [
      ['drawer', 'Open lead detail'],
      ['command-palette', 'Open command palette'],
    ]) {
      test(path + ' keeps the same scroll position and invoker', async ({ page }) => {
        const { trigger, checkScroll, returned } = await context(page, path, name);
        await trigger.click();
        await expect(page.locator('dialog:modal')).toBeInViewport();
        await checkScroll();
        await page.keyboard.press('Escape');
        await returned();
      });
    }
  });
}

test('the home gallery keeps its open dialog in the page flow', async ({ page }) => {
  await page.goto('/');
  await page.locator('html[data-bn-specimens-mounted]').waitFor();
  const preview = page.locator('#home-dialog');
  await expect(preview).toBeVisible();
  await expect(preview).toHaveCSS('position', 'static');
  await expect(page.locator('dialog:modal')).toHaveCount(0);
});
