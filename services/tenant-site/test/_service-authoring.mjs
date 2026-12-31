// The same synthetic business, API and SQLite ledger as the booking test.
// The browser receives the app's production bundle and declared response CSP.
// The commercial journey supplies an isolated session and Worker dispatch.
// Only preflight and static files are fulfilled directly by the harness.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrast } from '../../../libs/basenative/src/tokens.js';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const output = new URL('../../../dist/audit/service-authoring/', import.meta.url);
const app = new URL('../../../apps/greenput-platform/workspace/dist/apps/platform/', import.meta.url);
const headers = readFileSync(new URL('_headers', app), 'utf8');
const csp = headers.match(/^\s*Content-Security-Policy: (.+)$/m)[1];

// Desktop has two scrolling modes. Keep every destination reachable in both,
// and fit the full primary nav at laptop height without shrinking tap targets.
async function checkRail(page, width) {
  const rail = page.locator('[data-bn-shell-rail]');
  // Account actions are reached through the profile popover. Keep the closed
  // rail and the open menu as two explicit keyboard journeys.
  const controls = rail.locator('a, button:not([data-bn-profile-popover] button)');
  const trigger = rail.locator('[data-bn-profile-trigger]');
  const logout = rail.getByRole('button', { name:'Sign out', exact:true });
  const last = (await controls.count()) - 1;
  await page.evaluate(() => document.fonts.ready);
  for (const height of [375, 720, 900]) {
    await page.setViewportSize({ width, height });
    await controls.first().focus();
    for (const key of ['Tab', 'Shift+Tab']) {
      for (let step = 1; step <= last; step++) {
        await page.keyboard.press(key);
        const target = controls.nth(key === 'Tab' ? step : last - step);
        const visible = await target.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          const clip = el.closest('nav')?.getBoundingClientRect();
          // The browser rounds scroll offsets to whole CSS pixels.
          return el.matches(':focus-visible') && rect.height >= 44 &&
            Math.round(rect.top) >= Math.max(0, Math.round(clip?.top ?? 0)) &&
            Math.round(rect.bottom) <= Math.min(innerHeight, Math.round(clip?.bottom ?? innerHeight));
        });
        assert.ok(visible, (await target.innerText()) + ' must receive visible focus at ' + height + 'px');
      }
    }
    assert.equal(await logout.isVisible(),false);
    await trigger.focus();
    await page.keyboard.press('Enter');
    await logout.waitFor({state:'visible'});
    if (!await logout.evaluate(el=>el===document.activeElement)) await page.keyboard.press('Tab');
    assert.ok(await logout.evaluate(el=>{
      const rect=el.getBoundingClientRect();
      return el.matches(':focus-visible') && rect.height>=44 && Math.round(rect.top)>=0 &&
        Math.round(rect.bottom)<=innerHeight && rect.left>=0 && Math.round(rect.right)<=innerWidth;
    }), 'Sign out must receive visible keyboard focus in the open profile menu');
    await page.keyboard.press('Escape');
    await logout.waitFor({state:'hidden'});
    assert.ok(await trigger.evaluate(el=>el.matches(':focus-visible')), 'Escape must restore profile focus');
    if (height === 900) {
      const fits = await rail.locator('nav').evaluate((nav) => nav.scrollHeight <= nav.clientHeight);
      assert.ok(fits, 'Today through Settings must fit');
    }
  }
}

export function platformAssets() {
  const assets = new Map();
  const types = {
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.woff2': 'font/woff2',
    '.html': 'text/html',
    '.svg': 'image/svg+xml',
    '.json': 'application/json',
    '.png': 'image/png',
      '.webp': 'image/webp',
    '.ico': 'image/x-icon',
  };
  for (const file of readdirSync(app, { recursive: true })) {
    const name = file.replaceAll('\\', '/');
    const contentType = types[extname(name)];
    if (contentType) assets.set('/' + name, { contentType, body: readFileSync(new URL(name, app)) });
  }
  return { assets, csp };
}

