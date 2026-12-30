import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempDisposableSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { run } from './local/server.mjs';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
const editor = '/__local/rows';

test('isolated tenant replicas serve real routes and persist only their own fixtures', async () => {
  using tmp = mkdtempDisposableSync(join(tmpdir(), 'greenput-'));
  const file = join(tmp.path, 'a.sqlite');
  const other = join(tmp.path, 'b.sqlite');
  const active = new Map();
  async function start(path) {
    const { server, origin } = await run(path);
    active.set(origin, server);
    return origin;
  }
  async function stop(origin) {
    await new Promise(resolve => active.get(origin).close(resolve));
    active.delete(origin);
  }
  const browser = await chromium.launch({
    ...(existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' }),
    args: ['--disable-background-networking', '--no-proxy-server', '--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP * ~NOTFOUND'],
  });
  try {
    const first = await start(file);
    const second = await start(other);
    const owner = 'private.greenput.com';
    assert.notEqual(new URL(first(owner)).port, new URL(second(owner)).port);
    await assert.rejects(run(file, 'reset'), /already running/);
    await assert.rejects(fetch('https://example.invalid'), /disabled/);

    const page = await browser.newPage({ serviceWorkers: 'block' });
    page.setDefaultTimeout(6000);
    const refused = [];
    const allowed = [owner, 'greenput.com', 'www.greenput.com', 'private.t4bs.com'];
    await page.context().route('**/*', route => {
      const url = new URL(route.request().url());
      if ([...active.keys()].some(origin => allowed.some(host => origin(host) === url.origin))) return route.continue();
      refused.push(url.hostname);
      return route.abort();
    });
    const go = async (url, status = 200) => {
      assert.equal((await page.goto(url)).status(), status, url);
      return page.locator('body').innerText();
    };
    async function submit(form, label) {
      const action = page.getByRole('form', { name: form, exact: true });
      if (label) await action.getByRole('textbox').fill(label);
      const post = page.waitForResponse(r => r.request().method() === 'POST');
      await action.getByRole('button').click();
      assert.equal((await post).status(), 303);
      await page.getByRole('heading', { name: 'Synthetic leads' }).waitFor();
    }

    await go(first('www.greenput.com') + '/privacy?view=1');
    assert.equal(page.url(), first('greenput.com') + '/privacy?view=1');
    await go(first('greenput.com') + editor, 404);
    await go(first(owner) + '/leads');
    assert.equal(new URL(page.url()).pathname, '/login');
    assert.match(await go(first(owner) + editor), /synthetic\+greenput@example\.com/);
    await submit('Create row', 'Alpha');
    await page.getByRole('link', { name: 'View owner leads' }).click();
    assert.match(await page.locator('main').innerText(), /Alpha/);
    await go(first(owner) + editor);
    await submit('Edit Alpha', 'Updated Alpha');
    await go(first('private.t4bs.com') + editor);
    const mounted = await go(first('private.t4bs.com') + '/owner/leads');
    assert.match(mounted, /synthetic\+t4bs@example\.com/);
    assert.doesNotMatch(mounted, /Alpha/);
    await go(second(owner) + editor);
    await submit('Create row', 'Beta');
    assert.doesNotMatch(await go(second(owner) + '/leads'), /Alpha/);

    await stop(first);
    await run(file, 'seed');
    const restarted = await start(file);
    await go(restarted(owner) + editor);
    assert.match(await go(restarted(owner) + '/leads?q=Alpha'), /Updated Alpha/);
    await go(restarted(owner) + editor);
    await submit('Delete Updated Alpha');
    assert.doesNotMatch(await go(restarted(owner) + '/leads'), /Alpha/);
    await go(restarted('greenput.com') + '/');
    const signup = email => page.evaluate(async email => (await fetch('/api/lead', {
      method: 'POST', headers: { accept: 'application/json' }, body: new URLSearchParams({ email, consent: 'yes' }),
    })).status, email);
    assert.equal(await signup('synthetic+signup@example.com'), 200);
    assert.equal(await signup('excluded@example.com'), 400);
    assert.match(await go(restarted(owner) + '/leads'), /synthetic\+signup@example\.com/);
    // Finish navigation away from the old origin before shutting down its asset server.
    await go(second(owner) + '/leads');
    await stop(restarted);
    await run(file, 'reset');
    const clean = await start(file);
    const reset = await go(clean(owner) + editor);
    assert.doesNotMatch(reset, /signup|Alpha/);
    assert.match(reset, /Sample greenput/);
    assert.match(await go(second(owner) + '/leads'), /Beta/);
    assert.deepEqual(refused, []);
  } finally {
    await browser.close();
    for (const origin of active.keys()) await stop(origin);
  }
});
