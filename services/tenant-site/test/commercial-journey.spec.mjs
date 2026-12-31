// Exercise the existing account, owner schedule, job, invoice and payment handlers
// against one in-memory business database. No network, provider or live binding.
// HIPOWER_INVOICE_BROWSER=1 additionally replays the three exact response bodies
// with their delivered policies in offline Chromium. GREENPUT_CONTRACTOR_BROWSER=1
// adds the linked protected browser journey using the compiled platform dist.
import { iconReference as disclosureIcon } from '../../../libs/basenative/src/icon-reference.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHmac } from 'node:crypto';
import { workspaceRouter } from '../../../apps/greenput-platform/workspace/apps/api/src/routes/workspace.ts';
import { adminRouter } from '../../../apps/greenput-platform/workspace/apps/api/src/routes/admin.ts';
import { changeOrdersRouter } from '../../../apps/greenput-platform/workspace/apps/api/src/routes/change-orders.ts';
import { jobsRouter } from '../../../apps/greenput-platform/workspace/apps/api/src/routes/jobs.ts';
import { paymentsRouter } from '../../../apps/greenput-platform/workspace/apps/api/src/routes/payments.ts';
import * as processor from '../../../apps/greenput-platform/workspace/apps/api/src/lib/stripe.ts';
import invoiceSite from '../../../apps/greenput-platform/workspace/apps/tenant-site/src/index.ts';
import { publicIntakeRouter } from '../../../apps/greenput-platform/workspace/apps/api/src/routes/intake.ts';
import { handleQuoteRequest } from '../../../apps/greenput-platform/workspace/apps/tenant-site/src/intake-routes.ts';
import apiWorker from '../../../apps/greenput-platform/workspace/apps/api/src/index.ts';
import { home as merchantAdmin, service } from './_estimates.mjs';
import { account, requestFixture, submit, choose, value } from './_service-requests.mjs';
import { slotLabel, visitLength } from '../src/service-time.js';

const origin = 'hipowerinc.com';
// Configure the synthetic merchant via the normal workspace contract. Use
// the compact BaseNative glyph as a portable, offline workspace image.
const merchantSource = new URL('../tenants/hipowerinc/', import.meta.url);
const merchantName = JSON.parse(readFileSync(new URL('content.json', merchantSource), 'utf8')).name;
// Only the mark fits the workspace's 500-character URL contract. Leave the
// surrounding tile and its theme styling in the deployed favicon.
const favicon = readFileSync(new URL('brand/favicon.svg', merchantSource), 'utf8');
const mark = favicon.match(/<path\b[^>]+\/>/)[0];
const merchantImage = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' + mark + '</svg>',
);
const jobNote = 'Sample staff scheduling reminder';
const workspace = {
  id: 'synthetic',
  name: 'Fixture',
  slug: 'fixture',
  trade: 'electrical',
  phone: '',
  email: '',
  logo_url: null,
  street: '',
  city: '',
  state: '',
  zip: '',
};
const serviceName = 'Replacement offer';
const api = 'https://api.greenput.com';
const portal = 'https://app.greenput.com';
// Use a fixture session in isolated KV and the actual Worker dispatch. No
// session, workspace, pricing row or service is read from another environment.
let nextOperator = 0;
async function serviceOperator(site, user) {
  // Independent in-memory workspaces must not share a rate-limit bucket.
  // Keep the real Worker limits within each session, including retries.
  const ip = '192.0.2.' + ++nextOperator;
  const now = Date.now();
  const sessions = new Map([['session:fixture', JSON.stringify({
    ...user, firstName: 'Example', lastName: 'Owner', email: 'operator@example.com',
    createdAt: now, expiresAt: now + 3600000,
  })]]);
  const env = {
    // Match the simulated portal address. All bindings are in memory.
    DB: site.env.GREENPUT_DB, ENVIRONMENT: 'production', SERVICE_AUTHORING_WORKSPACE_ID: user.workspaceId,
    SESSIONS: {
      get: async key => sessions.get(key) ?? null,
      put: async (key, value) => sessions.set(key, value),
      delete: async key => sessions.delete(key),
    },
  };
  const read = (path, command, method = 'POST') => apiWorker.fetch(
    new Request(api + path, {
      headers: { origin: portal, cookie: 'gp_session=fixture', 'content-type': 'application/json', 'cf-connecting-ip': ip },
      ...(command ? { method, body: JSON.stringify(command) } : {}),
    }), env, { waitUntil() {}, passThroughOnException() {} },
  );
  const settings = await read('/api/workspace');
  expect(settings.status).toBe(200);
  expect(await settings.json()).toMatchObject({
    data: { id: user.workspaceId }, capabilities: { serviceRevisions: true },
  });
  return read;
}

async function publishReplacement(site, user, width, browser = serviceBrowser) {
  const read = await serviceOperator(site, user);
  const catalog = await read('/api/services');
  expect(catalog.status).toBe(200);
  const [previous] = (await catalog.json()).data.latest;
  expect(previous).toMatchObject({ revision: 1, definition: { slug: service } });
  const definition = {
    ...previous.definition, name: serviceName, durationMinutes: 75, hourlyRateCents: 24000,
  };
  const preview = await read('/api/services', { action: 'preview', definition });
  expect(preview.status).toBe(200);
  expect(await preview.json()).toMatchObject({ data: { appointmentMinutes: 90, low: 285, high: 315 } });
  let data;
  if (browser && width) {
    const { publishService } = await import('./_service-authoring.mjs');
    data = await publishService({ site, width, api, portal, user, definition, expectedRevision: previous.revision, read });
    expect(data).toMatchObject({ revision: 2, status: 'published' });
  } else {
    const command = { action: 'stage', definition, expectedRevision: previous.revision };
    const staged = await read('/api/services', command);
    expect(staged.status).toBe(201);
    ({ data } = await staged.json());
    expect(data).toMatchObject({ revision: 2, status: 'staged' });
    expect((await read('/api/services', command)).status).toBe(409);
    expect(await (await site.visit()).text()).toContain('Sample service');
    const publish = { action: 'publish', revisionId: data.id };
    const published = await read('/api/services', publish);
    expect(published.status).toBe(200);
    expect(await published.json()).toMatchObject({ data: { id: data.id, revision: 2, status: 'published' } });
    expect((await read('/api/services', publish)).status).toBe(409);
  }
  // Workspace publication and site approval are independent. Only the
  // test harness can remap this synthetic tenant to the reviewed revision.
  expect((await site.visit()).status).toBe(404);
  const row = site.portal.prepare(
    'SELECT publication_id FROM workspace_service_revisions WHERE id=? AND workspace_id=? AND published_by=?',
  ).get(data.id, user.workspaceId, user.id);
  expect(row.publication_id).toBeTruthy();
  site.env.HIPOWER_SERVICE_RELEASES.publications = { [service]: row.publication_id };
  const readiness = await site.visit('/service-readiness');
  expect(readiness.status).toBe(200);
  expect(await readiness.text()).toContain('Mapping 1 · Revision 2 · $285.00 to $315.00');
  expect((await site.estimate()).html).toContain('75 minutes of work · 90 minutes for the appointment');
  expect(await (await site.get('hipowerinc.com/')).text()).toMatch(/Coming soon|A new site is on the way/i);
  return data.id;
}

