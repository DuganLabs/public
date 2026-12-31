// Run after the GreenPut platform build. Every browser request terminates
// here. Only an explicitly started move can modify the in-memory fixture.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { checkReschedules } from './_reschedule-browser.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const build = new URL('../../../apps/greenput-platform/workspace/dist/apps/platform/', import.meta.url);
const out = 'dist/audit/glass-calendar';
const portal = 'https://app.greenput.com';
const api = 'https://api.greenput.com';
const weeks = [
  { sunday: '2026-12-27', queryStart: '2026-12-26', date: '2026-12-28', from: '10:30', to: '12:30' },
  { sunday: '2027-01-03', queryStart: '2027-01-02', date: '2027-01-04', from: '09:15', to: '11:45' },
  { sunday: '2027-01-10', queryStart: '2027-01-09', date: '2027-01-11' },
];
// Deliberately out of order. The last quarter-hour reuses the first lane.
const shortVisits = [
  ['service', 'Gate service', 30, 90], ['check', 'Safety check', 0, 15],
  ['sensor', 'Sensor replacement', 15, 45], ['pickup', 'Parts pickup', 45, 60],
];
const states = [
  ['in_progress','Panel repair'],['completed','Site survey'],['invoiced','Gate repair'],
  ['paid','Tree care'],['cancelled','Check valve'],
];
const reads = new Map([
  ['/api/auth/me', { user: { id: 'staff', firstName: 'Test', lastName: 'Agent', role: 'owner', workspaceId: 'local' } }],
  ['/api/workspace', { id: 'local', name: 'Local' }],
  ['/api/jobs', []], ['/api/opportunities', []], ['/api/workspace/users', []],
]);

function platform() {
  const types = { css: 'text/css', js: 'text/javascript', html: 'text/html', woff2: 'font/woff2',
    svg: 'image/svg+xml', ico: 'image/x-icon', png: 'image/png', json: 'application/json' };
  const headers = readFileSync(new URL('_headers', build), 'utf8');
  const policy = headers.match(/^\s*Content-Security-Policy: (.+)$/m)?.[1];
  assert.ok(policy, 'compiled platform must supply its CSP');
  const assets = new Map();
  const hash = createHash('sha256').update(headers);
  for (const file of readdirSync(build, { recursive: true }).map(f => f.replaceAll('\\', '/')).sort()) {
    const contentType = types[file.split('.').pop()];
    if (!contentType) continue;
    const body = readFileSync(new URL(file, build));
    hash.update(file).update(createHash('sha256').update(body).digest());
    assets.set('/' + file, { contentType, body });
  }
  assert.ok(assets.has('/index.html'));
  return { assets, policy, sha256: hash.digest('hex') };
}

const previewJob = Object.freeze({
  id: 'preview-job', opportunityId: 'fixture-opportunity', customerId: 'fixture-customer',
  jobNumber: '#1001', title: 'Synthetic panel upgrade', status: 'scheduled',
  address: { street: '2 Test Lane', city: 'Example', state: 'CA', zip: '90000' },
  scheduledStart: '2026-12-28T10:30:00Z', scheduledEnd: '2026-12-28T12:30:00Z',
  lineItems: [], total: 0, notes: '', assignedTo: '',
  createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', createdBy: 'staff',
});

