import { test, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');

test.describe('Express Example', () => {
  test('homepage loads', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/BaseNative/i);
  });

  test('tasks demo loads on /components', async ({ page }) => {
    await page.goto('/components#tasks');
    const app = page.getByRole('article', { name: 'Tasks' });
    await expect(app.getByRole('list', { name: 'Tasks' })).toBeVisible();
    await expect(app.locator('[data-task-summary]')).toHaveText('4 tasks · 2 done · 1 active');
  });

  test('components page loads', async ({ page }) => {
    await page.goto('/components');
    await expect(page.locator('body')).toContainText(/component/i);
  });
});

test.describe('Enterprise Example', () => {
  test('dashboard loads', async ({ page }) => {
    await page.goto('http://localhost:3001/');
    await expect(page.locator('body')).toContainText(/dashboard/i);
  });

  test('users page loads', async ({ page }) => {
    await page.goto('http://localhost:3001/users');
    await expect(page.locator('body')).toContainText(/user/i);
  });

  // The views printed every component as escaped text ("<section ...>"
  // on screen) until component markup was inserted raw.
  for (const path of ['/', '/users', '/users/1', '/users/new']) {
    test(`${path} renders its components as markup, not escaped text`, async ({ page }) => {
      await page.goto(`http://localhost:3001${path}`);
      await expect(page.locator('main')).not.toContainText(/<\/?(section|button|table|span)\b/);
      expect(await page.locator('main [data-variant]').count()).toBeGreaterThan(0);
    });

    // Unstyled controls (index.css carries no component sheets), a 36px
    // sidebar rail and a 240px rail beside the content on a phone.
    test(`${path} fits a 320px phone with 44px targets`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 720 });
      await page.goto(`http://localhost:3001${path}`);
      const trigger = page.locator('[aria-haspopup="listbox"]');
      if (await trigger.count()) await trigger.first().click();
      const report = await page.evaluate(() => {
        const small = [];
        for (const el of document.querySelectorAll(
          'nav a, main a[data-variant], button, input:not([type="hidden"]), [role="option"]',
        )) {
          const box = el.getBoundingClientRect();
          if (box.width && box.height < 44)
            small.push(`${el.outerHTML.slice(0, 50)} ${box.height}`);
        }
        return { overflow: document.documentElement.scrollWidth - innerWidth, small };
      });
      expect(report).toEqual({ overflow: 0, small: [] });
    });
  }

  test('API creates user', async ({ request }) => {
    const response = await request.post('http://localhost:3001/api/users', {
      data: { name: 'Test User', email: 'test@example.com', role: 'Viewer' },
    });
    expect(response.ok()).toBeTruthy();
    const user = await response.json();
    expect(user.name).toBe('Test User');
  });
});

// Demo behaviour that only a browser can prove: a staged dialog
// dismissing. The pre-trinity demo this gate opened (an opener
// button, #demo-dialog-page, a [data-bn="dialog-close"] hook) is
// gone — the catalog specimens stage open in flow now, and the
// dialog component's own behavior dismisses a staged dialog from
// its header close control (specimens.js only mounts it). The gate
// proves that behavior on the dialog page itself.
test.describe('Component demos', () => {
  test('the staged dialog dismisses from its Close button on /components/dialog', async ({
    page,
  }) => {
    await page.goto('/components/dialog');
    await page.getByRole('button', { name: 'Archive this job' }).click();
    const dialog = page.locator('dialog[data-variant="default"]');
    await expect(dialog).toHaveJSProperty('open', true);
    await dialog.locator('header button').click();
    await expect(dialog).toHaveJSProperty('open', false);
  });
});

// A second behaviour gate stood here: the /showcase pager moving the
// current page in place. /showcase was retired in the route
// consolidation (its specimens live on the catalog pages now,
// rendered as static state specimens), so there is no live pager
// left to prove; the gate went with the route.

