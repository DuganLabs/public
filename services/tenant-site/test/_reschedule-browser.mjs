// Run with node --test after the platform build. Exercise actual touch and
// keyboard placement where a second booking starts at the new end time.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { contrast } from '../../../libs/basenative/src/tokens.js';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const portal = 'https://app.greenput.com';
const api = 'https://api.greenput.com';
const entry = portal + '/jobs?view=calendar&week=2027-01-10';
const to = (minutes) => new Date(Date.parse('2027-01-12T08:15:00Z') + minutes * 60000).toISOString();
const clock = (iso) =>
  new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
const reads = new Map([
  [
    '/api/auth/me',
    { user: { id: 'staff', firstName: 'Example', lastName: 'Owner', role: 'owner', workspaceId: 'fixture' } },
  ],
  ['/api/workspace', { id: 'fixture', name: 'Fixture' }],
  ['/api/jobs', []],
  ['/api/opportunities', []],
  ['/api/workspace/users', []],
]);

async function pickedContrast(page) {
  const styles = await page.locator('[data-picked]').evaluate(async (event) => {
    const slot = document.querySelector('[data-bn="calendar-slot"][data-drop-target]');
    const ink = (name) => getComputedStyle(event.querySelector('[data-bn="' + name + '"]')).color;
    await Promise.all(slot.getAnimations().map((transition) => transition.finished));
    const picked = getComputedStyle(event),
      target = getComputedStyle(slot);
    return {
      fill: picked.backgroundColor,
      ring: picked.outlineColor,
      ringWidth: picked.outlineWidth,
      shadow: picked.boxShadow,
      title: ink('calendar-event-title'),
      time: ink('calendar-event-time'),
      target: target.backgroundColor,
      guides: target.backgroundImage,
      marker: target.borderInlineEndColor,
      markerWidth: target.borderInlineEndWidth,
    };
  });
  const hex = (rgb) => {
    assert.match(rgb, /^rgb\(\d+, \d+, \d+\)$/);
    return (
      '#' +
      rgb
        .match(/\d+/g)
        .map((v) => Number(v).toString(16).padStart(2, '0'))
        .join('')
    );
  };
  const ratios = {
    title: contrast(hex(styles.title), hex(styles.fill)),
    time: contrast(hex(styles.time), hex(styles.fill)),
    ring: contrast(hex(styles.ring), hex(styles.fill)),
    ringOnTarget: contrast(hex(styles.ring), hex(styles.target)),
    marker: contrast(hex(styles.marker), hex(styles.target)),
  };
  assert.notEqual(styles.guides, 'none', 'Retain quarter-hour guides while picking a destination');
  assert.equal(styles.shadow, 'none', JSON.stringify(styles));
  assert.ok(parseFloat(styles.ringWidth) >= 2 && parseFloat(styles.markerWidth) >= 2, JSON.stringify(styles));
  assert.ok(
    ratios.title >= 4.5 && ratios.time >= 4.5 && ratios.ring >= 3 && ratios.ringOnTarget >= 3 && ratios.marker >= 3,
    JSON.stringify(ratios),
  );
  return ratios;
}