async function intercept(page, { assets, policy }, { detail = false } = {}) {
  const errors = [], requests = [], moves = [];
  let moving = false;
  const cors = { 'access-control-allow-origin': portal, 'access-control-allow-credentials': 'true' };
  page.on('pageerror', err => errors.push(err.name));
  page.on('console', msg => { if (/content.security.policy/i.test(msg.text())) errors.push('CSP'); });
  await page.route('**/*', async route => {
    const req = route.request(), { origin, pathname, searchParams } = new URL(req.url());
    if (origin === api && req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: {
      ...cors, 'access-control-allow-methods': moving ? 'GET, PATCH' : 'GET',
      'access-control-allow-headers': 'accept, content-type',
    } });
    if (req.method() === 'GET' && origin === portal) {
      if (pathname === '/jobs' || (detail && pathname === '/jobs/preview-job')) return route.fulfill({ ...assets.get('/index.html'), headers: { 'content-security-policy': policy } });
      if (assets.has(pathname)) return route.fulfill(assets.get(pathname));
    }
    if (moving && req.method() === 'PATCH' && origin === api && pathname === '/api/jobs/check') {
      moving = false;
      const patch = req.postDataJSON();
      moves.push(patch);
      return route.fulfill({ headers: cors, json: { data: { id: 'check', ...patch } } });
    }
    if (req.method() === 'GET' && origin === api) {
      if (reads.has(pathname)) return route.fulfill({ headers: cors, json: { data: reads.get(pathname) } });
      if (detail && pathname === '/api/jobs/preview-job') {
        requests.push(pathname);
        return route.fulfill({ headers: cors, json: { data: previewJob } });
      }
      if (detail && pathname === '/api/change-orders' && searchParams.get('jobId') === previewJob.id) {
        return route.fulfill({ headers: cors, json: { data: [] } });
      }
      const week = weeks.find(w => w.queryStart === searchParams.get('start'));
      if (pathname === '/api/jobs/schedule' && week) {
        requests.push(week.sunday);
        if (week === weeks[2]) {
          const at = minute => new Date(Date.parse(week.date + 'T08:00Z') + 60_000 * minute).toISOString();
          const data = shortVisits.map(([id, title, start, end]) => {
            const patch = id === 'check' && moves[0];
            return { id, title, status: 'scheduled', scheduleAuthority: 'manual',
              start: patch ? patch.scheduledStart : at(start),
              end: patch ? patch.scheduledEnd : at(end) };
          });
          return route.fulfill({ headers: cors, json: { data } });
        }
        const block = { id: 'check-' + week.date, title: 'Safety check', status: 'scheduled', scheduleAuthority: 'manual',
          start: week.date + 'T' + week.from + ':00Z', end: week.date + 'T' + week.to + ':00Z' };
        const visits = states.map(([status,title], i) => {
          const day = new Date(Date.parse(week.date + 'T00:00:00Z') + (i+1)*86400000).toISOString().slice(0,10);
          const hour = [13,9,12,10,14][i];
          return { id:status, status, title, start:day+'T'+String(hour).padStart(2,'0')+':00:00Z', end:day+'T'+(hour+2)+':00:00Z' };
        });
        return route.fulfill({ headers: cors, json: { data: [block, ...visits] } });
      }
    }
    errors.push(req.method() + ' ' + pathname);
    return route.abort();
  });
  return { errors, requests, moves, allowOneMove() { moving = true; } };
}