// The static build has no /api/tasks. The tasks demo on its /components
// page must say so and keep the visitor's tasks in the browser across a
// reload. Served from dist/ here — the dev server on :3000 has the API
// and would pass for the wrong reason.
test.describe('Static /components tasks demo', () => {
  test.skip(!existsSync(join(DIST, 'components', 'index.html')), 'run `pnpm build:pages` first');

  let server;
  let base;

  test.beforeAll(async () => {
    server = createServer((req, res) => {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let file = join(DIST, path);
      if (!extname(file)) file = join(file, 'index.html');
      if (!existsSync(file)) {
        res.writeHead(404);
        res.end();
        return;
      }
      const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
      res.writeHead(200, {
        'content-type': types[extname(file)] || 'application/octet-stream',
        'content-security-policy': readFileSync(join(DIST, '_headers'), 'utf8').match(/Content-Security-Policy: (.+)/)[1],
      });
      res.end(readFileSync(file));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${server.address().port}`;
  });

  test.afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  test.use({ bypassCSP: false });

  test('hydrates the Pages task list in place and keeps edits local', async ({ page }) => {
    const apiRequests = [];
    const versionedScripts = new Map();
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.pathname.startsWith('/api/')) apiRequests.push(url.href);
      if (['/components-tasks.js', '/task-state.js'].includes(url.pathname)) {
        versionedScripts.set(url.pathname, url.searchParams.get('v'));
      }
    });
    let resume;
    const waitForScript = new Promise(resolve => { resume = resolve; });
    await page.route('**/components-tasks.js?*', async route => {
      await waitForScript;
      await route.continue();
    });
    await page.goto(base + '/components/', { waitUntil: 'commit' });
    const app = page.getByRole('article', { name: 'Tasks' });
    const list = app.getByRole('list', { name: 'Tasks' });
    const summary = app.locator('[data-task-summary]');
    const seeded = list.getByRole('listitem').first();
    const add = app.getByRole('button', { name: 'Add task' });
    try {
      await expect(list.getByRole('listitem')).toHaveCount(4);
      await expect(summary).toHaveText('4 tasks · 2 done · 1 active');
      await expect(add).toBeDisabled();
      await seeded.evaluate(row => { row.dataset.ssrIdentity = 'present'; });
    } finally {
      resume();
    }
    await expect(add).toBeEnabled();
    expect(versionedScripts.get('/components-tasks.js')).toMatch(/^[0-9a-f]+$/);
    expect(versionedScripts.get('/task-state.js')).toBe(versionedScripts.get('/components-tasks.js'));
    await expect(seeded).toHaveAttribute('data-ssr-identity', 'present');
    await expect(page.locator('[data-task-guidance]')).toContainText(/not sent to a server/i);
    const appLink = page.getByRole('link', { name: 'App demo', exact: true });
    await appLink.focus();
    await appLink.press('Enter');
    await expect(page).toHaveURL(/#tasks$/);

    const title = 'Review the task list';
    const taskInput = app.getByLabel('New task title');
    await taskInput.fill(title);
    await taskInput.press('Enter');
    const row = list.getByRole('listitem').filter({ hasText: title });
    await expect(row).toBeVisible();
    await expect(summary).toHaveText('5 tasks · 2 done · 2 active');
    await page.reload();
    await expect(row).toBeVisible();

    await app.getByRole('button', { name: 'Active', exact: true }).click();
    await expect(list.getByRole('listitem')).toHaveCount(2);
    await row.getByRole('checkbox', { name: 'Complete ' + title }).press('Space');
    await expect(row).toBeHidden();
    await expect(app.getByRole('button', { name: 'Active', exact: true })).toBeFocused();
    await expect(summary).toHaveText('5 tasks · 3 done · 1 active');
    await app.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(row.getByRole('checkbox')).toBeChecked();
    const removal = row.getByRole('button', { name: 'Remove ' + title });
    await expect(removal.locator('svg use')).toHaveAttribute('href', '#bn-icon-close');
    await removal.click();
    await expect(row).toHaveCount(0);

    await app.getByRole('button', { name: 'Pending', exact: true }).click();
    await app.getByRole('button', { name: 'Remove Client hydration' }).click();
    await expect(app.locator('[data-task-empty]')).toHaveText('No pending tasks. Choose All to see the rest.');
    await app.getByRole('button', { name: 'Reset demo' }).click();
    await expect(app.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(list.getByRole('listitem')).toHaveCount(4);
    await expect(summary).toHaveText('4 tasks · 2 done · 1 active');
    expect(apiRequests).toEqual([]);
  });
});
