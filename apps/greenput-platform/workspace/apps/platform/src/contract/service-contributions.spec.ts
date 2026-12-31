import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { createSqliteD1 } from '@greenput/shared/testing';
import { loadFlattenedSeed } from '../../../../libs/shared/pricing/src/seed-loader';
import {
  providerContributions,
  reviewContributions,
} from '../../../api/src/routes/service-contributions';
import { buildTestDeps, tick } from '../test/helpers';
import {
  contributionPanel,
  contributionReview,
} from '../routes/settings/service-contributions';

// The Worker tests exercise the session middleware. Here the isolated route
// fixtures supply the principals to exercise both sides of the real UI wire.
it('simulates before submission, invalidates stale previews and separately confirms release and rollback', async () => {
  const root = resolve(__dirname, '../../../..');
  const { machines, rateCard } = loadFlattenedSeed(
    resolve(root, 'seeds/pricing'),
  );
  const service = machines[0];
  if (!service) throw Error('Missing seed');
  const sqlite = createSqliteD1({
    files: [resolve(root, 'schema.sql')],
    sql: [
      "INSERT INTO workspaces(id,name,billing_status) VALUES('reed','Reed','active')",
      "INSERT INTO users(id,workspace_id,email,first_name,last_name,role,password_hash,email_verified_at) VALUES('test','reed','test@example.com','Test','User','owner','',datetime('now'))",
      "INSERT INTO consumer_data_businesses(workspace_id,tenant_id,contractor_id,source,access_limit_per_minute) VALUES('reed',1,1,'test',10)",
      "INSERT INTO admin_users(id,email) VALUES('editor','editor@example.com')",
      "INSERT INTO rate_cards(id,name) VALUES('card','Template')",
    ],
  });
  sqlite.raw
    .prepare(
      "INSERT INTO rate_card_versions(id,rate_card_id,version_number,rates_json,status) VALUES('card','card',1,?,'published')",
    )
    .run(JSON.stringify(rateCard));
  sqlite.raw
    .prepare(
      "INSERT INTO pricing_fsms(id,slug,vertical,name,current_version_id) VALUES('f',?,?,?,'base')",
    )
    .run(service.slug, service.vertical, service.name);
  sqlite.raw
    .prepare(
      "INSERT INTO pricing_fsm_versions(id,fsm_id,version_number,graph_json,status) VALUES('base','f',1,?,'published')",
    )
    .run(JSON.stringify(service));
  const env = {
    DB: sqlite.db,
    ENVIRONMENT: 'production',
    SERVICE_LIBRARY_ADMIN_ID: 'editor',
  } as never;
  const request = (init?: RequestInit) => {
    const req = new Request('https://api.greenput.com', init);
    req.headers.set('origin', 'https://app.greenput.com');
    return req;
  };
  const deps = buildTestDeps({
    fetch: (_input, init) =>
      providerContributions(
        Object.assign(request(init), {
          workspaceId: 'reed',
          user: { workspaceId: 'reed', id: 'test', role: 'owner' as const },
        }),
        env,
      ),
  });
  vi.stubGlobal('fetch', (_url: string, init?: RequestInit) =>
    reviewContributions(
      Object.assign(request(init), { workspaceId: 'platform' }),
      env,
      'editor',
    ),
  );
  const panel = contributionPanel(deps, () => true);
  const controller = new AbortController();
  const reviewer = contributionReview(controller.signal);
  async function click(root: HTMLElement, label: string) {
    const control = Array.from(root.querySelectorAll('button')).find(
      (c) => c.textContent === label,
    );
    if (!control) throw Error('Missing ' + label + ' in ' + root.textContent);
    control.click();
    await tick();
    await tick();
  }
  try {
    document.body.append(panel);
    await click(panel, 'Open service proposals');
    for (const el of panel.querySelectorAll<HTMLInputElement>(
      'input:enabled,select:enabled',
    ))
      expect(el.labels?.length).toBe(1);
    const ask = panel.querySelector<HTMLInputElement>('[name=ask1]');
    const why = panel.querySelector<HTMLInputElement>('[name=why1]');
    if (!ask || !why) throw Error('Question controls missing');
    ask.value = 'Is there a detached garage?';
    why.value = 'Confirm the route.';
    await click(panel, 'Simulate proposal');
    expect(panel.textContent).toContain('unknown → manual review');
    expect(sqlite.rows('vertical_service_proposals')).toHaveLength(0);
    ask.value = 'Is the garage separate?';
    ask.dispatchEvent(new Event('input', { bubbles: true }));
    expect(panel.textContent).not.toContain('Submit for GreenPut review');
    await click(panel, 'Simulate proposal');
    await click(panel, 'Submit for GreenPut review');
    expect(panel.textContent).toContain('Draft 1 submitted');
    expect(panel.textContent).not.toContain('Approve proposal');
    document.body.append(reviewer);
    await click(reviewer, 'Review provider proposals');
    await click(reviewer, 'Simulate every branch');
    await click(reviewer, 'Approve proposal');
    await click(reviewer, 'Confirm approve proposal');
    await click(reviewer, 'Publish to shared catalog');
    expect(sqlite.rows('vertical_service_releases')).toHaveLength(0);
    await click(reviewer, 'Confirm publish to shared catalog');
    expect(sqlite.rows('vertical_service_releases')).toHaveLength(1);
    await click(reviewer, 'Roll back shared release');
    await click(reviewer, 'Confirm roll back shared release');
    expect(reviewer.textContent).toContain('rolled-back');
    expect(sqlite.rows('vertical_service_releases')).toHaveLength(2);
  } finally {
    controller.abort();
    vi.unstubAllGlobals();
    document.body.replaceChildren();
    sqlite.close();
  }
});