async function measure(page, week) {
  const event = page.locator('[data-event-id="check-' + week.date + '"]');
  await event.waitFor();
  await page.evaluate(() => document.fonts.ready);
  // Leave room for the fixed mobile toolbar above the visible day headings.
  await event.evaluate(el => {
    const anchor = document.querySelector('[data-bn-week-nav]');
    scrollTo(0, innerWidth < 768 ? scrollY + anchor.getBoundingClientRect().top - 72 : 0);
  });
  const data = await event.evaluate((el, { from, to }) => {
    const column = el.closest('[data-bn="calendar-day-column"]');
    const rect = el.getBoundingClientRect(), bounds = column.getBoundingClientRect();
    const slot = hour => column.querySelector('[data-bn="calendar-slot"][data-hour="' + hour + '"]');
    const at = time => {
      const [hour, minute] = time.split(':').map(Number);
      const cell = slot(hour).getBoundingClientRect();
      return cell.top + minute / 60 * cell.height;
    };
    const lines = getComputedStyle(slot(10));
    const style = getComputedStyle(el);
    const marker = getComputedStyle(el, '::before');
    const text = [...el.querySelectorAll('[data-bn="calendar-event-title"],[data-bn="calendar-event-time"]')];
    return {
      startInset: rect.top - at(from), endInset: at(to) - rect.bottom,
      height: rect.height, width: rect.width, dayWidth: bounds.width,
      contained: rect.left >= bounds.left && rect.right <= bounds.right,
      visible: el.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)),
      visibleGrid: parseFloat(lines.borderBottomWidth) > 0,
      pageFits: document.documentElement.scrollWidth <= innerWidth + 1,
      background: style.backgroundColor,
      marker: { start: Number.parseFloat(marker.insetInlineStart), before: Number.parseFloat(marker.insetBlockStart),
        after: Number.parseFloat(marker.insetBlockEnd), width: Number.parseFloat(marker.inlineSize),
        radius: Number.parseFloat(marker.borderStartStartRadius), eventBorder: Number.parseFloat(style.borderInlineStartWidth),
        pointerEvents: marker.pointerEvents },
      labels: text.map(node => ({ ink: getComputedStyle(node).color,
        fits: node.scrollWidth <= node.clientWidth + 1 && node.scrollHeight <= node.clientHeight + 1 })),
    };
  }, week);
  // The shared component leaves a two-pixel gap inside either edge.
  for (const inset of [data.startInset, data.endInset]) {
    assert.ok(Math.abs(inset - 2) < 0.75, week.date + ' event edge inset ' + inset);
  }
  assert.ok(data.contained && data.pageFits && data.visibleGrid && data.visible, JSON.stringify(data));
  assert.ok(data.height >= 44 && data.width >= 44);
  assert.equal(data.labels.length, 2);
  assert.ok(data.marker.start > 0 && data.marker.before > 0 && data.marker.after > 0 && data.marker.radius > 0,
    'the rounded status marker stays inside the tile on all three edges');
  assert.equal(data.marker.width, 3);
  assert.equal(data.marker.eventBorder, 0);
  assert.equal(data.marker.pointerEvents, 'none');
  const variants = await page.locator('[data-bn="calendar-event"]').evaluateAll(nodes => nodes.map(el=>({
    status:el.dataset.status, opacity:getComputedStyle(el).opacity, background:getComputedStyle(el).backgroundColor,
    movable:el.getAttribute('draggable'), tabindex:el.getAttribute('tabindex'),
    labels:[...el.querySelectorAll('[data-bn="calendar-event-title"],[data-bn="calendar-event-time"]')].map(node=>({
      ink:getComputedStyle(node).color, fits:node.scrollWidth<=node.clientWidth+1 && node.scrollHeight<=node.clientHeight+1,
    })),
  })));
  assert.deepEqual(variants.map(v=>v.status), ['scheduled', ...states.map(([status])=>status)]);
  data.variants = variants;
  const luminance = rgb => {
    assert.match(rgb, /^rgb\(\d+, \d+, \d+\)$/, 'expected an opaque event color');
    const [r, g, b] = rgb.match(/\d+/g).map(c => Number(c) / 255)
      .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const variant of variants) {
    assert.equal(variant.opacity, '1', variant.status+' must preserve label contrast');
    assert.equal(variant.movable, variant.status === 'scheduled' ? 'true' : 'false');
    assert.equal(variant.tabindex, variant.status === 'scheduled' ? '0' : null);
    assert.equal(variant.labels.length, 2);
    for (const label of variant.labels) {
      assert.ok(label.fits, variant.status+' calendar title and time must remain readable');
      const l = luminance(label.ink), bg = luminance(variant.background);
      label.contrast = (Math.max(l, bg) + 0.05) / (Math.min(l, bg) + 0.05);
      assert.ok(label.contrast >= 4.5, JSON.stringify({variant,label}));
    }
  }
  data.labels = variants[0].labels;
  return data;
}