async function exercisePayment(site, job, user, checkHistories) {
  const workspaceId = user.workspaceId;
  const db = site.portal;
  const env = {
    DB: site.env.GREENPUT_DB,
    ENVIRONMENT: 'test',
    STRIPE_SECRET_KEY: crypto.randomUUID(),
    STRIPE_WEBHOOK_SECRET: crypto.randomUUID(),
  };
  const intentId = 'fixture-' + crypto.randomUUID();
  const metadata = { workspace_id: workspaceId, job_id: job.id };
  const amount = job.total;
  const currency = 'usd';
  db.prepare('UPDATE workspaces SET stripe_account_id=? WHERE id=?').run('fixture', workspaceId);
  const initiate = (scope) =>
    paymentsRouter.fetch(
      Object.assign(
        new Request(api + '/api/payments/intent', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jobId: job.id, amount, currency }),
        }),
        { workspaceId: scope, user: { ...user, workspaceId: scope } },
      ),
      env,
    );
  const create = vi.spyOn(processor, 'createPaymentIntent').mockResolvedValue({ id: intentId });
  let paymentId;
  try {
    expect((await initiate('other')).status).toBe(404);
    expect(create).not.toHaveBeenCalled();
    const started = await initiate(workspaceId);
    expect(started.status).toBe(201);
    paymentId = (await started.json()).data.paymentId;
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][1]).toMatchObject({ amount, currency, metadata, connectedAccountId: 'fixture' });
  } finally {
    create.mockRestore();
  }

  const event = async (type, id = intentId, signed = true, patch = {}) => {
    const body = JSON.stringify({
      type,
      data: {
        object: {
          id,
          amount,
          currency,
          metadata,
          amount_received: type === 'payment_intent.succeeded' ? amount : 0,
          status: type === 'payment_intent.succeeded' ? 'succeeded' : 'requires_payment_method',
          transfer_data: { destination: 'fixture' },
          ...patch,
        },
      },
    });
    const timestamp = Math.floor(Date.now() / 1000);
    const digest = createHmac('sha256', env.STRIPE_WEBHOOK_SECRET)
      .update(timestamp + '.' + body)
      .digest('hex');
    const headers = signed ? { 'stripe-signature': `t=${timestamp},v1=${digest}` } : {};
    return paymentsRouter.fetch(new Request(api + '/api/payments/webhook', { method: 'POST', body, headers }), env);
  };
  const histories = async (status) => {
    const views = await checkHistories(status);
    for (const { body } of Object.values(views)) {
      expect(body).not.toContain(paymentId);
      expect(body).not.toContain(intentId);
    }
  };
  const read = () =>
    db
      .prepare(
        `SELECT id,job_id,workspace_id,customer_id,amount,currency,status,created_at
    FROM payments WHERE stripe_payment_intent_id=?`,
      )
      .get(intentId);
  const record = read();
  expect(record).toMatchObject({
    id: paymentId,
    job_id: job.id,
    workspace_id: workspaceId,
    customer_id: job.customer_id,
    amount,
    currency,
    status: 'pending',
  });
  expect(Date.parse(record.created_at)).toBeGreaterThanOrEqual(Date.parse(job.invoiced_at));
  const success = 'payment_intent.succeeded';
  expect((await event(success, intentId, false)).status).toBe(400);
  expect((await event(success, 'unrelated')).status).toBe(200);
  for (const patch of [
    { amount: amount + 1 },
    { amount_received: amount - 1 },
    { currency: 'eur' },
    { metadata: { ...metadata, job_id: 'unrelated' } },
    { metadata: { ...metadata, workspace_id: 'other' } },
    { transfer_data: { destination: 'other' } },
  ]) {
    expect((await event(success, intentId, true, patch)).status).toBe(200);
    expect(read()).toEqual(record);
  }
  await histories('Pending');
  expect((await event('payment_intent.payment_failed')).status).toBe(200);
  expect(read().status).toBe('failed');
  await histories('Failed');
  // A retried intent succeeds. Duplicate delivery must not create a new
  // record, mark the job paid, credit the customer or collect a lead fee.
  for (let i = 0; i < 2; i++) {
    expect((await event(success)).status).toBe(200);
    expect(read()).toEqual({ ...record, status: 'succeeded' });
    await histories('Succeeded');
  }
  expect((await event('payment_intent.payment_failed')).status).toBe(200);
  expect(read()).toEqual({ ...record, status: 'succeeded' });
  expect(db.prepare('SELECT status,paid_at FROM jobs WHERE id=?').get(job.id)).toEqual({
    status: 'invoiced',
    paid_at: null,
  });
  expect(db.prepare('SELECT total_job_value,job_count FROM customers WHERE id=?').get(job.customer_id)).toEqual({
    total_job_value: 0,
    job_count: 0,
  });
  // Rehearse an inconsistent customer link on the very same payment.
  db.exec('SAVEPOINT mismatch');
  try {
    db.prepare(
      `INSERT INTO customers(id,workspace_id,first_name,last_name,created_by)
      VALUES ('unrelated',?,'Other','Client',?)`,
    ).run(workspaceId, user.id);
    db.prepare("UPDATE payments SET customer_id='unrelated' WHERE id=?").run(paymentId);
    await histories(null);
  } finally {
    db.exec('ROLLBACK TO mismatch; RELEASE mismatch');
  }
  // The existing record has no refund amount. A late event cannot restore
  // success or replace that historical status with a decline.
  db.exec('SAVEPOINT historical_refund');
  try {
    db.prepare("UPDATE payments SET status='refunded' WHERE id=?").run(paymentId);
    await event(success);
    await event('payment_intent.payment_failed');
    await histories('Refunded');
  } finally {
    db.exec('ROLLBACK TO historical_refund; RELEASE historical_refund');
  }
  await histories('Succeeded');
  const receipt = read();
  expect(receipt).toEqual({ ...record, status: 'succeeded' });
  return () => expect(read()).toEqual(receipt);
}

// Replay the three booking views and public tab icons from the fixture.
// No credentials, live URLs or persisted HTML are needed for visual review.
const browserReview = process.env.HIPOWER_INVOICE_BROWSER === '1';
const serviceBrowser = process.env.GREENPUT_SERVICE_BROWSER === '1';

if (serviceBrowser) {
  it.each([390, 1440])('creates and withdraws a first service at %i without a customer or job', async (width) => {
    const { createSqliteD1 } = await import('@greenput/shared/testing');
    const { publishService } = await import('./_service-authoring.mjs');
    const sqlite = createSqliteD1({
      files: [fileURLToPath(new URL('../../../apps/greenput-platform/workspace/schema.sql', import.meta.url))],
      sql: [
        `INSERT INTO workspaces (id,name,slug,billing_status,stripe_customer_id,lead_fee_override_usd,timezone)
         VALUES ('one','Fixture','fixture','active','cus_fixture',7,'America/Chicago')`,
        `INSERT INTO users (id,workspace_id,email,first_name,last_name,role,password_hash,email_verified_at)
         VALUES ('owner','one','o@example.invalid','Fixture','Owner','owner','',datetime('now'))`,
        `INSERT INTO consumer_data_businesses (workspace_id,tenant_id,contractor_id,source,access_limit_per_minute)
         VALUES ('one',1,1,'fixture',10)`,
        ...Array.from({ length: 7 }, (_, day) =>
          `INSERT INTO workspace_availability(id,workspace_id,weekday,opens_at,closes_at)
           VALUES ('day-${day}','one',${day},'08:00','17:00')`,
        ),
      ],
    });
    try {
      const user = { id: 'owner', role: 'owner', workspaceId: 'one' };
      const site = { portal: sqlite.raw, env: { GREENPUT_DB: sqlite.db } };
      const read = await serviceOperator(site, user);
      const definition = {
        slug: 'ev-charger-install', name: 'Sample service', description: 'Example only',
        qualification: [{ question: 'Is the site accessible?', why: 'Check access.', qualifiesWhen: 'yes' }],
        durationMinutes: 90, hourlyRateCents: 10000, spreadPercent: 10,
      };
      const author = { site, width, api, portal, user, definition, expectedRevision: 0, read };
      const { id } = await publishService(author);
      expect(id).toBeTruthy();
      await publishService({ ...author, withdraw: id });
      for (const table of ['jobs', 'lead_meter_events']) {
        expect(sqlite.raw.prepare('SELECT count(*) AS count FROM ' + table).get().count).toBe(0);
      }
    } finally {
      sqlite.close();
    }
  }, 60000);
}
const extendedService =
  'Additional inspection of the sample system with a long item reference ' + 'Example'.repeat(9);
