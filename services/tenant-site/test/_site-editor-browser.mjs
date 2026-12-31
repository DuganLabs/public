import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// The compiled portal talks only to this test's API and two SQLite stores.
// No browser profile, production cookie, public host or remote service is used.
const output = new URL('../../../dist/audit/site-editor/', import.meta.url);
async function portal(x, { width, colorScheme, address, site }, run) {
  if (process.env.EDITOR_BROWSER !== '1') return;
  const { platformAssets } = await import('./_service-authoring.mjs');
  const { assets, csp } = platformAssets();
  const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
  mkdirSync(output, { recursive: true });
  const browser = await chromium.launch({
    headless: true,
    channel: process.env.VISUAL_QA_BROWSER_CHANNEL === 'chrome' ? 'chrome' : undefined,
  });
  const tag = width + '-' + colorScheme;
  const ip = '198.51.100.' + address;
  const editorPath = site ? '/api/sites/' + site.slug + '/editor' : '/api/sites/prepare';
  try {
    const page = await browser.newPage({
      viewport: { width, height: 900 }, colorScheme, offline: true, serviceWorkers: 'block',
    });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin === 'https://app.greenput.com' && req.method() === 'GET') {
        if (url.pathname === '/settings') return route.fulfill({
          ...assets.get('/index.html'), headers: { 'content-security-policy': csp },
        });
        if (assets.has(url.pathname)) return route.fulfill(assets.get(url.pathname));
      }
      if (url.origin !== 'https://api.greenput.com') return route.abort();
      const result = await x.call(url.pathname + url.search, {
        method: req.method(), headers: { ...await req.allHeaders(), 'cf-connecting-ip': ip },
        body: req.postData() ?? undefined,
      });
      return route.fulfill({
        status: result.status, headers: Object.fromEntries(result.headers),
        body: Buffer.from(await result.arrayBuffer()),
      });
    });

    const sites = page.getByTestId('managed-sites');
    const response = (method = 'POST') => page.waitForResponse(r =>
      new URL(r.url()).pathname === editorPath && r.request().method() === method);
    const data = async res => {
      const result = await res.json();
      expect(res.status(), JSON.stringify(result.error)).toBe(200);
      return result.data;
    };
    const url = 'https://app.greenput.com/settings?tab=sites' + (site ? '&site=' + site.slug : '');
    const [initial] = await Promise.all([response('GET'), page.goto(url)]);
    const before = await data(initial);
    const editor = site ? sites.getByRole('heading', { name: 'Website', exact: true }).locator('..') : sites;
    const status = editor.locator(':scope > [role=status]');
    if (site) await status.filter({ hasText: site.domain + ' · ' + before.visibility }).waitFor();
    const open = async label => {
      const trigger = editor.locator('summary').and(editor.getByText(label, { exact: true }));
      const details = trigger.locator('..');
      if (await details.getAttribute('open') === null) {
        if (width === 1440) await trigger.press('Enter');
        else await trigger.click();
        await details.locator(':scope > section').waitFor({ state: 'visible' });
      }
      return details;
    };
    const readiness = () => open('Readiness and publication');
    const submit = async (details, action) => {
      const [res] = await Promise.all([response(), details.getByRole('button', { name: action, exact: true }).click()]);
      const state = await data(res);
      if (site) await status.filter({ hasText: 'Saved change ' + state.generation + '.' }).waitFor();
      return state;
    };
    const confirm = async label => {
      await readiness();
      const panel = await open(label);
      await panel.getByLabel('Type ' + site.domain + ' to confirm', { exact: false }).fill(site.domain);
      return submit(panel, label);
    };
    const preview = async (path, copy, button) => {
      const panel = await readiness();
      await panel.getByRole('combobox', { name: 'Preview draft' }).click();
      await page.getByRole('listbox').getByRole('option').filter({ hasText: path === '/' ? / · \/$/ : path }).click();
      await panel.getByRole('button', { name: button }).click();
      const frame = panel.frameLocator('iframe');
      await frame.getByText(copy, { exact: true }).first().waitFor();
      expect(await panel.locator('iframe').getAttribute('sandbox')).toBe('');
      if (width === 1440 && button === 'Full width preview') {
        expect((await panel.locator('iframe').boundingBox()).width).toBeGreaterThan(700);
      }
      expect(await frame.locator('form, a[href]').count()).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await panel.locator('iframe').scrollIntoViewIfNeeded();
      await page.screenshot({ path: fileURLToPath(new URL(tag + '-' + (path.split('/')[1] || 'home') + '.png', output)) });
      return frame;
    };
    try {
      const result = await run({ page, before, editor, open, submit, confirm, preview });
      expect(errors).toEqual([]);
      return result;
    } catch (err) {
      await page.screenshot({ path: fileURLToPath(new URL(tag + '-failure.png', output)) }).catch(() => {});
      throw err;
    }
  } finally {
    await browser.close();
  }
}