async function checkShortVisits(page, touch, name) {
  await page.goto(portal + '/jobs?view=calendar&week=' + weeks[2].sunday);
  await page.locator('[data-event-id="sensor"]').waitFor();
  await page.evaluate(() => document.fonts.ready);
  const results = [];
  for (const [id, title, start, end] of [...shortVisits].sort((a,b) => a[2] - b[2])) {
    const event = page.locator('[data-event-id="' + id + '"]');
    if (!results.length) {
      await event.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'center' }));
      if (!touch) await event.focus();
    }
    if (touch) {
      // Tap the part of the next lane already in view. Its label must
      // then clear the sticky gutter without a programmatic scroll.
      const point = await event.evaluate(el => {
        const r = el.getBoundingClientRect();
        const gutter = document.querySelector('[data-bn="calendar-time-gutter"]').getBoundingClientRect();
        const edge = el.closest('[data-bn="calendar"]').getBoundingClientRect().right;
        return { x: (Math.max(gutter.right, r.left) + Math.min(edge, r.right)) / 2, y: r.y + r.height / 2 };
      });
      await page.touchscreen.tap(point.x, point.y);
    } else {
      if (results.length) await page.keyboard.press('Tab');
      assert.ok(await event.evaluate(el => el === document.activeElement), title);
      await page.keyboard.press('Enter');
    }
    assert.ok(await event.evaluate(el => el.hasAttribute('data-picked')), title);
    const box = await event.evaluate(el => {
      const col = el.closest('[data-bn="calendar-day-column"]');
      const slot = col.querySelector('[data-hour="8"][data-bn="calendar-slot"]').getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const heading = document.querySelector('[data-bn="calendar-day-header"][data-date="' + el.dataset.date + '"] span');
      const date = heading.getBoundingClientRect();
      const left = document.querySelector('[data-bn="calendar-time-gutter"]').getBoundingClientRect().right;
      const right = col.closest('[data-bn="calendar"]').getBoundingClientRect().right;
      return {
        x: r.x - col.getBoundingClientRect().x, width: r.width, height: r.height,
        start: (r.top - slot.top - 2) * 60 / slot.height, end: (r.bottom - slot.top + 2) * 60 / slot.height,
        readable: [...el.children].every(n => n.scrollWidth <= n.clientWidth + 1 && n.scrollHeight <= n.clientHeight + 1),
        direct: r.left >= left - 1 && r.right <= right + 1 && r.top >= date.bottom &&
          el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)),
        dated: date.left >= left - 1 && date.right <= right + 1 &&
          heading.contains(document.elementFromPoint(date.x + date.width / 2, date.y + date.height / 2)),
        uniform: [...document.querySelectorAll('[data-bn="calendar-slot"]')]
          .every(n => Math.abs(n.getBoundingClientRect().height - slot.height) < 1),
      };
    });
    assert.ok(box.width >= 44 && box.height >= 44 && box.readable && box.direct && box.dated && box.uniform, JSON.stringify({id, box}));
    assert.ok(Math.abs(box.start - start) < 0.3 && Math.abs(box.end - end) < 0.3, JSON.stringify({id, box}));
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('[data-picked]').count(), 0);
    if (id === 'sensor' || id === 'service') {
      await page.screenshot({ path: out + '/' + name + '-short-' + id + '.png' });
    }
    results.push({id, ...box});
  }
  const [check, sensor, service, pickup] = results;
  assert.equal(sensor.x, check.x);
  assert.equal(pickup.x, sensor.x);
  assert.ok(service.x >= sensor.x + sensor.width);
  return results;
}

test('Jobs preserves visit duration and keeps the next appointment reachable', async () => {
  const { assets, policy } = platform();
  const results = await checkReschedules({ assets, csp: policy });
  assert.equal(results.length, 16);
});

