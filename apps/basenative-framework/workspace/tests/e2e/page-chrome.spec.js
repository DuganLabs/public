import { test, expect } from '@playwright/test';

// One page chrome on every page (Warren, 2026-11-01 3:51 PM): the
// sticky "On this page" subnav, one search/filter, one card surface.
// Docs moves the same subnav beside the reading column at wide sizes.

const PAGES = ['/', '/compare', '/components', '/docs', '/ai', '/playground', '/builder'];
const SEARCH_PAGES = ['/', '/compare', '/components', '/docs', '/ai'];
const WIDTHS = [375, 768, 1440];
const NAV = "aside[data-variant='subnav'][aria-label='On this page']";

for (const width of WIDTHS) {
  for (const path of PAGES) {
    test(`${path} @${width}: the page nav stays pinned after scrolling`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(path);
      const nav = page.locator(NAV);
      await expect(nav).toHaveCount(1);
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 2));
      await page.waitForTimeout(150);
      const box = await nav.evaluate((n) => {
        const r = n.getBoundingClientRect();
        const links = [...n.querySelectorAll('nav li:not([hidden]) a')].map((link) =>
          link.getBoundingClientRect(),
        );
        const hero = document.querySelector('main > figure');
        return {
          top: r.top,
          left: r.left,
          right: r.right,
          rows: new Set(links.map((link) => Math.round(link.top))).size,
          starts: new Set(links.map((link) => Math.round(link.left))).size,
          links: links.length,
          headerBottom:
            document.querySelector('[data-reference-header]')?.getBoundingClientRect().bottom ?? 0,
          readingRight: hero?.getBoundingClientRect().right ?? 0,
        };
      });
      const stickyOrigin = path === '/docs' ? box.headerBottom : 0;
      expect(box.top, 'the subnav clears the sticky header').toBeGreaterThanOrEqual(
        stickyOrigin - 1,
      );
      expect(box.top).toBeLessThanOrEqual(stickyOrigin + 16);
      if (path === '/docs' && width >= 1184) {
        expect(box.left).toBeGreaterThan(box.readingRight);
        expect(box.right).toBeLessThanOrEqual(width);
        expect(box.links).toBeGreaterThan(3);
        expect(box.rows).toBe(box.links);
        expect(box.starts, 'the links align on a vertical column').toBe(1);
      } else {
        expect(box.rows, 'the links sit in one scrolling row').toBe(1);
      }
      // Every link is a 44px target.
      const short = await nav
        .locator('nav a')
        .evaluateAll(
          (as) => as.filter((a) => a.offsetParent && a.getBoundingClientRect().height < 44).length,
        );
      expect(short).toBe(0);
    });
  }
}

test('the current link is scrolled into the row, never off its edge', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/compare');
  await page.locator('#try').scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
  const fit = await page.locator(NAV).evaluate((n) => {
    const ul = n.querySelector('nav ul');
    const cur = n.querySelector('[aria-current]');
    const u = ul.getBoundingClientRect();
    const c = cur.getBoundingClientRect();
    return { cur: cur.textContent.trim(), inside: c.left >= u.left - 1 && c.right <= u.right + 1 };
  });
  expect(fit.inside, `current link "${fit.cur}" is visible in the row`).toBe(true);
});

for (const path of SEARCH_PAGES) {
  test(`${path}: the shared search filters the page`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    const q = page.locator(`${NAV} input[type='search']`);
    await expect(q).toBeVisible();
    const visible = () =>
      page.evaluate(() => {
        const cfg = JSON.parse(document.querySelector('[data-bn-page-filter]').textContent);
        return [...document.querySelectorAll(cfg.items)].filter((el) => el.offsetParent !== null)
          .length;
      });
    const before = await visible();
    expect(before).toBeGreaterThan(1);
    await q.fill('zzqqxx-no-such-thing');
    await expect(page.locator(`${NAV} [role='status']`)).toBeVisible();
    expect(await visible()).toBe(0);
    await q.press('Escape');
    expect(await visible()).toBe(before);
  });
}