async function move(page, { assets, csp }, minutes, touch, capture) {
  const errors = [],
    writes = [];
  const expected = { scheduledStart: to(0), scheduledEnd: to(minutes) };
  const next = { id: 'next', title: 'Follow up', status: 'scheduled', scheduleAuthority: 'manual', start: to(minutes), end: to(minutes + 15) };
  const quote = {
    id: 'quote', title: 'Confirmed website visit', status: 'scheduled', scheduleAuthority: 'quote',
    start: '2027-01-13T08:00:00.000Z', end: '2027-01-13T09:00:00.000Z',
  };
  const start = '2027-01-11T08:00:00.000Z';
  const job = {
    id: 'visit',
    title: 'Service',
    status: 'scheduled',
    scheduleAuthority: 'manual',
    start,
    end: new Date(Date.parse(start) + minutes * 60000).toISOString(),
  };
  let schedules = 0;
  const cors = { 'access-control-allow-origin': portal, 'access-control-allow-credentials': 'true' };
  page.on('pageerror', (err) => errors.push(err.name));
  page.on('console', (msg) => {
    if (/content.security.policy/i.test(msg.text())) errors.push('CSP');
  });
  await page.route('**/*', async (route) => {
    const req = route.request();
    const { origin, pathname, searchParams } = new URL(req.url());
    const method = req.method();
    try {
      if (origin === portal && method === 'GET') {
        if (req.url() === entry)
          return await route.fulfill({ ...assets.get('/index.html'), headers: { 'content-security-policy': csp } });
        if (assets.has(pathname)) return await route.fulfill(assets.get(pathname));
      }
      assert.equal(origin, api);
      if (method === 'OPTIONS')
        return await route.fulfill({
          status: 204,
          headers: {
            ...cors,
            'access-control-allow-methods': 'GET, PATCH',
            'access-control-allow-headers': 'accept, content-type',
          },
        });
      if (method === 'GET' && reads.has(pathname))
        return await route.fulfill({ headers: cors, json: { data: reads.get(pathname) } });
      if (method === 'GET' && pathname === '/api/jobs/schedule') {
        assert.equal(searchParams.get('start'), '2027-01-09');
        schedules++;
        return await route.fulfill({ headers: cors, json: { data: [next, job, quote] } });
      }
      assert.equal(method, 'PATCH');
      assert.equal(req.url(), api + '/api/jobs/visit');
      assert.equal(req.headers().origin, portal);
      const patch = req.postDataJSON();
      writes.push(patch);
      assert.deepEqual(writes, [expected]);
      job.start = patch.scheduledStart;
      job.end = patch.scheduledEnd;
      return await route.fulfill({ headers: cors, json: { data: { id: job.id, ...patch } } });
    } catch (error) {
      errors.push(error.message);
      await route.abort().catch(() => {});
    }
  });
  try {
    const response = await page.goto(entry);
    assert.equal(response.headers()['content-security-policy'], csp);
    const source = page.locator('[data-event-id="visit"]');
    const target = page.locator('[data-bn="calendar-slot"][data-date="2027-01-12"][data-hour="8"]');
    const neighbor = page.locator('[data-event-id="next"]');
    await source.waitFor();
    const websiteVisit = page.locator('[data-event-id="quote"]');
    assert.equal(await websiteVisit.getAttribute('draggable'), 'false');
    assert.equal(await websiteVisit.getAttribute('tabindex'), null);
    assert.ok(await page.getByText('Customers can reschedule website appointments from their quote booking page.').isVisible());
    await page.evaluate(() => document.fonts.ready);
    const reveal = (control) => control.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
    const tabTo = async (control) => {
      for (let i = 0; i < 64 && !(await control.evaluate((el) => document.activeElement === el)); i++)
        await page.keyboard.press('Tab');
      assert.ok(await control.evaluate((el) => el.matches(':focus-visible')), 'Keyboard focus');
    };
    if (touch) {
      await reveal(source);
      await source.tap();
      await reveal(target);
      const box = await target.boundingBox();
      await target.tap({ position: { x: Math.floor(box.width / 2), y: Math.floor(box.height * 0.35) } });
    } else {
      await tabTo(source);
      for (const key of ['Enter', 'ArrowRight', 'ArrowDown']) await page.keyboard.press(key);
      assert.match(await page.locator('[data-bn="calendar-status"]').innerText(), /Tue 1\/12 at 8:15 AM/);
      await page.keyboard.press('Enter');
    }
    await page.locator('[data-event-id="visit"][data-date="2027-01-12"][data-hour="8"][data-minute="15"]').waitFor();
    assert.deepEqual(writes, [expected]);
    assert.equal(schedules, 2);
    for (const [control, from, until] of [
      [source, expected.scheduledStart, expected.scheduledEnd],
      [neighbor, next.start, next.end],
    ]) {
      const label = control.locator('[data-bn="calendar-event-time"]');
      assert.ok(await label.isVisible());
      assert.equal(await label.innerText(), clock(from) + ' \u2013 ' + clock(until));
    }
    const bounds = await source.evaluate((el) => {
      const col = el.closest('[data-bn="calendar-day-column"]');
      const slot = col.querySelector('[data-bn="calendar-slot"][data-hour="8"]').getBoundingClientRect();
      const visit = el.getBoundingClientRect();
      const adjacent = col.querySelector('[data-event-id="next"]').getBoundingClientRect();
      return {
        width: Math.min(visit.width, adjacent.width),
        height: visit.height,
        nextHeight: adjacent.height,
        start: ((visit.top - slot.top - 2) * 60) / slot.height,
        end: ((visit.bottom - slot.top + 2) * 60) / slot.height,
        next: ((adjacent.top - slot.top - 2) * 60) / slot.height,
        gap: adjacent.top - visit.bottom,
      };
    });
    assert.ok(
      bounds.width >= 44 && bounds.height >= 44 && bounds.nextHeight >= 44 && bounds.gap >= 0,
      JSON.stringify(bounds),
    );
    assert.ok(
      Math.abs(bounds.start - 15) < 0.3 &&
        Math.abs(bounds.end - 15 - minutes) < 0.3 &&
        Math.abs(bounds.next - bounds.end) < 0.3,
      JSON.stringify(bounds),
    );
    if (touch) {
      await reveal(neighbor);
      await neighbor.tap();
    } else {
      await tabTo(source);
      await page.keyboard.press('Tab');
      assert.ok(await neighbor.evaluate((el) => el.matches(':focus-visible')));
      await page.keyboard.press('Enter');
    }
    assert.equal(await page.locator('[data-picked]').getAttribute('data-event-id'), 'next');
    const ratios = await pickedContrast(page);
    await capture(page);
    if (touch) await neighbor.tap();
    else await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-picked], [data-drop-target]').count(), 0);
    assert.deepEqual(writes, [expected]);
    assert.deepEqual(errors, []);
    return { minutes, patch: writes[0], bounds, ratios };
  } catch (error) {
    if (errors.length) throw new Error(errors.join('\n'), { cause: error });
    throw error;
  }
}

export async function checkReschedules(bundle, capture = async () => {}) {
  const browser = await launchBrowser(chromium);
  const results = [];
  try {
    for (const width of [390, 1440])
      for (const colorScheme of ['light', 'dark']) {
        const touch = width === 390;
        for (const minutes of [15, 30, 60, 180]) {
          const page = await browser.newPage({
            viewport: { width, height: 900 },
            hasTouch: touch,
            colorScheme,
            reducedMotion: 'reduce',
            timezoneId: 'UTC',
            locale: 'en-US',
            offline: true,
            serviceWorkers: 'block',
            bypassCSP: false,
          });
          page.setDefaultTimeout(4500);
          try {
            const state = await move(page, bundle, minutes, touch, (page) =>
              capture(page, width + '-' + colorScheme + '-' + minutes),
            );
            results.push({ width, colorScheme, ...state });
          } finally {
            await page.close();
          }
        }
      }
  } finally {
    await browser.close();
  }
  return results;
}