test('GreenPut calendar keeps measured event edges after week changes and cancels moves locally', async t => {
  const bundle = platform();
  const browser = process.env.CHROMIUM_PATH
    ? await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }) : await launchBrowser(chromium);
  t.after(() => browser.close());
  mkdirSync(out, { recursive: true });
  const results = [];
  for (const width of [320, 390, 1440]) for (const colorScheme of ['light', 'dark']) {
    await t.test(width + '-' + colorScheme, async t => {
      const touch = width < 768;
      const page = await browser.newPage({ viewport: { width, height: width === 320 ? 680 : 900 },
        colorScheme, timezoneId: 'UTC', locale: 'en-US', reducedMotion: 'reduce', hasTouch: touch,
        offline: true, serviceWorkers: 'block', bypassCSP: false });
      t.after(() => page.close());
      page.setDefaultTimeout(5000);
      const { errors, requests, moves, allowOneMove } = await intercept(page, bundle);
      await page.goto(portal + '/jobs?view=calendar&week=' + weeks[0].sunday);
      const controls = page.locator('[data-bn-week-nav]');
      const button = name => controls.getByRole('button', { name, exact: true });
      const initial = await measure(page, weeks[0]);
      await page.screenshot({ path: out + '/' + t.name + '.png' });
      for (const name of ['Today', 'Previous', 'Next']) {
        const box = await button(name).boundingBox();
        assert.ok(box.width >= 44 && box.height >= 44, name + ' must have a full touch target');
      }
      const changeWeek = async (name, week) => {
        const action = button(name);
        await action.evaluate(el => el.scrollIntoView({ block: 'center' }));
        if (touch) await action.tap();
        else await action.press('Enter');
        await page.waitForURL(url => url.searchParams.get('week') === week.sunday);
        return measure(page, week);
      };
      const next = await changeWeek('Next', weeks[1]);
      const back = await changeWeek('Previous', weeks[0]);
      assert.deepEqual(back, initial);
      const event = page.locator('[data-event-id="check-' + weeks[0].date + '"]');
      await event.press('Enter');
      await page.keyboard.press('ArrowRight');
      const status = page.locator('[data-bn="calendar-status"]');
      assert.match(await status.innerText(), /Tue 12\/29 at 10:30 AM/);
      await page.keyboard.press('Escape');
      assert.match(await status.innerText(), /Cancelled moving Safety check/);
      assert.ok(await event.evaluate(el => el === document.activeElement));
      assert.equal(await page.locator('[data-drop-target],[data-picked]').count(), 0);
      const short = await checkShortVisits(page, touch, t.name);
      assert.deepEqual(requests, [weeks[0].sunday, weeks[1].sunday, weeks[0].sunday, weeks[2].sunday]);
      assert.deepEqual(errors, [], 'no mutations, external requests, CSP violations or page errors');
      // Only after cancellation has proved it sends no writes, move the
      // quarter-hour visit. Require both the exact body and the reloaded row.
      const source = page.locator('[data-event-id="check"]');
      const target = page.locator('[data-bn="calendar-slot"][data-date="2027-01-12"][data-hour="8"]');
      await source.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'center' }));
      const box = await target.boundingBox();
      const position = { x: Math.floor(box.width / 2), y: Math.floor(box.height * 0.35) };
      allowOneMove();
      if (touch) {
        await source.tap();
        await target.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'center' }));
        await target.tap({ position });
      } else {
        await source.dragTo(target, { targetPosition: position });
      }
      await page.locator('[data-event-id="check"][data-date="2027-01-12"][data-hour="8"][data-minute="15"]').waitFor();
      assert.deepEqual(moves, [{
        scheduledStart: '2027-01-12T08:15:00.000Z', scheduledEnd: '2027-01-12T08:30:00.000Z',
      }]);
      assert.equal(requests.filter(w => w === weeks[2].sunday).length, 2);
      assert.deepEqual(errors, []);
      results.push({ width, colorScheme, initial, next, back, short, requests, moves });
    });
  }
  if (results.length === 6) writeFileSync(out + '/summary.json', JSON.stringify({
    platformAssetsSha256: bundle.sha256, chromium: browser.version(), results,
  }, null, 2) + '\n');
});

