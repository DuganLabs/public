/**
 * Just enough of a D1 binding for apps/tenant-site to render its shell.
 *
 * The tenant shell — header, nav, footer — is where the header-overflow and
 * brand-truncation defects live, and it only renders once the Worker has
 * resolved a hostname to a workspace row. Without a workspace the Worker
 * returns its bare branded 404, which has no nav at all and so cannot
 * demonstrate either defect.
 *
 * A stub rather than a seeded database on purpose: this test has to run on a
 * pull request, on a runner with no Cloudflare credentials, and the layout
 * property it asserts does not depend on where the row came from. The
 * optional quote fixture supplies the workspace-owned catalog projection,
 * its published rate and a bookable window.
 */

export interface TenantStubOptions {
  /** Workspace display name. Long names are the point of TS-05. */
  name?: string;
  slug?: string;
  trade?: string;
  /** One ready, published service owned by this workspace. */
  quote?: boolean;
  /** A sent proposal and a public invoice the document routes can render. */
  documents?: boolean;
}

interface StubRow {
  [key: string]: unknown;
}

const WORKSPACE_ID = '00000000-0000-4000-8000-000000000001';

const QUOTE_FLOW: StubRow = {
  id: '00000000-0000-4000-8000-000000000010',
  workspace_id: WORKSPACE_ID,
  slug: 'ev-charger-install',
  name: 'Level 2 EV charger',
  description: 'Check pricing for a Level 2 home charger installation.',
  vertical: 'ev_charger',
  current_version_id: '00000000-0000-4000-8000-000000000011',
};

const QUOTE_RATE: StubRow = {
  id: 'demo-rate-version',
  rate_card_id: 'demo-rate-card',
  version_number: 1,
  status: 'published',
  rates_json: JSON.stringify({ materials: { catalog: {} } }),
};

const BOOKING_WINDOW: StubRow = {
  weekday: 1,
  opens_at: '08:00',
  closes_at: '17:00',
  is_open: 1,
};

const ESTIMATE: StubRow = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Panel upgrade',
  estimate_number: 'EST-0042',
  subtotal: 180000,
  tax_rate: 8.25,
  tax_amount: 14850,
  total: 194850,
  notes: 'Includes the breaker.',
  valid_until: '2026-12-01',
  status: 'sent',
  line_items: JSON.stringify([
    {
      type: 'material',
      description: '200A panel',
      quantity: 1,
      unitPrice: 120000,
      total: 120000,
    },
    {
      type: 'labor',
      description: 'Install',
      quantity: 4,
      unitPrice: 15000,
      total: 60000,
    },
  ]),
};

const INVOICE_JOB: StubRow = {
  id: '00000000-0000-4000-8000-000000000020',
  job_number: 'JOB-1001',
  title: 'Panel upgrade',
  invoiced_at: '2026-10-01T15:00:00.000Z',
  paid_at: null,
  total: 194850,
  notes: 'Thank you.',
  street: '18 Oak St',
  city: 'Rivertown',
  state: 'TX',
  zip: '78701',
};

const INVOICE_CUSTOMER: StubRow = {
  first_name: 'Ada',
  last_name: 'Lovelace',
  company: null,
  email: 'ada@example.com',
  phone: '+15125550100',
  street: '18 Oak St',
  city: 'Rivertown',
  state: 'TX',
  zip: '78701',
};

const INVOICE_LINES: StubRow[] = [
  {
    id: '00000000-0000-4000-8000-000000000021',
    description: '200A panel',
    quantity: 1,
    unit_price: 120000,
    total: 120000,
  },
];

class StubStatement {
  constructor(
    private readonly sql: string,
    private readonly row: StubRow,
    private readonly options: TenantStubOptions,
    private readonly bindings: readonly unknown[] = [],
  ) {}

  bind(...bindings: unknown[]): StubStatement {
    return new StubStatement(this.sql, this.row, this.options, bindings);
  }

  private get readyFixture(): boolean {
    return this.options.quote === true && this.bindings[0] === WORKSPACE_ID;
  }

  async first<T>(): Promise<T | null> {
    // This legacy demo has no managed service revisions. Keep unknown
    // schema reads distinct from a confirmed pre-052 fixture.
    if (
      /FROM\s+sqlite_master\b/i.test(this.sql) &&
      this.sql.includes("name='workspace_service_revisions'")
    )
      return { n: 0 } as T;
    if (this.readyFixture && /FROM\s+rate_card_versions/i.test(this.sql))
      return QUOTE_RATE as T;
    if (this.readyFixture && /FROM\s+lead_meter_events/i.test(this.sql))
      return { n: 0 } as T;
    if (/FROM\s+workspaces/i.test(this.sql)) return this.row as T;
    if (this.options.documents && /FROM\s+estimates/i.test(this.sql))
      return ESTIMATE as unknown as T;
    if (this.options.documents && /FROM\s+jobs/i.test(this.sql))
      return INVOICE_JOB as unknown as T;
    if (this.options.documents && /FROM\s+customers/i.test(this.sql))
      return INVOICE_CUSTOMER as unknown as T;
    return null;
  }

  async all<T>(): Promise<{ results: T[]; success: true }> {
    if (this.readyFixture) {
      if (/JOIN\s+pricing_fsm_versions/i.test(this.sql))
        return {
          results: [
            { id: QUOTE_FLOW.id, version: QUOTE_FLOW.current_version_id } as T,
          ],
          success: true,
        };
      if (/FROM\s+pricing_fsms/i.test(this.sql))
        return { results: [QUOTE_FLOW as T], success: true };
      if (/FROM\s+workspace_availability\b/i.test(this.sql))
        return { results: [BOOKING_WINDOW as T], success: true };
    }
    if (this.options.documents && /job_line_items/i.test(this.sql))
      return { results: INVOICE_LINES as unknown as T[], success: true };
    return { results: [], success: true };
  }

  async run(): Promise<{ success: true }> {
    return { success: true };
  }
}

export function tenantStubEnv(options: TenantStubOptions = {}): unknown {
  const row: StubRow = {
    id: WORKSPACE_ID,
    name: options.name ?? 'Rivertown Electric',
    slug: options.slug ?? 'demo',
    trade: options.trade ?? 'electrical',
    phone: '(512) 555-0142',
    email: 'hello@rivertown.example',
    logo_url: null,
    street: '118 Mill Race Rd',
    city: 'Rivertown',
    state: 'TX',
    zip: '78701',
    license_num: null,
    custom_hostname: null,
    custom_domain_status: null,
    timezone: 'America/Chicago',
    booking_lead_hours: 24,
    booking_horizon_days: 30,
    travel_buffer_minutes: 30,
    concurrent_jobs: 1,
    billing_status: 'active',
    stripe_customer_id: 'fixture-customer',
  };
  return {
    ENVIRONMENT: 'test',
    DB: {
      prepare: (sql: string) => new StubStatement(sql, row, options),
    },
  };
}
