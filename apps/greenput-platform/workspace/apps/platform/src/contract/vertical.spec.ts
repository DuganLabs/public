import { resolve } from 'node:path';
import { it, expect } from 'vitest';
import { createSqliteD1 } from '@greenput/shared/testing';
import {
  loadFlattenedSeed,
  readFixture,
} from '../../../../libs/shared/pricing/src/seed-loader';
import { intakeRouter } from '../../../api/src/routes/intake';
import { workspaceRouter } from '../../../api/src/routes/workspace';
import { buildTestDeps, tick } from '../test/helpers';
import { renderSettingsRoute } from '../routes/settings/settings';

it('manages shared services through Settings, the Worker routers and an isolated database', async () => {
  const root = resolve(__dirname, '../../../..');
  const directory = resolve(root, 'seeds/pricing');
  const { machines, rateCard } = loadFlattenedSeed(directory);
  const fixture = readFixture(
    resolve(directory, 'fixtures/12-troubleshoot-diagnostic.json'),
  );
  const service = machines.find((m) => m.slug === fixture.machine);
  if (!service) throw Error('Missing diagnostic fixture');
  const sqlite = createSqliteD1({
    files: [resolve(root, 'schema.sql')],
    sql: [
      `INSERT INTO workspaces(id,name,slug,trade,timezone) VALUES('w','Slate Fixture','slate','electrical','UTC')`,
      `INSERT INTO users(id,workspace_id,email,first_name,last_name,role,password_hash,email_verified_at)
        VALUES('u','w','slate@example.com','Slate','Fixture','owner','',datetime('now'))`,
      `INSERT INTO consumer_data_businesses(workspace_id,tenant_id,contractor_id,source,access_limit_per_minute)
        VALUES ('w',1,1,'test',10)`,
      "INSERT INTO rate_cards(id,name) VALUES('default','Template')",
    ],
  });
  sqlite.raw
    .prepare(
      "INSERT INTO rate_card_versions(id,rate_card_id,version_number,rates_json,status) VALUES ('base','default',1,?,'published')",
    )
    .run(JSON.stringify(rateCard));
  sqlite.raw
    .prepare(
      "INSERT INTO pricing_fsms(id,slug,vertical,name,current_version_id) VALUES ('f',?,?,?,'v1')",
    )
    .run(service.slug, service.vertical, service.name);
  sqlite.raw
    .prepare(
      "INSERT INTO pricing_fsm_versions(id,fsm_id,version_number,graph_json,status) VALUES ('v1','f',1,?,'published')",
    )
    .run(JSON.stringify(service));
  const user = {
    id: 'u',
    workspaceId: 'w',
    firstName: 'Slate',
    lastName: 'Fixture',
    email: 'slate@example.com',
    role: 'owner' as const,
  };
  const originalUrl = window.location.href;
  window.history.replaceState({}, '', '/settings?tab=services');
  const deps = buildTestDeps({
    fetch: async (input, init) => {
      const path = String(input);
      const request = Object.assign(
        new Request('https://api.greenput.com' + path, init),
        { workspaceId: 'w', user },
      );
      request.headers.set('origin', 'https://app.greenput.com');
      const env = { DB: sqlite.db, ENVIRONMENT: 'production' };
      if (path === '/api/workspace') return workspaceRouter.fetch(request, env);
      if (path === '/api/intake/vertical')
        return intakeRouter.fetch(request, env);
      return Response.json({ data: {} });
    },
  });
  deps.auth.setUser(user);
  const view = renderSettingsRoute(deps);
  document.body.append(view.element);
  try {
    await tick();
    await tick();
    const panel = document.querySelector<HTMLElement>(
      '[data-testid=vertical-services]',
    );
    if (!panel)
      throw Error('Missing shared services ' + document.body.textContent);
    async function click(label: string) {
      const control = Array.from(panel?.querySelectorAll('button') ?? []).find(
        (item) => item.textContent === label,
      );
      if (!control)
        throw Error('Missing ' + label + ' in ' + panel?.textContent);
      control.click();
      await tick();
      await tick();
    }
    const field = (name: string) => {
      const element = panel.querySelector<HTMLInputElement>(
        '[name="' + name + '"]',
      );
      if (!element) throw Error('Missing ' + name);
      return element;
    };
    await click('View shared services');
    await click('Set rates');
    field('hourly').value = '125.50';
    await click('Save rate version');
    expect(sqlite.rows('rate_cards')).toHaveLength(1);
    field('terms').checked = true;
    expect(panel.querySelector('form')?.checkValidity()).toBe(true);
    await click('Save rate version');
    expect(panel.textContent).toContain('Rates saved');
    expect(sqlite.rows('vertical_service_subscriptions')).toHaveLength(0);
    await click('Choose ' + service.name);
    field('zips').value = '78704, 01234';
    field('expiry').value = '2099-06-06';
    field('qualified').checked = true;
    await click('Confirm subscription');
    expect(panel.textContent).toContain('Subscription confirmed');
    expect(panel.textContent).toContain('01234');
    await click('Try ' + service.name);
    for (let i = 0; i < 15 && panel.querySelector('form'); i++) {
      for (const input of panel.querySelectorAll<HTMLInputElement>(
        'input,select',
      )) {
        expect(fixture.answers).toHaveProperty(input.name);
        input.value = String(fixture.answers[input.name]);
      }
      await click('Continue');
    }
    expect(panel.textContent).toContain('180 minutes');
    expect(panel.textContent).toContain('No available times');
    await click('Back to shared services');
    await click('Review withdrawal of ' + service.name);
    field('withdraw').checked = true;
    await click('Withdraw subscription');
    expect(panel.textContent).toContain('Subscription withdrawn');
    expect(sqlite.rows('jobs')).toHaveLength(0);
    expect(sqlite.rows('leads')).toHaveLength(0);
  } finally {
    view.dispose();
    document.body.replaceChildren();
    window.history.replaceState({}, '', originalUrl);
    sqlite.close();
  }
});
