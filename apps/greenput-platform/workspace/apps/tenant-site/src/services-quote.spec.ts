import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { join, resolve } from 'node:path';
import { createSqliteD1, type SqliteD1 } from '@greenput/shared/testing';
import { loadFlattenedSeed } from '../../../libs/shared/pricing/src/seed-loader';
import handler from './index.js';
import type { Env } from './env.js';

const ROOT = resolve(__dirname, '../../..');
const SEED_DIR = join(ROOT, 'seeds', 'pricing');
const { rateCard, machines } = loadFlattenedSeed(SEED_DIR);
const workspace = '00000000-0000-4000-8000-000000000001';
const publicSlugs = ['ev-charger-install', 'panel-service-upgrade'];
const ev = machines.find((machine) => machine.slug === publicSlugs[0])!;
const q = (value: string) => "'" + value.replace(/'/g, "''") + "'";

let sqlite: SqliteD1;
let env: Env;

beforeEach(() => {
  sqlite = createSqliteD1({
    files: [
      resolve(ROOT, 'schema.sql'),
      resolve(ROOT, 'scripts/preview/seed.sql'),
    ],
    sql: [
      "UPDATE workspaces SET timezone='America/Chicago' WHERE id=" +
        q(workspace),
      "INSERT INTO workspace_availability (id,workspace_id,weekday,opens_at,closes_at,is_open) VALUES ('demo-open'," +
        q(workspace) +
        ",1,'08:00','17:00',1)",
      "INSERT INTO rate_cards (id, workspace_id, name) VALUES ('rc'," +
        q(workspace) +
        ",'Published demo rates')",
      "INSERT INTO rate_card_versions (id, rate_card_id, version_number, rates_json, status) VALUES ('rcv','rc',1," +
        q(JSON.stringify(rateCard)) +
        ",'published')",
      ...machines.flatMap((m, i) => [
        'INSERT INTO pricing_fsms (id,workspace_id,slug,vertical,name,description,current_version_id) VALUES (' +
          [
            q('fsm' + i),
            publicSlugs.includes(m.slug) ? q(workspace) : 'NULL',
            q(m.slug),
            q(m.vertical),
            q(m.name),
            "''",
            q('fsmv' + i),
          ].join(',') +
          ')',
        'INSERT INTO pricing_fsm_versions (id,fsm_id,version_number,graph_json,status) VALUES (' +
          [
            q('fsmv' + i),
            q('fsm' + i),
            '1',
            q(JSON.stringify(m)),
            "'published'",
          ].join(',') +
          ')',
      ]),
    ],
  });
  env = { DB: sqlite.db, ENVIRONMENT: 'test' };
});
afterEach(() => sqlite.close());

const host = 'https://demo.greenput.com';
const fetchPage = (url: string, init?: RequestInit) =>
  handler.fetch(new Request(url, { redirect: 'manual', ...init }), env);
const sessions = () => sqlite.rows('pricing_quote_sessions');
const start = (flow: string) =>
  fetchPage(host + '/quote/start', {
    method: 'POST',
    body: new URLSearchParams({ flow }),
  });

describe('the same published catalog drives the storefront and intake', () => {
  it('starts the exact service from its card and opens at the first question', async () => {
    const services = await fetchPage(host + '/services');
    expect(services.status).toBe(200);
    const card = (await services.text())
      .split('<li data-bn="bn-info-card">')
      .find((part) => part.startsWith('<h2>' + ev.name + '</h2>'))
      ?.split('</li>')[0];
    expect(card).toContain('<form method="post" action="/quote/start"');
    expect(card).toContain(
      '<input type="hidden" name="flow" value="ev-charger-install">',
    );
    expect(sessions()).toHaveLength(0);

    const started = await start('ev-charger-install');
    expect(started.status).toBe(303);
    const location = started.headers.get('Location') ?? '';
    expect(location).toMatch(/^\/quote\/s\/[0-9a-f-]{36}$/);
    expect(sessions()).toHaveLength(1);
    const first = await fetchPage(host + location);
    expect(first.status).toBe(200);
    expect(await first.text()).toContain('name="stateId"');
  });

  it('offers only owned ready services across home, services, contact and structured data', async () => {
    for (const path of ['/', '/services', '/contact']) {
      const html = await (await fetchPage(host + path)).text();
      expect(html).toContain(ev.name);
      expect(html).not.toContain('Ceiling Fan Installation');
      expect(html).not.toContain('ev_charger');
      expect(html).not.toContain('full range');
      const json =
        /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html);
      expect(json).not.toBeNull();
      const offers = JSON.parse(json?.[1] ?? '{}').makesOffer;
      expect(offers).toHaveLength(publicSlugs.length);
      expect(
        offers.map(
          (offer: { itemOffered: { name: string } }) => offer.itemOffered.name,
        ),
      ).toContain(ev.name);
      if (path === '/contact') {
        expect(html).toContain('<option value="ev-charger-install">');
      }
    }
    const quote = await (await fetchPage(host + '/quote')).text();
    expect(quote).toContain('Check pricing online');
    expect(quote.match(/action="\/quote\/start"/g)).toHaveLength(
      publicSlugs.length,
    );
    expect(sessions()).toHaveLength(0);
  });

  it('uses the same number of D1 reads with one service or two', async () => {
    const reads = vi.spyOn(env.DB, 'prepare');
    try {
      const populated = await fetchPage(host + '/services');
      expect(
        (await populated.text()).match(/action="\/quote\/start"/g),
      ).toHaveLength(2);
      const count = reads.mock.calls.length;
      reads.mockClear();
      sqlite.raw.exec(
        "UPDATE pricing_fsms SET current_version_id=NULL WHERE slug='panel-service-upgrade'",
      );
      const reduced = await fetchPage(host + '/services');
      expect(
        (await reduced.text()).match(/action="\/quote\/start"/g),
      ).toHaveLength(1);
      expect(reads.mock.calls).toHaveLength(count);
    } finally {
      reads.mockRestore();
    }
  });

  it('rejects global, historical and unknown selections without writes', async () => {
    for (const flow of ['troubleshooting-callout', 'ev_charger', 'unknown']) {
      expect((await start(flow)).status).toBe(404);
    }
    const contact = (serviceType: string) =>
      fetchPage(host + '/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          firstName: 'Jane',
          lastName: 'Smith',
          email: 'jane@example.com',
          serviceType,
        }),
      });
    const inquiries = () =>
      sqlite
        .rows<{ source: string; service_type: string }>('leads')
        .filter((row) => row.source === 'website');
    for (const serviceType of [
      'ev_charger',
      'troubleshooting-callout',
      ev.name,
    ]) {
      const refused = await contact(serviceType);
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({
        error: { field: 'serviceType' },
      });
    }
    expect(sessions()).toHaveLength(0);
    expect(inquiries()).toHaveLength(0);
    expect((await contact('ev-charger-install')).status).toBe(200);
    expect(inquiries()[0]?.service_type).toBe(ev.vertical);
  });

  it('withholds a managed reservation and empties the list when booking readiness is lost', async () => {
    sqlite.raw.exec(
      'INSERT INTO rate_card_versions (id,rate_card_id,version_number,rates_json,status) ' +
        "SELECT 'managed-rate',rate_card_id,2,rates_json,status FROM rate_card_versions WHERE id='rcv';" +
        'INSERT INTO workspace_service_revisions (id,workspace_id,slug,revision,rate_card_version_id,definition_json) ' +
        "SELECT current_version_id,workspace_id,slug,1,'managed-rate','{}' FROM pricing_fsms WHERE slug='ev-charger-install'",
    );
    const html = await (await fetchPage(host + '/services')).text();
    expect(html).not.toContain(ev.name);
    expect(html).toContain('panel-service-upgrade');
    expect((await start('ev-charger-install')).status).toBe(404);

    sqlite.raw.exec(
      "UPDATE workspace_availability SET is_open=0 WHERE id='demo-open'",
    );
    const quoteResponse = await fetchPage(host + '/quote');
    expect(quoteResponse.status).toBe(200);
    const empty = await quoteResponse.text();
    expect(empty).toContain('No online estimates yet');
    expect(empty).toContain('<title>Ask about your job');
    expect(empty).toContain(
      '<h1 id="quote-heading" data-bn="bn-large-title">Ask about your job</h1>',
    );
    expect(empty).not.toContain('Get a price');
    expect(empty).not.toContain('Instant price');
    const icons = [
      ...empty.matchAll(/<link rel="icon"[^>]+href="([^"]+)"/g),
    ].map((match) => match[1]);
    expect(icons).toEqual(['/favicon-gp-v1.ico', '/favicon-gp-v1.svg']);
    expect(empty).not.toContain('action="/quote/start"');
    const fallback = await (await fetchPage(host + '/services')).text();
    expect(fallback).toContain('No services are listed yet');
    expect(fallback).not.toContain('makesOffer');
    expect(sessions()).toHaveLength(0);
  });
});