// T940301: verify the mounted status picker, not a second hand-built form.
// No write is authorized in this fixture; every unexpected request is aborted.
test('GreenPut mounted job status preview retains the current value and scheduled visit until explicit save', async t => {
  const bundle = platform();
  t.diagnostic('Compiled platform asset SHA-256 ' + bundle.sha256);
  const browser = process.env.CHROMIUM_PATH
    ? await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }) : await launchBrowser(chromium);
  t.after(() => browser.close());
  for (const width of [390, 1440]) for (const colorScheme of ['light', 'dark']) {
    await t.test(width + '-' + colorScheme, async t => {
      const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme,
        timezoneId: 'UTC', locale: 'en-US', reducedMotion: 'reduce', hasTouch: width < 768,
        offline: true, serviceWorkers: 'block', bypassCSP: false });
      t.after(() => page.close());
      page.setDefaultTimeout(5000);
      const { errors, requests, moves } = await intercept(page, bundle, { detail: true });
      await page.goto(portal + '/jobs/preview-job');
      await page.getByRole('heading', { name: previewJob.title, exact: true }).waitFor();
      const currentStatus = page.getByTestId('job-detail-field-status');
      const currentVisit = page.getByTestId('job-detail-field-scheduled');
      assert.equal(await currentStatus.innerText(), 'Scheduled');
      const originalVisit = await currentVisit.innerText();
      await page.getByTestId('job-detail-edit').click();
      const status = page.getByTestId('job-detail-form-status');
      const trigger = page.getByRole('combobox', { name: 'Status' });
      const dates = async () => Promise.all(['scheduledStart', 'scheduledEnd'].map(key => page.getByTestId('job-detail-form-' + key).inputValue()));
      const initial = await dates();
      assert.deepEqual(initial, ['2026-12-28T10:30', '2026-12-28T12:30']);
      assert.equal(await status.inputValue(), 'scheduled');
      assert.ok(await status.evaluate(el => el.hasAttribute('data-bn-picker-control')), 'actual mounted BaseNative picker');
      await trigger.press('Alt+ArrowDown');
      const panel = page.getByRole('listbox', { name: 'Status' });
      await panel.waitFor();
      const scheduled = panel.getByRole('option', { name: 'Scheduled', exact: true });
      const progress = panel.getByRole('option', { name: 'In progress', exact: true });
      await page.keyboard.press('ArrowDown');
      assert.equal(await trigger.getAttribute('aria-activedescendant'), await progress.getAttribute('id'));
      assert.equal(await progress.getAttribute('aria-selected'), 'false');
      assert.equal(await scheduled.getAttribute('aria-selected'), 'true');
      assert.equal(await scheduled.locator('use[href="#bn-icon-check"]').count(), 1);
      assert.equal(await progress.locator('use[href="#bn-icon-check"]').count(), 0);
      assert.ok(await progress.evaluate(el => el.hasAttribute('data-active') && getComputedStyle(el).boxShadow !== 'none'));
      assert.equal(await status.inputValue(), 'scheduled', 'keyboard preview must not change the current selection');
      assert.deepEqual(await dates(), initial);
      await page.keyboard.press('Escape');
      assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
      assert.ok(await trigger.evaluate(el => el === document.activeElement));
      assert.equal(await status.inputValue(), 'scheduled');
      assert.deepEqual(await dates(), initial);
      // Explicitly choose the draft status, then cancel the form. No job write
      // is allowed here, and neither datetime field should be rewritten.
      await trigger.press('Alt+ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      assert.equal(await status.inputValue(), 'in_progress');
      assert.deepEqual(await dates(), initial);
      await page.getByRole('button', { name: 'Cancel', exact: true }).click();
      await status.waitFor({ state: 'detached' });
      assert.equal(await currentStatus.innerText(), 'Scheduled');
      assert.equal(await currentVisit.innerText(), originalVisit);
      assert.equal(requests.length, 1);
      assert.deepEqual(moves, []);
      assert.deepEqual(errors, [], 'no writes, external requests, CSP violations or page errors');
    });
  }
});