const creditLine = 'CO-1001: Unused conduit';
const workTitle = 'Work recorded by HiPowerInc';
const unverified = 'Customer acceptance is unverified.';
const comparison = (credited) => (credited ? '4.99 USD below the estimate' : 'Within the estimate');
function expectWork(text, work, label) {
  for (const item of ['Recorded work time', work.utc, work.duration, unverified]) {
    expect(text, label).toContain(item);
  }
}
function expectNoWork(text, work, label) {
  for (const item of [workTitle, 'Recorded work time', work.utc, work.duration, unverified]) {
    expect(text, label).not.toContain(item);
  }
}
async function inspectInvoices(frames, site) {
  const widths = [320, 390, 768, 1440];
  const themes = ['light', 'dark'];
  const { launchBrowser } = await import('../../../tools/audit/visual-qa.mjs');
  const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');
  const browser = await launchBrowser(chromium);
  const root = 'https://fixture.invalid/';
  const paper = new Map();
  try {
    // The detached fixture has a reserved origin. Supply only the same brand
    // files the actual customer page declares, without any session cookies.
    const icons = new Map();
    for (const name of ['favicon.svg', 'favicon.ico', 'favicon-light.png', 'favicon-dark.png']) {
      const response = await site.worker.fetch(new Request('https://' + account + '/' + name), site.env);
      expect(response.status, name).toBe(200);
      expect(response.headers.has('set-cookie')).toBe(false);
      expect(response.headers.get('content-type')).toMatch(/^image\//);
      icons.set(root + name, {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()),
      });
    }
    for (const width of widths)
      for (const colorScheme of themes) {
        const touch = width === 390 || width === 768;
        const page = await browser.newPage({
          viewport: { width, height: 844 },
          colorScheme,
          hasTouch: touch,
          offline: true,
          javaScriptEnabled: true,
          bypassCSP: false,
          serviceWorkers: 'block',
          reducedMotion: 'reduce',
        });
        const unexpected = [];
        let next;
        await page.route('**/*', (route) => {
          const req = route.request();
          if (req.method() === 'GET' && req.resourceType() === 'other' && icons.has(req.url())) {
            return route.fulfill(icons.get(req.url()));
          }
          if (req.url() !== next.url || req.method() !== 'GET' || !req.isNavigationRequest()) {
            unexpected.push(req.resourceType());
            return route.abort();
          }
          const headers = new Headers(next.headers);
          headers.delete('set-cookie');
          return route.fulfill({ status: 200, headers: Object.fromEntries(headers), body: next.body });
        });
        for (const { state, reference, number, invoiceNumber, issuedLabel, views, work } of frames)
          for (const [key, response] of Object.entries(views)) {
            const label = [state, width, colorScheme, key].join('-');
            const credited = state === 'credit' || state === 'credit-payment';
            next = { ...response, url: root + state + '/' + key };
            const displayed = await page.goto(next.url);
            {
              const policy = response.headers['content-security-policy'];
              expect(Boolean(policy) && displayed.headers()['content-security-policy'] === policy, label).toBe(
                true,
              );
              expect(displayed.headers()['cache-control'], label).toContain('no-store');
              expect((await page.context().cookies()).length, label).toBe(0);
            }
            const text = await page.locator('main').innerText();
            expect(text, label).toContain('This job status does not confirm a payment.');
            if (key === 'invoice') {
              expectNoWork(text, work, label);
              expect(await page.locator('main header strong').innerText(), label).toBe(merchantName);
              expect(text, label).not.toContain(jobNote);
              if (credited) {
                const logo = page.locator('main header img');
                expect(await logo.getAttribute('alt'), label).toBe('');
                expect(
                  await logo.evaluate(
                    (el) => el.complete && el.naturalWidth > 0 && getComputedStyle(el).objectFit === 'contain',
                  ),
                  label,
                ).toBe(true);
              } else {
                expect(await page.locator('main header svg').count(), label).toBe(1);
              }
              expect(await page.locator('main dd').allTextContents(), label).toContain(invoiceNumber);
              expect(text, label).toContain('Invoice total');
              expect(text, label).not.toMatch(/Total Due|Payment is due|Succeeded|Refunded/);
              const tables = page.getByRole('table');
              const fits = () =>
                page
                  .locator('[data-bn="bn-scroll"]')
                  .evaluateAll(
                    (boxes) =>
                      boxes.length > 0 &&
                      boxes.every((box) => box.scrollWidth === box.clientWidth && box.scrollLeft === 0),
                  );
              expect(await fits(), label).toBe(true);
              expect(text, label).not.toContain('Job Address');
              const lines =
                state === 'multiple'
                  ? [
                      [serviceName, '1', '$150.00', '$150.00'],
                      [extendedService, '3', '$50.00', '$150.00'],
                    ]
                  : [[serviceName, '1', '$300.00', '$300.00']];
              if (credited) {
                lines.push([creditLine, '1.5', '-$13.33', '-$19.99']);
                expect(text.match(/\$280\.01/g), label).toHaveLength(2);
              }
              expect(await tables.count(), label).toBe(lines.length);
              for (const [name, ...values] of lines) {
                const table = page.getByRole('table', { name, exact: true });
                expect(await table.getByRole('columnheader').allTextContents(), label).toEqual([
                  'Qty',
                  'Unit Price',
                  'Total',
                ]);
                expect(await table.getByRole('cell').allTextContents(), label).toEqual(values);
              }
              const gap = await page.locator('[data-bn="bn-badge"]').evaluate((badge) => {
                const note = [...document.querySelectorAll('[data-bn="bn-note"]')].find(
                  (el) => el.textContent === 'This job status does not confirm a payment.',
                );
                return note.getBoundingClientRect().top - badge.getBoundingClientRect().bottom;
              });
              expect(gap, label).toBeLessThan(16);
              const print = page.getByRole('button', { name: 'Print / Save as PDF' });
              await page.keyboard.press('Tab');
              expect(
                await print.evaluate(
                  (button) => button === document.activeElement && button.matches(':focus-visible'),
                ),
                label,
              ).toBe(true);
              {
                // Verify the actual action under the delivered policy without
                // opening a system dialog or sending anything to a printer.
                await page.evaluate(() => {
                  let calls = 0;
                  window.print = () => {
                    calls++;
                  };
                  window.countPrintRequests = () => calls;
                });
                if (touch) await print.tap();
                else await page.keyboard.press('Enter');
                expect(await page.evaluate(() => window.countPrintRequests()), label).toBe(1);
              }
              if (width === 768) {
                await page.emulateMedia({ media: 'print' });
                const ink = await page
                  .locator('main')
                  .evaluate((main) =>
                    [
                      main,
                      ...main.querySelectorAll('h1, caption, td, th, [data-bn="bn-note"], [data-bn="bn-badge"]'),
                    ].map((el) => getComputedStyle(el).color),
                  );
                // Most printers omit backgrounds. The paper palette must remain
                // readable regardless of the screen setting.
                expect(await page.locator('html').evaluate((el) => getComputedStyle(el).colorScheme)).toBe('light');
                if (colorScheme === 'light') paper.set(state, ink);
                else expect(ink, label).toEqual(paper.get(state));
                expect(await print.isVisible(), label).toBe(false);
                expect(await fits(), label).toBe(true);
                const printed = await page.locator('main').innerText();
                expect(printed.trim(), label).toBe(text.replace('Print / Save as PDF', '').trim());
                await page.screenshot({
                  fullPage: true,
                  path: fileURLToPath(
                    new URL('../../../dist/audit/hipower-invoice/' + label + '-print.png', import.meta.url),
                  ),
                });
                const pdf = await page.pdf({
                  format: 'Letter',
                  tagged: true,
                  path: fileURLToPath(
                    new URL('../../../dist/audit/hipower-invoice/' + label + '-print.pdf', import.meta.url),
                  ),
                });
                expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
                await page.emulateMedia({ media: 'screen' });
              }
            } else {
              expect(text, label).toContain(reference);
              const manual = state === 'manual' || state === 'multiple' || state === 'credit';
              const total = credited ? '280.01 USD' : '300.00 USD';
              const recorded =
                state === 'refunded' ? 'Original payment 300.00 USD · Refunded' : total + ' · Succeeded';
              if (key === 'operator') {
                expectWork(text, work, label);
                const disclosure = page.locator('main summary').filter({ hasText: 'Invoice details · ' + number });
                expect(text, label).toContain(
                  'Payment records · ' + (manual ? 'Unknown' : state === 'refunded' ? 'Refunded' : 'Succeeded'),
                );
                expect(text, label).toContain(
                  state === 'withdrawn' ? 'Contact withdrawn' : 'Email consent recorded',
                );
                expect(await page.locator('details[open]').count(), label).toBe(0);
                if (touch) await disclosure.tap();
                else {
                  for (
                    let i = 0;
                    i < 12 && !(await disclosure.evaluate((el) => el === document.activeElement));
                    i++
                  ) {
                    await page.keyboard.press('Tab');
                  }
                  expect(
                    await disclosure.evaluate(
                      (el) => el === document.activeElement && el.matches(':focus-visible'),
                    ),
                    label,
                  ).toBe(true);
                  await page.keyboard.press('Enter');
                }
                const shown = await page.locator('main details[open]').innerText();
                expect(shown, label).toContain(issuedLabel);
                expect(shown, label).toContain('Invoice total · ' + total);
                expect(shown, label).toContain('Line subtotal · ' + total);
                if (credited) expect(shown, label).toContain('2 lines match the invoice total');
                expect(shown, label).toContain(manual ? 'No linked payment records' : recorded);
                if (state === 'refunded') expect(shown, label).toContain('Refund amount unavailable');
                // Keep the sticky navigation at the top of full-page captures.
                await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
              } else if (state === 'withdrawn') {
                expectNoWork(text, work, label);
                expect(text, label).not.toContain(issuedLabel);
                expect(text, label).not.toContain('Invoice number');
                expect(text, label).toContain('You withdrew permission for this request.');
                expect(text, label).not.toMatch(/Recorded payments|300\.00 USD/);
              } else {
                expectWork(text, work, label);
                expect(text, label).toContain(workTitle);
                expect(text, label).toContain('Recorded duration');
                expect(text, label).toContain('Invoice number · ' + invoiceNumber);
                expect(text, label).toContain(issuedLabel);
                expect(text, label).toContain('Invoice total · ' + total);
                expect(text, label).toContain(comparison(credited));
                expect(text, label).toContain(manual ? 'No payment records are linked' : recorded);
              }
            }
            expect(unexpected, label).toEqual([]);
            const capture = 'hipower-invoice/' + label;
            await page.screenshot({
              fullPage: true,
              path: fileURLToPath(new URL('../../../dist/audit/' + capture + '.png', import.meta.url)),
            });
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), label).toBe(
              true,
            );
          }
        await page.close();
      }
    expect(paper.size).toBe(frames.length);
  } finally {
    await browser.close();
  }
}