describe('workers.dev preview keeps ?slug= through the quote', () => {
  const HOST = 'https://greenput-tenant-staging.example.workers.dev';

  it('carries ?slug= on every same-site link and form', async () => {
    const html = await (await fetchPage(`${HOST}/services?slug=demo`)).text();
    const internal = [
      ...html.matchAll(/\s(?:href|action)="(\/(?!\/)[^"]*)"/g),
    ].map((m) => m[1]);
    const pages = internal.filter(
      (p) => !/^\/(css|js|fonts|img|favicon)/.test(p) && !p.startsWith('/#'),
    );
    expect(pages.length).toBeGreaterThan(5);
    for (const p of pages) expect(p, p).toMatch(/[?&]slug=demo(&|#|$)/);
    expect(html).toContain('action="/quote/start?slug=demo"');
  });

  it('keeps the slug on the redirect into the session', async () => {
    const fd = new FormData();
    fd.set('flow', 'ev-charger-install');
    const started = await fetchPage(`${HOST}/quote/start?slug=demo`, {
      method: 'POST',
      body: fd,
    });
    expect(started.status).toBe(303);
    const location = started.headers.get('Location') ?? '';
    expect(location).toMatch(/^\/quote\/s\/[0-9a-f-]{36}\?slug=demo$/);
    const first = await (await fetchPage(`${HOST}${location}`)).text();
    expect(first).toContain('Question 1 of about');
    expect(first).toMatch(/action="\/quote\/s\/[0-9a-f-]{36}\?slug=demo"/);
  });

  it('leaves real hosts alone', async () => {
    const html = await (
      await fetchPage('https://demo.greenput.com/services?slug=demo')
    ).text();
    expect(html).not.toContain('slug=demo');
  });
});