export async function submitProposal(x, fields) {
  const mode = fields.purpose === 'booking'
    ? { width: 390, colorScheme: 'light', address: 40 }
    : { width: 1440, colorScheme: 'dark', address: 41 };
  return portal(x, mode, async ({ page, open, submit }) => {
    const setup = await open('Create a website');
    const form = setup.getByRole('form', { name: 'Save site proposal' });
    const purpose = { booking: 'Bookable services', intake: 'Coming soon with email signup' };
    await form.getByRole('combobox', { name: 'Purpose' }).click();
    await page.getByRole('listbox').getByRole('option', { name: purpose[fields.purpose], exact: true }).click();
    if (fields.purpose==='intake') {
      await form.getByText(/No trade, schedule or payment method/).waitFor();
      expect(await form.getByRole('link').count()).toBe(0);
    } else {
      expect(await form.getByRole('link',{name:'Review services and pricing'}).getAttribute('href')).toBe('/settings?tab=services');
    }
    await page.screenshot({path:fileURLToPath(new URL(mode.width+'-purpose.png',output))});
    for (const [key, label] of Object.entries({
      name: 'Business name', slug: 'Site key', domain: 'Domain without www',
      primary: 'Brand color', headline: 'Headline', summary: 'Description',
    })) await form.getByLabel(label).fill(fields[key]);
    const receipt = await submit(form, 'Save site proposal');
    expect(receipt).toMatchObject({ siteId: fields.slug, domain: fields.domain, purpose: fields.purpose, revision: 1 });
    expect(receipt.digest).toMatch(/^[a-f0-9]{64}$/);
    await setup.getByText(fields.domain + ' · Proposal 1 · Awaiting domain and owner review', { exact: true }).waitFor();
    await form.getByRole('status').filter({ hasText: 'Saved.' }).waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: fileURLToPath(new URL(mode.width + '-proposal.png', output)) });
    return receipt;
  });
}

export async function importDocument(x, site, doc) {
  const mode = { site, width: 1440, colorScheme: 'light', address: 42 };
  return portal(x, mode, async ({ before, open, submit, preview }) => {
    const area = await open('Import a template');
    await area.getByRole('button', { name: 'View JSON schema' }).click();
    const schema = area.locator('pre').filter({ hasText: 'schemaVersion' });
    expect(JSON.parse(await schema.innerText()).properties).toMatchObject({
      schemaVersion: { const: doc.schemaVersion }, template: { const: doc.template },
    });
    const json = JSON.stringify(doc);
    await area.getByLabel('Choose a JSON file').setInputFiles({
      name: 'site.json', mimeType: 'application/json', buffer: Buffer.from(json),
    });
    await expect.poll(() => area.getByLabel('Site JSON').inputValue()).toBe(json);
    const draft = await submit(area, 'Import draft');
    expect(draft).toMatchObject({ published: before.published, visibility: 'coming-soon', approved: false });
    expect(before.draft).toBeNull();
    expect(draft.draft).toBeGreaterThan(0);
    const frame = await preview('/', doc.sections[0].props.headline, 'Full width preview');
    expect(await frame.locator('html').getAttribute('lang')).toBe(doc.lang);
    expect(await frame.locator('body').innerText()).toContain(doc.sections[1].props.submitLabel);
    expect(await (await site.read()).text()).not.toContain(doc.sections[0].props.headline);
    return draft;
  });
}