for (const scheme of ['light', 'dark']) {
  test(`every card on every page computes the one card surface (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 1440, height: 900 });
    const drift = [];
    for (const path of PAGES) {
      await page.goto(path);
      const bad = await page.evaluate(() => {
        const probe = document.createElement('i');
        probe.style.cssText = 'background:var(--color-bkg-card)';
        document.body.append(probe);
        const card = getComputedStyle(probe).backgroundColor;
        probe.remove();
        const sel =
          'main > section:not([aria-label="Playground workspace"]):not(#visual-builder), main article, [data-bn-component-card], [data-bn-component-preview], .pane, .console-region, section.bn-builder';
        return [...document.querySelectorAll(sel)]
          .filter((el) => el.offsetParent !== null)
          .filter((el) => {
            const bg = getComputedStyle(el).backgroundColor;
            return bg !== 'rgba(0, 0, 0, 0)' && bg !== card;
          })
          .map((el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''));
      });
      for (const b of bad) drift.push(`${path} ${b}`);
    }
    expect(drift).toEqual([]);
  });
}

test('phone navigation exposes Docs and Playground and restores focus from More', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/docs/');
  const bar = page
    .getByRole('navigation', { name: 'Primary', exact: true })
    .and(page.locator('body > nav[data-variant="app-bar"]'));
  await expect(bar.getByRole('link', { name: 'Docs' })).toHaveAttribute('aria-current', 'page');
  const playground = bar.getByRole('link', { name: 'Playground', exact: true });
  await expect(playground).toBeVisible();
  const searchWidths = await page.locator(`${NAV} input[type='search']`).evaluate((input) => ({
    input: input.getBoundingClientRect().width,
    subnav: input.closest('aside').getBoundingClientRect().width,
  }));
  expect(searchWidths.subnav - searchWidths.input).toBeLessThanOrEqual(20);

  const footerLink = page.locator('body > footer a').last();
  await footerLink.focus();
  await expect(footerLink).toBeFocused();
  const navBounds = await bar.boundingBox();
  const linkBounds = await footerLink.boundingBox();
  expect(linkBounds.y + linkBounds.height).toBeLessThanOrEqual(navBounds.y);

  const more = bar.getByRole('button', { name: 'More' });
  const destinations = bar.locator('#site-tabs-more');
  await expect(more).toHaveAttribute('aria-controls', 'site-tabs-more');
  await more.focus();
  await more.press('Enter');
  await expect(destinations).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(destinations.getByRole('link', { name: 'Compare' })).toBeFocused();
  await destinations.getByRole('radio', { name: 'Dark' }).check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.keyboard.press('Escape');
  await expect(destinations).toBeHidden();
  await expect(more).toBeFocused();

  await playground.click();
  await expect(page.getByRole('heading', { name: 'Playground', exact: true })).toBeVisible();
  await expect(playground).toHaveAttribute('aria-current', 'page');
  await more.click();
  await expect(destinations).toBeVisible();
  await expect(destinations.getByRole('radio', { name: 'Dark' })).toBeChecked();
  await destinations.getByRole('radio', { name: 'System' }).check();
  await expect(page.locator('html')).not.toHaveAttribute('data-theme-lock');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(destinations).toBeHidden();
  await expect(
    page
      .getByRole('navigation', { name: 'Sections', exact: true })
      .getByRole('link', { name: 'Playground', exact: true }),
  ).toHaveAttribute('aria-current', 'page');
});

test('a Playground counter click adds a visible console line', async ({ page }) => {
  await page.goto('/playground');
  const lines = page.locator('#consoleList > li');
  await expect(lines.first()).toBeVisible();
  const before = await lines.count();
  const frame = page.frameLocator('#preview');
  await frame.getByRole('button', { name: '+' }).click();
  await expect(lines).toHaveCount(before + 1);
  await expect(lines.last()).toContainText('count = 1');
  await expect(lines.last()).toBeVisible();
});

test('Docs counter keeps its state through keyboard Preview and Template switches', async ({
  page,
}) => {
  await page.goto('/docs/');
  const tabs = page.getByRole('tablist', { name: 'Counter example' });
  const preview = tabs.getByRole('tab', { name: 'Preview' });
  const template = tabs.getByRole('tab', { name: 'Template' });
  await expect(preview).toHaveAttribute('aria-selected', 'true');
  const sample = page.getByRole('tabpanel', { name: 'Preview' });
  await sample.getByRole('button', { name: 'Play', exact: true }).press('Enter');
  await expect(sample.locator('[data-demo-announcement]')).toHaveText('Play count: 1');

  await preview.focus();
  await preview.press('ArrowRight');
  await expect(template).toBeFocused();
  await expect(template).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('tabpanel', { name: 'Template' })).toContainText(
    "import { effect, signal } from '@basenative/runtime';",
  );
  await expect(sample).toBeHidden();

  await template.press('Home');
  await expect(preview).toBeFocused();
  await expect(preview).toHaveAttribute('aria-selected', 'true');
  await expect(sample.locator('[data-demo-count]')).toHaveText('1');
});

for (const width of [375, 1440]) {
  test(`home table and toast demos lay out cleanly @${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    // Hydration replaces the server-rendered tray. Measure the mounted nodes.
    await page.waitForSelector('html[data-bn-specimens-mounted]');
    const table = page.locator("[data-bn-gallery] table[data-variant='striped']").first();
    await table.scrollIntoViewIfNeeded();
    const t = await table.evaluate((tb) => {
      const cs = (el) => getComputedStyle(el);
      const head = tb.querySelector('thead th');
      const num = tb.querySelector('tbody tr td:has(> data), tbody tr > :nth-child(2)');
      const cell = tb.querySelector('tbody td');
      const fig = tb.closest('figure');
      return {
        headColor: cs(head).color,
        bodyColor: cs(tb.querySelector('tbody th')).color,
        numAlign: cs(num).textAlign,
        padInline: parseFloat(cs(cell).paddingInlineStart),
        overflow: tb.getBoundingClientRect().right - fig.getBoundingClientRect().right,
        stacked:
          cs(tb.querySelector('thead')).display === 'none' ||
          cs(tb.querySelector('tbody tr')).display !== 'table-row',
      };
    });
    expect(t.headColor, 'header text is the label colour, not a dim tint').toBe(t.bodyColor);
    expect(t.padInline).toBeGreaterThanOrEqual(12);
    expect(t.overflow, 'the table stays inside its tile').toBeLessThanOrEqual(1);
    if (!t.stacked) expect(['end', 'right']).toContain(t.numAlign);

    const tray = page
      .locator("[data-bn-component-preview] ol[data-variant='default'][aria-live]")
      .first();
    await tray.scrollIntoViewIfNeeded();
    const o = await tray.evaluate((ol) => {
      const out = ol.closest('output').getBoundingClientRect();
      const r = ol.getBoundingClientRect();
      const items = [...ol.children].map((li) => li.getBoundingClientRect());
      return {
        inside: r.left >= out.left - 1 && r.right <= out.right + 1,
        width: r.width,
        sameWidth: items.every((i) => Math.abs(i.width - items[0].width) < 1),
        overflowX: ol.scrollWidth - ol.clientWidth,
      };
    });
    expect(o.inside, 'the toast tray stays inside its preview').toBe(true);
    expect(o.sameWidth, 'every toast in the stack shares one width').toBe(true);
    expect(o.overflowX).toBeLessThanOrEqual(0);
  });
}

test('no service worker; every stylesheet is version-stamped so a deploy busts the cache', async ({
  page,
}) => {
  await page.goto('/docs');
  const sw = await page.evaluate(async () =>
    navigator.serviceWorker ? (await navigator.serviceWorker.getRegistrations()).length : 0,
  );
  expect(sw).toBe(0);
  const hrefs = await page
    .locator("link[rel='stylesheet']")
    .evaluateAll((ls) => ls.map((l) => l.getAttribute('href')));
  const local = hrefs.filter((h) => h.startsWith('/'));
  expect(local.length).toBeGreaterThan(0);
  const versions = new Set(local.map((h) => new URL(h, 'http://x').searchParams.get('v')));
  expect([...versions].every(Boolean), `unversioned: ${local.join(' ')}`).toBe(true);
  expect(versions.size, 'one deploy version across every stylesheet').toBe(1);
});