function isolatedBusiness(cleanup) {
  return requestFixture(
    {
      after: (cb) => cleanup.unshift(cb),
      mock: {
        method(target, key, fn) {
          const spy = vi.spyOn(target, key).mockImplementation(fn);
          cleanup.unshift(() => spy.mockRestore());
        },
      },
    },
    { approved: false },
  );
}

// Publish a second vertical through the same API while the original electrical
// revision remains available. No tenant seed or live merchant offer is changed.
async function plumbingRequest(site, user) {
  const read = await serviceOperator(site, user);
  const definition = {
    slug: 'plumbing', name: 'Example plumbing visit', description: 'Synthetic plumbing service.',
    qualification: [{ question: 'Is access available?', why: 'Access is required.', qualifiesWhen: 'yes' }],
    durationMinutes: 60, hourlyRateCents: 12000, spreadPercent: 10,
  };
  const route = '/services/' + definition.slug;
  const staged = await read('/api/services', { action: 'stage', definition, expectedRevision: 0 });
  expect(staged.status).toBe(201);
  const { id } = (await staged.json()).data;
  const changeRelease = action => read('/api/services', { action, revisionId: id });
  expect((await site.visit(route)).status).toBe(404);
  expect((await changeRelease('publish')).status).toBe(200);
  expect((await site.visit(route)).status).toBe(404);
  const release = site.portal.prepare(`SELECT publication_id,rate_card_version_id FROM workspace_service_revisions
    WHERE id=? AND workspace_id=? AND slug=? AND published_by=?`).get(id, user.workspaceId, definition.slug, user.id);
  expect(release.publication_id).toBeTruthy();
  const mappings = site.env.HIPOWER_SERVICE_RELEASES.publications;
  mappings.plumbing = mappings[service];
  expect((await site.visit(route)).status).toBe(404);
  mappings.plumbing = release.publication_id;
  expect((await site.get(origin + route)).status).toBe(404);
  expect((await site.run(merchantAdmin + route)).status).toBe(303);
  expect((await site.visit(route, await site.signed('other@example.com'))).status).toBe(403);
  const list = await (await site.visit('/services')).text();
  for (const slug of [service, definition.slug]) expect(list).toContain('href="/services/' + slug + '"');
  expect(list).toContain(definition.name);
  const question = await (await site.visit(route)).text();
  expect(question).toContain('Is access available?');
  const token = value(question, 'token');
  const answer = choice => site.run(merchantAdmin + route, {
    method: 'POST', headers: { cookie: site.owner, origin: 'https://' + merchantAdmin },
    body: new URLSearchParams({ token, action: 'next', previous: '', answer: choice }),
  });
  const rejected = await (await answer('unknown')).text();
  expect(rejected).toContain('No estimate is available');
  expect(rejected).not.toContain('/requests/estimate/');
  const approved = await (await answer('yes')).text();
  expect(approved).toContain('$114.00 to $126.00');
  const target = '/requests/estimate/' + definition.slug + '/' + token;
  expect(approved).toContain('https://' + account + target);
  expect(site.portal.prepare('SELECT id FROM leads').all()).toHaveLength(0);
  const review = await site.open(target);
  expect((await review.post('request')).status).toBe(400);
  expect(site.portal.prepare('SELECT id FROM leads').all()).toHaveLength(0);
  const submitted = await review.post('request', { agree: 'yes' });
  expect(submitted.status).toBe(303);
  const path = submitted.headers.get('location');
  expect((await site.open(path)).html).toContain('$114.00 to $126.00');
  const { book } = await choose(site, path);
  delete mappings.plumbing;
  expect((await book()).status).toBe(409);
  expect(site.portal.prepare('SELECT id FROM jobs').all()).toHaveLength(0);
  mappings.plumbing = release.publication_id;
  return {
    path,
    async verify() {
      // Correlate the exact revision, consented request, qualified lead and
      // job with the receiver ledger, independent of the customer price.
      const result = site.portal.prepare(`SELECT q.quote_low,q.quote_high,j.total,j.status,m.price_usd,m.payment_status
        FROM consumer_service_requests r
        JOIN pricing_quote_sessions q ON q.id=r.session_id AND q.fsm_version_id=r.revision_id
        JOIN leads l ON l.id=q.lead_id AND l.workspace_id=q.workspace_id AND l.qualified_at IS NOT NULL
        JOIN consent_records c ON c.id=r.consent_id AND c.lead_id=l.id AND c.workspace_id=l.workspace_id
        JOIN consumer_service_bookings b ON b.request_id=r.id
        JOIN jobs j ON j.id=b.job_id AND j.customer_id=r.customer_id AND j.workspace_id=l.workspace_id
        JOIN lead_meter_events m ON m.job_id=j.id AND m.lead_id=l.id AND m.workspace_id=j.workspace_id
        WHERE r.id=? AND r.revision_id=? AND q.rate_card_version_id=? AND q.workspace_id=?
          AND c.purpose='quote-and-schedule' AND m.service_type='plumbing' AND m.vertical='plumbing'`)
        .all(path.split('/').at(-1), id, release.rate_card_version_id, user.workspaceId);
      expect(result).toEqual([{ quote_low: 114, quote_high: 126, total: 12000, status: 'scheduled',
        price_usd: 1, payment_status: 'paid' }]);
      expect(site.portal.prepare('SELECT id FROM deposits').all()).toHaveLength(0);
      expect((await changeRelease('withdraw')).status).toBe(200);
      expect((await site.visit(route)).status).toBe(404);
      expect((await answer('yes')).status).toBe(409);
      expect(await (await site.visit()).text()).toContain('Sample service');
      expect(site.portal.prepare('SELECT id FROM jobs').all()).toHaveLength(1);
    },
  };
}

it.each([
  { slug: service, async prepare(site, user) {
    await publishReplacement(site, user);
    return { path: await submit(site) };
  } },
  { slug: 'plumbing', prepare: plumbingRequest },
])('collects one staged HiPower account booking fee without manual or card-update interaction for $slug', async ({ prepare }) => {
  const cleanup = [];
  try {
    const site = await isolatedBusiness(cleanup);
    const workspaceId = 'test-business';
    const customerId = 'cus_account_booking_fixture';
    Object.assign(site.env, {
      ENVIRONMENT: 'staging',
      SELF_BOOKING_COLLECTION_WORKSPACE_ID: workspaceId,
    });
    site.portal.prepare('UPDATE workspaces SET stripe_customer_id=?,lead_fee_override_usd=1 WHERE id=?')
      .run(customerId, workspaceId);
    const day = 86400000;
    site.portal.prepare('UPDATE consumer_data_policies SET access_ms=?,retention_ms=?')
      .run(4 * day, 5 * day);
    await site.grant();
    const { path, verify } = await prepare(site, { id: 'tester', workspaceId, role: 'owner' });
    const { book } = await choose(site, path);
    const metered = () => site.portal.prepare(
      'SELECT id, status, payment_status, stripe_payment_intent_id FROM lead_meter_events',
    ).all();
    expect(metered()).toHaveLength(0);

    expect((await book()).status).toBe(303);
    expect((await book()).status).toBe(303);
    expect(metered()).toHaveLength(1);
    const [{ id }] = metered();
    expect(metered()[0]).toMatchObject({
      status: 'pending', payment_status: 'self_booking_queued',
    });
    const calls = [];
    const fake = vi.spyOn(globalThis, 'fetch');
    const original = fake.getMockImplementation();
    fake.mockImplementation(async (input, init) => {
      const url = new URL(String(input));
      expect(url.origin).toBe('https://api.stripe.com');
      if (url.pathname === '/v1/customers/' + customerId && init.method === 'GET') {
        return Response.json({ id: customerId, invoice_settings: { default_payment_method: 'pm_fixture' } });
      }
      if (url.pathname === '/v1/payment_intents' && init.method === 'POST') {
        const params = new URLSearchParams(init.body);
        calls.push({
          amount: params.get('amount'),
          meter: params.get('metadata[meter_event_id]'),
          key: new Headers(init.headers).get('idempotency-key'),
        });
        return Response.json({ id: 'pi_meter_fixture', status: 'succeeded', amount: 100, currency: 'usd' });
      }
      throw Error('Fixture received an unexpected provider request');
    });
    try {
      const stagedApi = {
        DB: site.env.GREENPUT_DB, ENVIRONMENT: 'staging',
        STRIPE_SECRET_KEY: 'sk_test_account_booking_fixture',
        SELF_BOOKING_COLLECTION_WORKSPACE_ID: workspaceId,
      };
      await Promise.all([
        apiWorker.scheduled({}, stagedApi), apiWorker.scheduled({}, stagedApi),
      ]);
      await apiWorker.scheduled({}, stagedApi);
    } finally {
      fake.mockImplementation(original);
    }
    expect(calls).toEqual([{ amount: '100', meter: id, key: 'lead-fee-' + id }]);
    expect(metered()[0]).toMatchObject({
      status: 'invoiced', payment_status: 'paid', stripe_payment_intent_id: 'pi_meter_fixture',
    });
    expect(site.portal.prepare('SELECT count(*) AS n FROM payments').get().n).toBe(0);
    if (verify) await verify();
  } finally {
    for (const dispose of cleanup) await dispose();
  }
});