export async function checkSiteEditor(x, site) {
  if (process.env.EDITOR_BROWSER !== '1') return;
  for (const width of [390, 1440]) for (const colorScheme of ['light', 'dark']) {
    const address = (width === 390 ? 30 : 32) + Number(colorScheme === 'dark');
    await portal(x, { site, width, colorScheme, address }, async ({ before, editor, open, submit, preview, confirm }) => {
      const project = width === 390 ? 'Maple Court' : 'Silver Lane';
      const phase = colorScheme === 'light' ? 'first' : 'second';
      const summary = 'Residential lighting at ' + project + ', phase ' + (phase === 'first' ? 'one' : 'two') + '.';
      const blog = 'Our team finished the ' + phase + ' courtyard at ' + project + '.';
      const slug = 'project-notes';
      const blogPath = '/blog/' + slug;
      const workPath = '/pages/work';
      expect(before.visibility).toBe('private');
      const work = await open('Edit page · Our work');
      expect(await work.getByLabel('URL ending (required)').inputValue()).toBe('work');
      expect(await work.getByLabel('URL ending (required)').isEditable()).toBe(false);
      await work.getByLabel('Summary (required)').fill(summary);
      const pageDraft = await submit(work, 'Save draft');
      expect(before.pages.some(item => item.path === blogPath)).toBe(false);
      const post = await open('New blog post');
      await post.getByLabel('URL ending (required)').fill(slug);
      await post.getByLabel('Title (required)').fill('Project notes');
      await post.getByLabel('Summary (required)').fill('Lighting improvements at ' + project);
      await post.getByLabel('Post text (required)').fill(blog);
      await submit(post, 'Save draft');
      const revise = await open('Edit blog post · Project notes');
      expect(await revise.getByLabel('URL ending (required)').isEditable()).toBe(false);
      expect(await revise.getByLabel('URL ending (required)').inputValue()).toBe(slug);
      await revise.getByLabel('Post text (required)').fill(blog + '\nFollow-up details.');
      const draft = await submit(revise, 'Save draft');
      expect(draft.draft).toBeGreaterThan(pageDraft.draft);
      expect(draft.published).toBe(before.published);
      await preview(workPath, summary, 'Phone preview');
      const blogPreview = await preview(blogPath, blog, 'Full width preview');
      await blogPreview.getByText('Follow-up details.', { exact: true }).waitFor();
      expect(await editor.locator('summary').filter({ hasText: 'Publish draft ' + draft.draft }).count()).toBe(0);
      expect((await site.read(blogPath)).status).toBe(404);
      const approval = await confirm('Approve draft ' + draft.draft);
      expect(approval).toMatchObject({ approved: true, published: before.published, visibility: 'private' });
      const released = await confirm('Publish draft ' + draft.draft);
      expect(released).toMatchObject({ published: draft.draft, visibility: 'private' });
      expect((await site.read(workPath)).status).toBe(404);
      expect((await confirm('Show coming soon')).visibility).toBe('coming-soon');
      expect(await (await site.read()).text()).toContain('Opening soon');
      expect((await site.read(blogPath)).status).toBe(404);
      const live = await confirm('Go live with revision ' + draft.draft);
      expect(live.visibility).toBe('public');
      expect(await (await site.read(workPath)).text()).toContain(summary);
      const postHtml = await (await site.read(blogPath)).text();
      expect(postHtml).toContain(blog);
      expect(postHtml).toContain('Follow-up details.');
      const original = live.history.find(row => row.version === before.published);
      expect(original).toBeDefined();
      const restored = await confirm('Restore revision ' + original.version + ' · ' + original.published_at);
      expect(restored).toMatchObject({ draft: before.published, published: before.published, visibility: 'public' });
      expect(restored.pages.some(item => item.path === blogPath)).toBe(false);
      expect((await site.read(workPath)).status).toBe(200);
      expect(await (await site.read(workPath)).text()).toContain('Residential work');
      expect((await site.read(blogPath)).status).toBe(404);
      const hidden = await confirm('Make private');
      expect(hidden.visibility).toBe('private');
      expect((await site.read(workPath)).status).toBe(404);
      const history = await open('Change history');
      expect(await history.innerText()).toContain('Change ' + hidden.generation + ' ·');
    });
  }
}