export async function publishService({ site, width, api, portal, user, definition, expectedRevision, withdraw, read }) {
  const first = expectedRevision === 0;
  const revision = expectedRevision + 1;
  const { assets } = platformAssets();
  const phone = width === 390;
  const reverse = process.env.GREENPUT_REVERSE_SCHEMES === '1';
  const colorScheme = phone !== reverse ? 'light' : 'dark';
  const url = portal + '/settings?tab=services';
  const team = portal + '/settings?tab=team';
  const invite = { firstName: 'Sample', lastName: 'Member', email: 'team@example.invalid', role: 'tech' };
  mkdirSync(output, { recursive: true });
  const browser = await launchBrowser(chromium);
  const seen = [],
    problems = [];
  let published;
  const history = () =>
    site.portal
      .prepare(
        'SELECT id,revision,published_at FROM workspace_service_revisions WHERE workspace_id=? AND slug=? ORDER BY revision',
      )
      .all(user.workspaceId, definition.slug);
  try {
    const page = await browser.newPage({
      offline: true,
      serviceWorkers: 'block',
      bypassCSP: false,
      hasTouch: phone,
      viewport: { width, height: 900 },
      colorScheme,
    });
    page.setDefaultTimeout(5500);
    page.on('pageerror', (e) => problems.push(e.name));
    page.on('console', (m) => {
      if (/content.security.policy/i.test(m.text())) problems.push('CSP violation');
    });
    await page.route('**/*', async (route) => {
      const req = route.request();
      const target = new URL(req.url());
      try {
        const method = req.method();
        if (method === 'GET' && target.origin === portal) {
          if (target.href === url || (first && target.href === team))
            return await route.fulfill({ ...assets.get('/index.html'), headers: { 'content-security-policy': csp } });
          if (assets.has(target.pathname)) return await route.fulfill(assets.get(target.pathname));
        }
        const members = first && req.url() === api + '/api/workspace/users';
        assert.ok(
          members || ['services', 'auth/me', 'workspace', 'availability'].some((path) => req.url() === api + '/api/' + path),
          'Unexpected request ' + target.pathname,
        );
        const cors = { 'access-control-allow-origin': portal, 'access-control-allow-credentials': 'true' };
        if (method === 'OPTIONS')
          return await route.fulfill({
            status: 204,
            headers: {
              ...cors,
              'access-control-allow-methods': 'GET, POST',
              'access-control-allow-headers': 'content-type, accept',
            },
          });
        assert.ok(method === 'GET' || (method === 'POST' && (members || target.pathname === '/api/services')));
        assert.equal(req.headers().origin, portal);
        const body = method === 'POST' ? req.postDataJSON() : null;
        if (members && body) assert.deepEqual(body, invite);
        else if (body) {
          assert.ok(['preview', 'stage', 'publish', 'withdraw'].includes(body.action));
          if (body.action === 'preview' || body.action === 'stage') assert.deepEqual(body.definition, definition);
          if (body.action === 'stage') assert.equal(body.expectedRevision, expectedRevision);
          if (body.action === 'withdraw') assert.equal(body.revisionId, withdraw);
          if (body.action === 'publish') assert.equal(body.revisionId, history().at(-1)?.id);
        }
        if (target.pathname === '/api/services') seen.push(body?.action ?? 'GET');
        const response = await read(target.pathname, body);
        assert.equal(response.status, (members && body) || body?.action === 'stage' ? 201 : 200, target.pathname);
        if (body?.action === 'publish') {
          published = (await response.clone().json()).data;
          assert.deepEqual(published, { id: body.revisionId, revision, status: 'published' });
        }
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.equal(response.headers.get('access-control-allow-origin'), portal);
        assert.equal(response.headers.get('access-control-allow-credentials'), 'true');
        // Drop the first phone stage response after the real write. Recovery must not create an extra draft.
        if (first && phone && body?.action === 'stage')
          return await route.fulfill({ status: 502, headers: cors, body: 'Gateway error' });
        await route.fulfill({
          status: response.status,
          headers: Object.fromEntries(response.headers),
          body: Buffer.from(await response.arrayBuffer()),
        });
      } catch (err) {
        problems.push(err.message);
        await route.abort().catch(() => {});
      }
    });
    const activate = async (control) => {
      await control.waitFor();
      if (phone) return control.tap();
      for (let i = 0; i < 65 && !(await control.evaluate((el) => el === document.activeElement)); i++)
        await page.keyboard.press('Tab');
      assert.ok(
        await control.evaluate((el) => el.matches(':focus-visible')),
        'Keyboard focus on ' + (await control.innerText()),
      );
      await page.keyboard.press('Enter');
    };
    const screenshot = (name, fullPage = false) =>
      page.screenshot({
        path: fileURLToPath(
          new URL(width + '-' + colorScheme + (first ? '-first-' : '-service-') + name + '.png', output),
        ),
        fullPage,
      });
    const settings = page.locator('#settings-content');
    const picker = page.getByRole('combobox', { name: 'Settings section' });
    const section = picker.locator('..').locator('select[data-bn-picker-control]');
    const layout = async (compact) => {
      const tab = page.getByRole('tab', { name: 'Services', selected: true });
      await page.getByRole(compact ? 'region' : 'tabpanel', { name: 'Services', exact: true }).waitFor();
      if (compact) {
        assert.equal(await section.inputValue(), 'services');
        assert.ok(
          await picker.evaluate(
            (el) =>
              el.hasAttribute('data-bn-picker-trigger') &&
              el.parentElement.querySelector('svg use')?.getBBox().width > 0,
          ),
        );
        assert.equal(await page.getByRole('tablist').count(), 0);
      } else {
        await tab.waitFor();
        assert.equal(await picker.count(), 0);
      }
    };
    const panel = settings.getByTestId('service-revisions');
    const select = async (id, value) => {
      const input = panel.locator(id + '[data-bn-picker-control]');
      const label = await input.locator('option[value="' + value + '"]').innerText();
      await activate(input.locator('..').getByRole('combobox'));
      const option = page.getByRole('listbox').getByRole('option', { name: label, exact: true });
      await option.waitFor();
      if (id === '#service-answer-0') await screenshot('answer');
      if (phone) await option.tap();
      else {
        await page.keyboard.type(label);
        await page.keyboard.press('Enter');
      }
      assert.equal(await input.inputValue(), value);
      await page.getByRole('listbox').waitFor({ state: 'hidden' });
    };
    const button = (key) => panel.getByTestId('service-' + key);
    const layoutCheck = async (name) => {
      assert.deepEqual(problems, []);
      const fits = await panel.evaluate((region) => {
        const controls = [...region.querySelectorAll('input,select,button')];
        return (
          document.documentElement.scrollWidth <= innerWidth + 1 &&
          controls.length > 0 &&
          controls.every((el) => {
            const rect = el.getBoundingClientRect();
            return !rect.width || (rect.left >= -1 && rect.right <= innerWidth + 1 && rect.height >= 44);
          })
        );
      });
      assert.ok(fits, name + ' controls must fit');
    };
    const capture = async (name) => {
      await layoutCheck(name);
      if (name === 'preview' || name === 'published' || name === 'review') {
        await panel.evaluate((el) => el.scrollIntoView({ behavior: 'instant', block: 'center' }));
        await screenshot(name + '-viewport');
      }
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await screenshot(name, true);
    };
    const before = history();
    assert.equal(before.at(-1)?.revision ?? 0, withdraw ? 1 : expectedRevision);
    const entry = await page.goto(url);
    assert.equal(entry.headers()['content-security-policy'], csp);
    await settings.getByTestId('service-profile').waitFor();
    await settings.locator('#service-name').waitFor();
    await layout(phone);
    if (phone && !withdraw) {
      await picker.tap();
      await page.getByRole('listbox').getByRole('option', { name: 'Services', exact: true }).waitFor();
      await screenshot('sections');
      await page.keyboard.press('Escape');
      await page.getByRole('listbox').waitFor({ state: 'hidden' });
      assert.equal(await section.inputValue(), 'services');
    }
    if (withdraw) {
      await activate(button('withdraw'));
      await button('confirm-withdraw').waitFor();
      await capture('withdraw');
      await activate(button('confirm-withdraw'));
      await panel.getByText('Withdrawn · Revision 1.', { exact: true }).waitFor();
      assert.equal(await button('withdraw').count(), 0);
      assert.deepEqual(seen, ['GET', 'withdraw', 'GET']);
      assert.deepEqual(problems, []);
      return;
    }
    await button(first ? 'new' : 'edit').waitFor();
    if (!phone) {
      await checkRail(page, width);
      const tab = page.getByRole('tab', { name: 'Services' });
      await tab.focus();
      await page.keyboard.press('ArrowRight');
      assert.ok(await page.getByRole('tab', { name: 'Availability' }).evaluate((el) => el === document.activeElement));
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('Enter');
      assert.equal(await tab.getAttribute('aria-selected'), 'true');
    }
    const profileDraft = settings.locator('#service-area');
    await profileDraft.fill('Local service area');
    await activate(settings.getByRole('button', { name: 'Go to estimate pricing' }));
    assert.ok(await panel.evaluate((el) => el.contains(document.activeElement)));
    if (first) {
      await capture('empty');
      await activate(button('new'));
      await select('#service-kind', definition.slug);
    } else await activate(button('edit'));
    await panel.locator('#service-revision-name').fill(definition.name);
    await panel.locator('#service-spread').fill(String(definition.spreadPercent));
    await page.locator('#service-minutes').fill(String(definition.durationMinutes));
    await page.locator('#service-rate').fill((definition.hourlyRateCents / 100).toFixed(2));
    await page.locator('#service-description').fill(definition.description);
    for (const [index, item] of definition.qualification.entries()) {
      if (!(await panel.locator('#service-question-' + index).count())) await activate(button('add-question'));
      await panel.locator('#service-question-' + index).fill(item.question);
      await panel.locator('#service-why-' + index).fill(item.why);
      await select('#service-answer-' + index, item.qualifiesWhen);
    }
    const count = definition.qualification.length;
    await activate(button('add-question'));
    assert.ok(await panel.locator('#service-question-' + count).evaluate((el) => el === document.activeElement));
    await activate(button('remove-question').last());
    assert.ok(await panel.locator('#service-question-' + (count - 1)).evaluate((el) => el === document.activeElement));
    if (phone) {
      await page.setViewportSize({ width: 768, height: 900 });
      await layout(false);
      await layoutCheck('Tablet');
      assert.equal(await page.locator('header [data-bn-picker-host]').count(), 0);
      await page.setViewportSize({ width: 320, height: 568 });
      await layout(true);
      await panel.waitFor();
      assert.equal(await page.locator('#service-rate').inputValue(), (definition.hourlyRateCents / 100).toFixed(2));
      await layoutCheck('Narrow phone');
      await page.setViewportSize({ width, height: 900 });
      await layout(true);
    }
    await capture('edit');
    await activate(button('revision-preview'));
    await button('stage').waitFor();
    assert.match(await panel.innerText(), first ? /\$142\.50.*\$157\.50/ : /\$285\.00.*\$315\.00/);
    assert.deepEqual(history(), before);
    const duration = async () => {
      await panel.getByText('Priced work · ' + definition.durationMinutes + ' minutes', { exact: true }).waitFor();
      await panel.getByText('Appointment length · 90 minutes', { exact: true }).waitFor();
    };
    await duration();
    await capture('preview');
    await activate(button('stage'));
    if (first && phone) {
      await button('reload').waitFor();
      assert.equal(await button('stage').count(), 0);
      assert.equal(history().length, 1);
      await capture('unknown');
      await activate(button('reload'));
    }
    await button('review').waitFor();
    if (first) assert.equal(await button('withdraw').count(), 0);
    else assert.match(await panel.innerText(), /Revision 1 · Eligible for estimates/);
    assert.equal(await panel.locator('[data-bn-status="draft"]').textContent(), 'Draft · Revision ' + revision);
    assert.equal(history().at(-1).published_at, null);
    if (!first) assert.match(await panel.getByTestId('service-current').innerText(), /\$100\.00\/hour/);
    assert.match(await panel.getByTestId('service-latest').innerText(), first ? /\$100\.00\/hour/ : /\$240\.00\/hour/);
    await capture('draft');
    await activate(button('review'));
    await button('publish').waitFor();
    await duration();
    await capture('review');
    if (phone) {
      await button('publish').scrollIntoViewIfNeeded();
      assert.ok(
        await button('publish').evaluate((el) => {
          const r = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        }),
        'Publish clears phone navigation',
      );
    }
    await activate(button('publish'));
    await panel.getByText('Published in GreenPut · Revision ' + revision + '.', { exact: true }).waitFor();
    assert.ok((await panel.innerText()).includes('Revision ' + revision + ' · Eligible for estimates'));
    assert.equal(await button('review').count(), 0);
    assert.match(await panel.getByTestId('service-current').innerText(), first ? /\$100\.00\/hour/ : /\$240\.00\/hour/);
    assert.equal(await panel.getByTestId('service-latest').count(), 0);
    await capture('published');
    assert.deepEqual(seen, ['GET', 'preview', 'stage', 'GET', 'preview', 'publish', 'GET']);
    const rows = history();
    assert.equal(rows.length, before.length + 1);
    assert.ok(rows.at(-1).published_at);
    assert.equal(await profileDraft.inputValue(), 'Local service area');
    assert.equal(published.id, rows.at(-1).id);
    if (first) {
      // Use the same owner session and local Worker. Never visit or capture the invite URL.
      await page.goto(team);
      await activate(page.getByTestId('settings-invite-toggle'));
      for (const key of ['firstName', 'lastName', 'email'])
        await page.getByTestId('settings-invite-' + key).fill(invite[key]);
      const submit = page.getByTestId('settings-invite-submit');
      await submit.hover();
      const [label, fill] = await submit.evaluate(async (button) => {
        const style = getComputedStyle(button);
        await Promise.all(button.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished));
        return [style.color, style.backgroundColor];
      });
      const hex = (rgb) => {
        assert.match(rgb, /^rgb\(\d+, \d+, \d+\)$/);
        return '#' + rgb.match(/\d+/g).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
      };
      assert.ok(contrast(hex(label), hex(fill)) >= 4.5, 'Invite action stays readable on hover');
      await activate(submit);
      const shared = page.getByTestId('settings-invite-share-url');
      await shared.waitFor();
      assert.ok((await shared.inputValue()).startsWith(portal + '/accept-invite/'));
      const pending = site.portal.prepare(
        'SELECT user_id FROM user_invitations WHERE workspace_id=? AND invited_by=? AND accepted_at IS NULL',
      ).all(user.workspaceId, user.id);
      assert.equal(pending.length, 1);
      const member = pending[0].user_id;
      const role = page.getByTestId('settings-team-role-' + member);
      const rolePicker = role.locator('..').getByRole('combobox');
      await rolePicker.waitFor();
      assert.equal(await role.inputValue(), invite.role);
      assert.equal(await page.getByTestId('settings-team-remove-' + user.id).count(), 0);
      const remove = page.getByTestId('settings-team-remove-' + member);
      const a = await rolePicker.boundingBox();
      const b = await remove.boundingBox();
      assert.ok(a.height >= 44 && b.height >= 44 && (a.x + a.width <= b.x || a.y + a.height <= b.y),
        'Role picker and Remove must have separate touch targets');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.deepEqual(problems, []);
    }
    return published;
  } catch (e) {
    if (problems.length) throw new Error(problems.join('\n'), { cause: e });
    throw e;
  } finally {
    await browser.close();
  }
}