const contractorBrowser = process.env.GREENPUT_CONTRACTOR_BROWSER === '1';
if (contractorBrowser) {
  it.each([390, 1440])(
    'links a private service to a confirmed appointment and reviewed invoice at %i',
    async (width) => {
      const cleanup = [];
      const after = (callback) => cleanup.unshift(callback);
      const user = { id: 'tester', workspaceId: 'test-business', role: 'owner' };
      try {
        const site = await isolatedBusiness(cleanup);
        const db = site.portal;
        const day = 86400000;
        db.prepare('UPDATE consumer_data_policies SET access_ms=?,retention_ms=?').run(4 * day, 5 * day);
        const revision = await publishReplacement(site, user, width, true);
        const { reviewAppointment } = await import('./_customer-journey.mjs');
        const { path, start, book, checkInvoice } = await reviewAppointment({ site, width, after });
        expect((await book()).status).toBe(303);
        // Replay the original confirmed POST, without a second UI submission.
        expect((await book()).status).toBe(303);
        const job = db
          .prepare(
            `SELECT j.* FROM consumer_service_requests r
        JOIN consumer_service_bookings b ON b.request_id=r.id
        JOIN jobs j ON j.id=b.job_id AND j.customer_id=r.customer_id
        JOIN pricing_quote_sessions q ON q.id=r.session_id AND q.fsm_version_id=r.revision_id AND q.workspace_id=j.workspace_id
        WHERE r.id=? AND r.revision_id=?`,
          )
          .get(path.split('/').at(-1), revision);
        expect(job).toMatchObject({
          workspace_id: user.workspaceId,
          customer_id: 'linked',
          status: 'scheduled',
          total: 30000,
        });
        expect(Date.parse(job.scheduled_start)).toBe(Date.parse(start));
        expect(Date.parse(job.scheduled_end) - Date.parse(start)).toBe(90 * 60000);
        const { confirmWork } = await import('./_contractor-journey.mjs');
        const time = new Date(Date.parse(start) + 5 * 60000);
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(time);
        const read = await serviceOperator(site, user);
        await confirmWork({
          width,
          api,
          portal,
          job,
          read,
          advance: (minutes) => vi.setSystemTime(Date.now() + minutes * 60000),
        });
        await checkInvoice();
        const issued = db
          .prepare('SELECT status,total,actual_start,actual_end,invoiced_at FROM jobs WHERE id=?')
          .get(job.id);
        expect(issued).toMatchObject({ status: 'invoiced', total: 30000, actual_start: time.toISOString() });
        expect(Date.parse(issued.actual_end) - Date.parse(issued.actual_start)).toBe(40 * 60000);
        expect(Date.parse(issued.invoiced_at)).toBeGreaterThan(Date.parse(issued.actual_end));
        for (const table of [
          'consumer_service_requests',
          'pricing_quote_sessions',
          'consent_records',
          'jobs',
          'lead_meter_events',
        ]) {
          expect(db.prepare('SELECT count(*) AS n FROM ' + table).get().n, table).toBe(1);
        }
        expect(
          db.prepare("SELECT count(*) AS n FROM activity_log WHERE entity_id=? AND action='invoiced'").get(job.id).n,
        ).toBe(1);
        expect(db.prepare('SELECT count(*) AS n FROM payments').get().n).toBe(0);
        expect(db.prepare('SELECT job_id,status,payment_status FROM lead_meter_events').get()).toMatchObject({
          job_id: job.id,
          status: 'pending',
          payment_status: null,
        });
      } finally {
        vi.useRealTimers();
        for (const close of cleanup) await close();
      }
    },
    120000,
  );
}

const paidReviews = contractorBrowser ? { 'paid-review-390': 390, 'paid-review-1440': 1440 } : {};
it.each(['confirm', 'manual', 'direct finish', 'credit', 'credit-payment', ...Object.keys(paidReviews)])(
  'merchant and customer evidence for one linked booking, %s',
  async (action) => {
    const cleanup = [];
    const operatorWidth = paidReviews[action];
    const paired = action === 'credit-payment' || operatorWidth > 0;
    const credited = action === 'credit' || paired;
    const withPayment = action === 'confirm' || paired;
    const workspaceId = 'test-business';
    const user = { workspaceId, id: 'tester', role: 'owner' };
    try {
      const site = await isolatedBusiness(cleanup);
      const configured = await workspaceRouter.fetch(
        Object.assign(
          new Request(api + '/api/workspace', {
            method: 'PATCH',
            headers: { origin: portal, 'content-type': 'application/json' },
            body: JSON.stringify({ name: merchantName, logoUrl: credited ? merchantImage : null }),
          }),
          { workspaceId, user },
        ),
        { DB: site.env.GREENPUT_DB, ENVIRONMENT: 'test' },
      );
      expect(configured.status).toBe(200);
      expect((await configured.json()).data.name).toBe(merchantName);
      // Choose the synthetic terms before consent. The appointment is more
      // than a day out, so the one-hour unit-test grant would have expired.
      const day = 24 * 60 * 60 * 1000;
      site.portal.prepare('UPDATE consumer_data_policies SET access_ms=?,retention_ms=?').run(4 * day, 5 * day);

      await site.grant();
      const original = (await site.estimate()).target;
      const width = action === 'confirm' ? 390 : action === 'credit' ? 1440 : undefined;
      const revision = await publishReplacement(site, user, width);
      expect((await site.open(original)).response.status).toBe(409);
      const path = await submit(site);
      const list = await site.open(path);
      expect(list.html).toContain('$285.00 to $315.00');
      const reference = list.html.match(/Request reference · [0-9A-F]{4}(?:-[0-9A-F]{4}){2}/)?.[0];
      const { book, start } = await choose(site, path);
      const jobs = (view = '') => site.get('admin.' + origin + '/jobs' + (view ? '?view=' + view : ''));
      expect(reference).toBeTruthy();
      site.env.HIPOWER_JOBS_ENABLED = 'true';
      const queued = await (await jobs('requests')).text();
      for (const field of [reference, serviceName, 'Email consent recorded', 'Lead status · Qualified']) {
        expect(queued).toContain(field);
      }
      const count = (table) => site.portal.prepare('SELECT count(*) AS n FROM ' + table).get().n;
      expect(count('lead_meter_events')).toBe(0);
      expect((await book()).status).toBe(303);
      expect((await book()).status).toBe(303);
      expect(count('jobs')).toBe(1);
      expect(count('lead_meter_events')).toBe(1);
      expect(count('consent_records')).toBe(1);
      expect(count('consumer_service_requests')).toBe(1);
      // Even the exact internal session reference is never a public quote capability.
      const session = site.portal.prepare('SELECT id FROM pricing_quote_sessions').get();
      const legacy = await publicIntakeRouter.fetch(
        new Request(api + '/api/public/intake/sessions/' + session.id),
        { DB: site.env.GREENPUT_DB, ENVIRONMENT: 'test' },
      );
      expect(legacy.status).toBe(404);
      const legacySite = await handleQuoteRequest(
        new Request('https://fixture.greenput.com/quote/s/' + session.id),
        { DB: site.env.GREENPUT_DB, ENVIRONMENT: 'test' },
        { ...workspace, id: workspaceId },
      );
      expect(legacySite.kind).toBe('none');
      expect(
        site.portal.prepare('SELECT fsm_version_id,quote_low,quote_high FROM pricing_quote_sessions').get(),
      ).toMatchObject({ fsm_version_id: revision, quote_low: 285, quote_high: 315 });
      const requestId = path.split('/').at(-1);
      const job = site.portal
        .prepare(
          `SELECT j.* FROM jobs j JOIN consumer_service_bookings b ON b.job_id=j.id
        JOIN consumer_service_requests r ON r.id=b.request_id AND r.customer_id=j.customer_id
        WHERE r.id=? AND r.session_id=? AND r.revision_id=?`,
        )
        .get(requestId, session.id, revision);
      expect(job).toMatchObject({
        workspace_id: workspaceId,
        customer_id: 'linked',
        total: 30000,
        status: 'scheduled',
      });
      expect(Date.parse(job.scheduled_start)).toBe(Date.parse(start));
      // Distinguish the original appointment from the merchant's recorded
      // work, even after invoicing and a later manual job status change.
      const actual = {
        startUtc: new Date(Date.parse(job.scheduled_start) + 5 * 60000).toISOString(),
        endUtc: new Date(Date.parse(job.scheduled_end) - 2 * 60000).toISOString(),
      };
      const work = { utc: slotLabel(actual, 'UTC'), duration: visitLength(actual) };
      expect(work.duration).toBe('83 minutes');
      const number = 'Job #' + job.job_number.replace(/^#/, '');
      const scheduled = await (await jobs()).text();
      expect(scheduled).toContain(number + ' · Scheduled');
      expect(scheduled).toContain(reference);
      expect(await (await jobs('requests')).text()).not.toContain(reference);
      // A public link requires the production address policy. This fixture
      // has only local SQLite. The processor fixture has its own test mode.
      const env = { DB: site.env.GREENPUT_DB, ENVIRONMENT: 'production' };
      // Query the protected route with the synthetic platform identity
      // supplied by its middleware. Job, payment and fee share one fixture.
      const adminRead = (path) =>
        adminRouter.fetch(
          Object.assign(new Request(api + '/api/admin/' + path), {
            adminSession: { isAdmin: true, adminId: 'fixture', email: 'admin@example.invalid' },
          }),
          env,
        );
      const finalCents = credited ? 28001 : 30000;
      const finalPrice = credited ? '280.01' : '300.00';
      // The existing schema deliberately reports unknown fee totals until
      // migration 060 supplies reversal evidence. Verify the underlying
      // linked pending row separately from any aggregate and merchant receipt.
      const reversals = site.portal
        .prepare('PRAGMA table_info(lead_meter_events)')
        .all()
        .some((column) => column.name === 'refund_status');
      const platformRecords = async (status, cents = finalCents) => {
        const response = await adminRead('metrics');
        expect(response.status).toBe(200);
        expect(response.headers.get('cache-control')).toContain('no-store');
        const { data } = await response.json();
        const none = { count: 0, cents: 0 };
        expect(data).not.toHaveProperty('revenue');
        expect(data.jobs).toBe(1);
        expect(data.records).toEqual({
          jobValue: { count: 1, cents },
          customerPayments:
            status === 'Succeeded' ? { count: 1, cents: finalCents } : status === 'mismatch' ? null : none,
          pendingFees: reversals ? { count: 1, cents: 500 } : null,
          paidFees: reversals ? none : null,
        });
        expect(
          site.portal
            .prepare('SELECT workspace_id,job_id,price_usd,status,payment_status FROM lead_meter_events')
            .all(),
        ).toEqual([
          { workspace_id: workspaceId, job_id: job.id, price_usd: 5, status: 'pending', payment_status: null },
        ]);
        return data;
      };
      await platformRecords(null, 30000);
      const transition = (suffix, body) =>
        jobsRouter.fetch(
          Object.assign(
            new Request(api + '/api/jobs/' + job.id + suffix, {
              method: body ? 'PATCH' : 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(body ?? {}),
            }),
            { workspaceId, user },
          ),
          env,
        );
      const invoice = () =>
        jobsRouter.fetch(
          Object.assign(new Request(api + '/api/jobs/' + job.id + '/invoice'), { workspaceId, user }),
          env,
        );
      let share, issuedLabel;
      const invoiceNumber = job.job_number;
      const invoices = async (marked) => {
        const documents = [];
        for (const response of [await invoice(), await invoiceSite.fetch(new Request(share), env)]) {
          expect(response.status).toBe(200);
          expect(response.headers.get('cache-control')).toContain('no-store');
          const html = await response.text();
          expect(html).toContain('<dt>Invoice No</dt><dd>' + invoiceNumber + '</dd>');
          expect(html).not.toContain(reference);
          expect(html).toContain('Sample Client');
          expect(html).toContain('<strong>' + merchantName + '</strong>');
          expect(html.includes(merchantImage)).toBe(credited);
          expect(html).not.toMatch(/Booked by the homeowner|<h2>Notes<\/h2>/);
          expect(html).not.toContain(jobNote);
          expect(html).not.toMatch(/Additional outlet|Extra receptacle|CO-1002/);
          expect(html).toContain('<caption data-bn="bn-row"><strong>' + serviceName + '</strong></caption>');
          expect(html).toContain('<dt>Subtotal</dt><dd>$' + finalPrice + '</dd>');
          expect(html).toContain('<dt>Invoice total</dt><dd><strong>$' + finalPrice + '</strong>');
          if (credited) {
            expect(html).toContain('<caption data-bn="bn-row"><strong>' + creditLine + '</strong></caption>');
            expect(html).toContain('<td>-$19.99</td>');
          }
          expect(html).not.toMatch(/PAID|Total Due|Payment is due|Succeeded|Refunded|Payment records/);
          expect(html.includes('Job marked paid')).toBe(marked);
          expect(html.includes('This job status does not confirm a payment.')).toBe(marked);
          documents.push({ body: html, headers: Object.fromEntries(response.headers) });
        }
        expect(documents[0].body).toBe(documents[1].body);
        const policy = documents[0].headers['content-security-policy'];
        expect(policy).toMatch(/script-src 'sha256-[A-Za-z0-9+/]+=*';/);
        expect(documents[1].headers['content-security-policy']).toBe(policy);
        return documents[1];
      };
      const changes = () => site.portal.prepare('SELECT total_changes() AS n').get().n;
      const histories = async (status, { marked = false, withdrawn = false, lines = credited ? 2 : 1 } = {}) => {
        const customer = await site.open(path);
        const before = changes();
        const operator = await jobs('history');
        expect(customer.response.status).toBe(200);
        expect(operator.status).toBe(200);
        const schedule = await operator.text();
        expect(changes()).toBe(before);
        expect(operator.headers.get('cache-control')).toContain('no-store');
        expect(operator.headers.get('content-security-policy')).toContain("script-src 'none'");
        expect(schedule).toContain(number + ' · ' + (marked ? 'Marked paid' : 'Invoiced'));
        expectWork(schedule, work, 'merchant history');
        expect(schedule.includes('Contact withdrawn')).toBe(withdrawn);
        expect(schedule.includes('Email consent recorded')).toBe(!withdrawn);
        expect(schedule).not.toMatch(/Sample Client|sample@example|test-business/);
        for (const id of [job.id, session.id, requestId]) expect(schedule).not.toContain(id);
        expect(schedule).toContain('Payment records · ' + (status ?? 'Unknown'));
        const details =
          schedule.match(/<details data-bn="accordion" data-variant="default">[\s\S]*?<\/details>/g) ?? [];
        expect(details).toHaveLength(1);
        const [evidence] = details;
        expect(evidence).toContain('<summary>Invoice details · ' + number + disclosureIcon('down') + '</summary>');
        expect(evidence).toContain(issuedLabel);
        expect(evidence).toContain('Invoice total · ' + finalPrice + ' USD');
        expect(evidence).toContain('Line subtotal · ' + finalPrice + ' USD');
        expect(evidence).toContain((lines === 1 ? '1 line matches' : '2 lines match') + ' the invoice total');
        expect(evidence).toContain(
          'Balance, void status and settlement are unverified. GreenPut fees are separate.',
        );
        expect(evidence).not.toMatch(
          /Totals differ|Invoice issue time unknown|Payment details unavailable|Earlier job payment/,
        );
        expect(customer.html).toContain(marked ? 'Job marked paid' : 'Invoiced');
        const token = site.portal.prepare('SELECT invoice_token FROM jobs WHERE id=?').get(job.id).invoice_token;
        for (const html of [schedule, customer.html]) {
          expect(html).toContain(reference);
          expect(html.includes('This job status does not confirm a payment.')).toBe(marked);
          expect(html).not.toContain(token);
          expect(html).not.toContain(creditLine);
          if (status !== 'Succeeded') expect(html).not.toContain('· Succeeded');
        }
        if (withdrawn) {
          expectNoWork(customer.html, work, 'withdrawn receipt');
          expect(customer.html).not.toContain(issuedLabel);
          expect(customer.html).not.toContain('Invoice number');
          expect(customer.html).toContain('You withdrew permission for this request.');
          expect(customer.html).not.toMatch(/Recorded payments|300\.00 USD/);
        } else {
          expectWork(customer.html, work, 'customer receipt');
          expect(customer.html).toContain(workTitle);
          expect(customer.html).toContain('Recorded duration');
          expect(customer.html).toContain('Invoice number · ' + invoiceNumber);
          expect(customer.html).toContain(issuedLabel);
          expect(customer.html).toContain('$285.00 to $315.00');
          expect(customer.html).toContain('Invoice total · ' + finalPrice + ' USD');
          expect(customer.html).toContain(comparison(credited));
        }
        for (const html of withdrawn ? [evidence] : [evidence, customer.html]) {
          const amounts = html.match(/[\d,]+\.\d\d USD · [A-Za-z]+/g) ?? [];
          expect(amounts).toEqual(status ? [finalPrice + ' USD · ' + status] : []);
          if (status === 'Refunded') {
            expect(html).toContain('Original payment ' + finalPrice + ' USD · Refunded');
            expect(html).toContain('Refund amount unavailable');
          }
        }
        if (!status) {
          expect(evidence).toContain('No linked payment records');
          expect(customer.html).toContain('No payment records are linked to this appointment.');
        }
        return {
          operator: { body: schedule, headers: Object.fromEntries(operator.headers) },
          customer: { body: customer.html, headers: Object.fromEntries(customer.response.headers) },
        };
      };
      const frames = [];
      const review = async (state, status, options) => {
        await platformRecords(status);
        const views = await histories(status, { marked: true, ...options });
        const document = await invoices(true);
        frames.push({
          state,
          reference,
          number,
          invoiceNumber,
          issuedLabel,
          work,
          views: { invoice: document, ...views },
        });
        return document.body;
      };
      vi.useFakeTimers({ toFake: ['Date'] });
      site.env.HIPOWER_PAYMENT_HISTORY_ENABLED = 'true';
      try {
        if (action === 'direct finish') {
          site.env.HIPOWER_WORK_RECEIPT_ENABLED = 'true';
          site.env.HIPOWER_INVOICE_REVIEW_ENABLED = 'true';
          vi.setSystemTime(new Date(actual.endUtc));
          const changed = await transition('', { status: 'completed', actualEnd: actual.endUtc });
          expect(changed.status).toBe(200);
          expect(site.portal.prepare('SELECT actual_start,actual_end FROM jobs WHERE id=?').get(job.id)).toEqual({
            actual_start: null,
            actual_end: actual.endUtc,
          });
          expect((await transition('/invoice')).status).toBe(200);
          for (const text of [(await site.open(path)).html, await (await jobs('history')).text()]) {
            expect(text).toContain('Recorded finish');
            expect(text).toContain(actual.endUtc.replace('T', ' ').replace('.000Z', ' UTC'));
            expect(text).toContain('Duration unavailable');
            expect(text).not.toMatch(/Recorded duration|Recorded work time unavailable/);
            expect(text).toContain('Invoice total · 300.00 USD');
          }
          expect(count('jobs')).toBe(1);
          expect(count('lead_meter_events')).toBe(1);
          expect(count('payments')).toBe(0);
          return;
        }
        for (const [status, field, time] of [
          ['in_progress', 'actualStart', actual.startUtc],
          ['completed', 'actualEnd', actual.endUtc],
        ]) {
          vi.setSystemTime(new Date(time));
          const changed = await transition('', { status, [field]: time });
          expect(changed.status).toBe(200);
          expect((await changed.json()).data.status).toBe(status);
        }
        expect(site.portal.prepare('SELECT actual_start,actual_end FROM jobs WHERE id=?').get(job.id)).toEqual({
          actual_start: actual.startUtc,
          actual_end: actual.endUtc,
        });
        expectNoWork((await site.open(path)).html, work, 'customer default');
        expectNoWork(await (await jobs('history')).text(), work, 'merchant default');
        site.env.HIPOWER_WORK_RECEIPT_ENABLED = 'true';
        expectWork((await site.open(path)).html, work, 'customer before invoice');
        expectWork(await (await jobs('history')).text(), work, 'merchant before invoice');
        if (action === 'manual') {
          // Reopening preserves the recorded interval in GreenPut. It cannot
          // establish a second visit or remain visible as completed work.
          expect((await transition('', { status: 'in_progress' })).status).toBe(200);
          expectNoWork((await site.open(path)).html, work, 'reopened job');
          expectNoWork(await (await jobs('history')).text(), work, 'reopened history');
          expect((await transition('', { status: 'completed' })).status).toBe(200);
          const finished = (await site.open(path)).html;
          expectWork(finished, work, 'completed again');
          expect(finished.split('Recorded duration')).toHaveLength(2);
        }
        expect((await invoice()).status).toBe(400);
        // Use the reviewed Worker endpoints for approval, issue and the staff mark.
        // Retain the older client's manual credit as an independent control.
        const staff = paired ? await serviceOperator(site, user) : null;
        if (credited) {
          // A separate booking returns unused materials. The original estimate
          // stays on file while an approved, signed line revises the invoice.
          const change = (path, body = {}) =>
            changeOrdersRouter.fetch(
              Object.assign(
                new Request(api + '/api/change-orders/' + path, {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify(body),
                }),
                { workspaceId, user },
              ),
              env,
            );
          const proposed = await change('', {
            jobId: job.id,
            title: 'Material credit',
            lineItems: [{ description: 'Unused conduit', quantity: 1.5, unitPrice: -1333 }],
          });
          expect(proposed.status).toBe(201);
          const { data: order } = await proposed.json();
          expect(order).toMatchObject({
            jobId: job.id,
            status: 'proposed',
            number: 'CO-1001',
            totalBefore: 30000,
            priceDelta: -1999,
          });
          await platformRecords(null, 30000);
          const approve = () =>
            staff
              ? staff('/api/change-orders/' + order.id + '/approve/reviewed', { expectedJobTotal: job.total })
              : change(order.id + '/approve');
          if (operatorWidth) {
            const { reviewAcrossCredit } = await import('./_invoice-overlap.mjs');
            await reviewAcrossCredit({ width: operatorWidth, portal, api, job, order, staff });
            expect(site.portal.prepare(
              'SELECT status,total,invoice_token,invoiced_at,paid_at FROM jobs WHERE id=? AND workspace_id=?',
            ).get(job.id, workspaceId)).toEqual({
              status: 'completed', total: 28001, invoice_token: null, invoiced_at: null, paid_at: null,
            });
            expect(site.portal.prepare(
              "SELECT count(*) AS n FROM activity_log WHERE entity_type='job' AND entity_id=? AND action IN ('invoiced','paid')",
            ).get(job.id).n).toBe(0);
            expect(count('payments')).toBe(0);
          } else {
            expect((await approve()).status).toBe(200);
          }
          expect((await approve()).status).toBe(409);
          expect(
            site.portal
              .prepare(
                `SELECT total_after FROM change_order_events
            WHERE workspace_id=? AND change_order_id=? AND action='approved'`,
              )
              .all(workspaceId, order.id),
          ).toEqual([{ total_after: 28001 }]);
          expect(
            site.portal
              .prepare(
                `SELECT quantity,unit_price,total FROM job_line_items
            WHERE job_id=? AND description=?`,
              )
              .all(job.id, creditLine),
          ).toEqual([{ quantity: 1.5, unit_price: -1333, total: -1999 }]);
          expect(
            site.portal
              .prepare('SELECT quote_low,quote_high FROM pricing_quote_sessions WHERE id=?')
              .get(session.id),
          ).toEqual({ quote_low: 285, quote_high: 315 });
          await platformRecords(null);
        }
        // Editing a job note through the normal staff action must not turn
        // it into a line on either invoice, even after sharing the document.
        const saveNote = async (note) => {
          const edit = await transition('', { notes: note });
          expect(edit.status).toBe(200);
          expect(
            site.portal.prepare('SELECT notes FROM jobs WHERE id=? AND workspace_id=?').get(job.id, workspaceId)
              .notes,
          ).toBe(note);
        };
        if (action === 'credit') await saveNote(jobNote);
        let checkReceipt, invoicedAt;
        for (const [operation, status] of [
          ['invoice', 'invoiced'],
          ['paid', 'paid'],
        ]) {
          vi.setSystemTime(Date.now() + 60000);
          let attempt = () => transition('/' + operation);
          if (staff) {
            const jobPath = '/api/jobs/' + job.id;
            const review = await staff(jobPath + '/billing-review');
            expect(review.status).toBe(200);
            const { data } = await review.json();
            expect(data).toMatchObject({
              id: job.id,
              jobNumber: job.job_number,
              customerId: job.customer_id,
              customerName: 'Sample Client',
              total: 28001,
              status: operation === 'invoice' ? 'completed' : 'invoiced',
              invoicedAt: invoicedAt ?? null,
            });
            const { jobNumber, customerId, total } = data;
            const body = { jobNumber, customerId, total };
            if (operation === 'paid') body.invoicedAt = data.invoicedAt;
            if (operatorWidth && operation === 'paid') {
              // This client must read back a lost reply without repeating the mark.
              const { confirmWork } = await import('./_contractor-journey.mjs');
              await confirmWork({ width: operatorWidth, api, portal, job, read: staff, paidReview: body });
              continue;
            }
            attempt = () => staff(jobPath + '/' + operation + '/reviewed', body);
          }
          const results = await Promise.all([attempt(), attempt()]);
          expect(results.map((r) => r.status).sort(), operation).toEqual([200, 409]);
          const accepted = await results.find((r) => r.ok).json();
          expect(accepted.data.status).toBe(status);
          {
            const refused = await results.find((r) => !r.ok).json();
            expect(refused.error.code).toBe(staff ? 'JOB_CHANGED' : 'INVALID_TRANSITION');
          }
          expect((await attempt()).status).toBe(staff ? 409 : 400);
          if (operation === 'invoice') {
            const issued = site.portal.prepare('SELECT * FROM jobs WHERE id=?').get(job.id);
            invoicedAt = issued.invoiced_at;
            expect(Date.parse(issued.invoiced_at)).toBeGreaterThan(Date.parse(issued.actual_end));
            issuedLabel =
              'Issued ' +
              new Date(issued.invoiced_at).toLocaleString('en-US', {
                timeZone: 'UTC',
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
                timeZoneName: 'short',
              });
            expect(issued.total).toBe(finalCents);
            expect(count('job_line_items')).toBe(credited ? 2 : 1);
            share = accepted.share.url;
            const original = await invoices(false);
            if (action === 'credit') {
              vi.setSystemTime(Date.now() + 60000);
              await saveNote(jobNote + ' revised');
              expect((await invoices(false)).body).toBe(original.body);
              expect((await site.open(path)).html).not.toContain(jobNote);

              // Reopen the same link and private copy after normal staff edits.
              // The current renderer reads the job fields separately from Bill To.
              const editInvoiceJob = async (fields) => {
                expect((await transition('', fields)).status).toBe(200);
                const record = site.portal
                  .prepare(
                    `SELECT job_number, invoiced_at, total, notes FROM jobs
                     WHERE id=? AND workspace_id=? AND invoice_token=?`,
                  )
                  .get(job.id, workspaceId, issued.invoice_token);
                expect(record).toEqual({
                  job_number: invoiceNumber,
                  invoiced_at: invoicedAt,
                  total: finalCents,
                  notes: jobNote + ' revised',
                });
                return (await invoices(false)).body;
              };
              expect(original.body).toContain('<dt>Job</dt><dd data-bn="bn-row">' + issued.title + '</dd>');
              expect(original.body).not.toContain('Job Address');
              const edited = await editInvoiceJob({
                title: 'Replacement & inspection',
                street: 'Sample site A & B',
                city: 'Example Town',
                state: 'ZZ',
                zip: '00000',
              });
              expect(edited).toContain('<dt>Job</dt><dd data-bn="bn-row">Replacement &amp; inspection</dd>');
              expect(edited).toMatch(
                />Job Address<\/p>\s*<p [^>]+>Sample site A &amp; B<br>Example Town, ZZ 00000<\/p>/,
              );
              for (const field of [/<dt>Date<\/dt><dd>[^<]+<\/dd>/, />Bill To<\/p>.*?<\/div>/s]) {
                const before = original.body.match(field)?.[0];
                expect(before).toBeTruthy();
                expect(edited.match(field)?.[0]).toBe(before);
              }
              const restored = await editInvoiceJob({
                title: issued.title, street: '', city: '', state: '', zip: '',
              });
              expect(restored).toBe(original.body);
            }
            expect(count('payments')).toBe(0);
            // Enabling the receipt does not disclose amounts to the merchant.
            const summary = await (await jobs('history')).text();
            expect(summary).toContain(number + ' · Invoiced');
            expectWork(summary, work, 'merchant without invoice review');
            expect(summary).not.toMatch(/Invoice details|USD/);
            site.env.HIPOWER_INVOICE_REVIEW_ENABLED = 'true';
            await histories(null);
            vi.setSystemTime(Date.now() + 60000);
            if (withPayment) {
              checkReceipt = await exercisePayment(site, issued, user, async (status) => {
                // One case changes the customer link on a succeeded row.
                const mismatched =
                  !status && site.portal.prepare("SELECT id FROM payments WHERE status='succeeded'").get();
                await platformRecords(mismatched ? 'mismatch' : status);
                return histories(status);
              });
              expect((await invoices(false)).body).toBe(original.body);
            }
            if (action === 'confirm') {
              site.env.HIPOWER_WORK_RECEIPT_ENABLED = 'false';
              const justPayments = (await site.open(path)).html;
              expectNoWork(justPayments, work, 'customer with payment history only');
              expect(justPayments).toContain('300.00 USD · Succeeded');
              expect(justPayments).not.toMatch(/Invoice total ·|Invoice number/);
              expect(justPayments).not.toContain(issuedLabel);
              const justInvoice = await (await jobs('history')).text();
              expectNoWork(justInvoice, work, 'merchant with invoice review only');
              expect(justInvoice).toContain('Invoice total · 300.00 USD');
              site.env.HIPOWER_WORK_RECEIPT_ENABLED = 'true';
              site.env.HIPOWER_PAYMENT_HISTORY_ENABLED = 'false';
              const justWork = (await site.open(path)).html;
              expectWork(justWork, work, 'customer without payment history');
              expect(justWork).toContain('Invoice number · ' + invoiceNumber);
              expect(justWork).toContain(issuedLabel);
              expect(justWork).toContain('Invoice total · 300.00 USD');
              expect(justWork).not.toMatch(/Recorded payments|300\.00 USD · Succeeded/);
              expect(await (await jobs('history')).text()).toContain('300.00 USD · Succeeded');
              site.env.HIPOWER_PAYMENT_HISTORY_ENABLED = 'true';
              site.env.HIPOWER_INVOICE_REVIEW_ENABLED = 'false';
              const hidden = await (await jobs('history')).text();
              expectWork(hidden, work, 'merchant with invoice review paused');
              expect(hidden).toContain('Payment records · Succeeded');
              expect(hidden).not.toMatch(/Invoice details|USD/);
              expect((await site.open(path)).html).toContain('300.00 USD · Succeeded');
              site.env.HIPOWER_INVOICE_REVIEW_ENABLED = 'true';
              const operator = site.env.GREENPUT_PROVIDER_OPERATOR;
              site.env.GREENPUT_PROVIDER_OPERATOR = { ...operator, workspaceId: 'other' };
              expect((await jobs('history')).status).toBe(404);
              site.env.GREENPUT_PROVIDER_OPERATOR = operator;
              site.portal.exec('SAVEPOINT demotion');
              try {
                site.portal
                  .prepare("UPDATE users SET role='admin' WHERE id=? AND workspace_id=?")
                  .run(user.id, workspaceId);
                expect((await jobs('history')).status).toBe(403);
              } finally {
                site.portal.exec('ROLLBACK TO demotion; RELEASE demotion');
              }
            }
          }
        }
        // The operator's mark credits the customer once. It must never replace
        // the processor record or fabricate one for an unpaired manual mark.
        if (withPayment) checkReceipt();
        if (action === 'confirm') {
          const marked = await review('retried', 'Succeeded');
          site.portal.exec('SAVEPOINT after_mark');
          try {
            site.portal.prepare("UPDATE payments SET status='refunded' WHERE job_id=?").run(job.id);
            expect(await review('refunded', 'Refunded')).toBe(marked);
          } finally {
            site.portal.exec('ROLLBACK TO after_mark; RELEASE after_mark');
          }
          const receipt = await site.open(path);
          expect((await receipt.post('withdraw')).status).toBe(303);
          expect(await review('withdrawn', 'Succeeded', { withdrawn: true })).toBe(marked);
          expect(
            site.portal
              .prepare(
                `SELECT c.revoke_source FROM consent_records c
            JOIN consumer_service_requests r ON r.consent_id=c.id WHERE r.id=?`,
              )
              .get(requestId).revoke_source,
          ).toBe('consumer_account');
        } else if (credited) {
          await review(paired ? 'credit-payment' : 'credit', paired ? 'Succeeded' : null);
        } else {
          await review('manual', null);
          // Keep the same job and total. Roll back the two-line layout fixture.
          site.portal.exec('SAVEPOINT invoice_layout');
          try {
            site.portal
              .prepare('UPDATE job_line_items SET unit_price=15000,total=15000 WHERE job_id=?')
              .run(job.id);
            site.portal
              .prepare(
                `INSERT INTO job_line_items(id,job_id,description,quantity,unit_price,total)
              VALUES ('sample-line',?,?,3,5000,15000)`,
              )
              .run(job.id, extendedService);
            await review('multiple', null, { lines: 2 });
          } finally {
            site.portal.exec('ROLLBACK TO invoice_layout; RELEASE invoice_layout');
          }
        }
        expect((await site.open('/requests')).html).toContain('Job marked paid');
        expect(count('payments')).toBe(withPayment ? 1 : 0);
      } finally {
        vi.useRealTimers();
      }
      if (browserReview && !operatorWidth) await inspectInvoices(frames, site);
      expect(
        site.portal
          .prepare('SELECT total_job_value,job_count FROM customers WHERE workspace_id=? AND id=?')
          .get(workspaceId, job.customer_id),
      ).toMatchObject({ total_job_value: finalCents, job_count: 1 });
      expect(
        site.portal
          .prepare(
            `SELECT action FROM activity_log WHERE workspace_id=? AND entity_type='job'
        AND entity_id=? AND action IN ('invoiced','paid') ORDER BY action`,
          )
          .all(workspaceId, job.id),
      ).toEqual([{ action: 'invoiced' }, { action: 'paid' }]);
      expect(count('lead_meter_events')).toBe(1);
      expect(
        site.portal
          .prepare('SELECT workspace_id,job_id,price_usd,status,payment_status FROM lead_meter_events')
          .get(),
      ).toEqual({
        workspace_id: workspaceId,
        job_id: job.id,
        price_usd: 5,
        status: 'pending',
        payment_status: null,
      });
    } finally {
      for (const close of cleanup) await close();
    }
  },
  browserReview || serviceBrowser || contractorBrowser ? 120000 : 10000,
);
