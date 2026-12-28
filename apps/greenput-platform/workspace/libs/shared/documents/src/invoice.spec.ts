import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import { generatedIdentityFor } from '@greenput/shared/design';
import {
  generateInvoiceHtml,
  INVOICE_CSP,
  InvoiceData,
  InvoiceJobRow,
  InvoiceLineItemRow,
  InvoiceCustomerRow,
  InvoiceWorkspaceRow,
} from './invoice';

// Every amount below is INTEGER CENTS, the canonical unit (see the MONEY note
// in libs/shared/models/src/wire.ts). These fixtures used to be written in
// dollars, and the assertions below agreed with them, which is how a generator
// that renders the raw column value with a `$` in front of it passed 17 tests
// while printing every real invoice 100x too high.
function makeJob(overrides: Partial<InvoiceJobRow> = {}): InvoiceJobRow {
  return {
    id: 'job-1',
    job_number: '#1001',
    title: 'Panel Upgrade',
    status: 'invoiced',
    invoiced_at: '2026-03-15T10:00:00Z',
    paid_at: null,
    total: 250000, // $2,500.00
    notes: '',
    street: '123 Main St',
    city: 'Austin',
    state: 'TX',
    zip: '78701',
    ...overrides,
  };
}

function makeLineItems(): InvoiceLineItemRow[] {
  return [
    {
      id: 'li-1',
      description: '200A Panel',
      quantity: 1,
      unit_price: 180000, // $1,800.00
      total: 180000,
    },
    {
      id: 'li-2',
      description: 'Labor (4 hrs)',
      quantity: 4,
      unit_price: 17500, // $175.00
      total: 70000, // $700.00
    },
  ];
}

function makeCustomer(
  overrides: Partial<InvoiceCustomerRow> = {},
): InvoiceCustomerRow {
  return {
    first_name: 'Jane',
    last_name: 'Doe',
    company: null,
    email: 'jane@example.com',
    phone: '555-0100',
    street: '456 Oak Ave',
    city: 'Austin',
    state: 'TX',
    zip: '78702',
    ...overrides,
  };
}

function makeWorkspace(
  overrides: Partial<InvoiceWorkspaceRow> = {},
): InvoiceWorkspaceRow {
  return {
    name: 'Spark Electric LLC',
    slug: 'spark-electric',
    phone: '555-0200',
    email: 'info@spark.com',
    street: '789 Industrial Dr',
    city: 'Austin',
    state: 'TX',
    zip: '78703',
    license_num: 'ELEC-12345',
    logo_url: null,
    ...overrides,
  };
}

function makeInvoiceData(overrides: Partial<InvoiceData> = {}): InvoiceData {
  return {
    job: makeJob(),
    lineItems: makeLineItems(),
    customer: makeCustomer(),
    workspace: makeWorkspace(),
    ...overrides,
  };
}

describe('generateInvoiceHtml', () => {
  it('returns a complete HTML document', () => {
    const html = generateInvoiceHtml(makeInvoiceData());
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('</html>');
  });

  it('includes workspace name and contact info', () => {
    const html = generateInvoiceHtml(makeInvoiceData());
    expect(html).toContain('Spark Electric LLC');
    expect(html).toContain('555-0200');
    expect(html).toContain('info@spark.com');
  });

  it('includes license number when present', () => {
    const html = generateInvoiceHtml(makeInvoiceData());
    expect(html).toContain('ELEC-12345');
  });

  it('omits license section when license_num is null', () => {
    const html = generateInvoiceHtml(
      makeInvoiceData({ workspace: makeWorkspace({ license_num: null }) }),
    );
    expect(html).not.toContain('License:');
  });

  it('renders logo image when logo_url is provided', () => {
    const html = generateInvoiceHtml(
      makeInvoiceData({
        workspace: makeWorkspace({ logo_url: 'https://example.com/logo.png' }),
      }),
    );
    expect(html).toContain('<img');
    expect(html).toContain('https://example.com/logo.png');
    // Keep the issuer readable on paper and if a logo fails to load.
    const header = html.slice(
      html.indexOf('<header>'),
      html.indexOf('</header>'),
    );
    expect(header).toContain('<strong>Spark Electric LLC</strong>');
    expect(header).toContain('alt=""');
  });

  it('draws the generated mark, not just text, when logo_url is null', () => {
    const html = generateInvoiceHtml(makeInvoiceData());
    const identity = generatedIdentityFor({
      name: 'Spark Electric LLC',
      slug: 'spark-electric',
    });
    // No <img>: the mark is inline SVG, so an invoice rendered offline or
    // attached to an email still carries it.
    expect(html).not.toContain('<img');
    expect(html).toContain('<svg');
    expect(html).toContain(`fill="${identity.variant.bg}"`);
    expect(html).toContain(`>${identity.initials}</text>`);
    expect(html).toContain('Spark Electric LLC');
  });

  it('seeds the mark on the slug, the way every other surface does', () => {
    // An invoice that did not carry the slug would seed on the name and could
    // print a different tile from the same contractor's own micro-site. This
    // pair is chosen because name-seeding and slug-seeding land in different
    // buckets for it, so the assertion can tell the two apart.
    const workspace = makeWorkspace({ slug: 'spark-electric-llc' });
    const bySlug = generatedIdentityFor({
      name: workspace.name,
      slug: workspace.slug,
    });
    const byName = generatedIdentityFor({ name: workspace.name });
    expect(bySlug.variant.bg).not.toBe(byName.variant.bg);

    const html = generateInvoiceHtml(makeInvoiceData({ workspace }));
    expect(html).toContain(`fill="${bySlug.variant.bg}"`);
    expect(html).not.toContain(`fill="${byName.variant.bg}"`);
  });

  it('still degrades to a plain name for a workspace with no slug', () => {
    const html = generateInvoiceHtml(
      makeInvoiceData({ workspace: makeWorkspace({ slug: null }) }),
    );
    expect(html).toContain('<svg');
    expect(html).toContain('Spark Electric LLC');
  });

  it('escapes a hostile business name in the mark block', () => {
    const html = generateInvoiceHtml(
      makeInvoiceData({
        workspace: makeWorkspace({ name: '"><script>alert(1)</script>' }),
      }),
    );
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;');
  });

  it('includes customer name and contact', () => {
    const html = generateInvoiceHtml(makeInvoiceData());
    expect(html).toContain('Jane');
    expect(html).toContain('Doe');
    expect(html).toContain('jane@example.com');
    expect(html).toContain('555-0100');
  });

  it('includes company name when present', () => {
    const html = generateInvoiceHtml(
      makeInvoiceData({
        customer: makeCustomer({ company: 'Doe Enterprises' }),
      }),
    );
    expect(html).toContain('Doe Enterprises');
  });

  it('includes job number and title', () => {
    const html = generateInvoiceHtml(makeInvoiceData());
    expect(html).toContain('#1001');
    expect(html).toContain('Panel Upgrade');
  });

  it('renders line items with descriptions and amounts', () => {
    const html = generateInvoiceHtml(makeInvoiceData());
    expect(html).toContain('200A Panel');
    expect(html).toContain('Labor (4 hrs)');
    expect(html).toContain('$1,800.00');
    expect(html).toContain('$700.00');
  });

  it('names each price table with its service and keeps the three numeric columns together', () => {
    const lineItems = makeLineItems();
    lineItems[0].description = 'Testing <A> & adjustment';
    const html = generateInvoiceHtml(makeInvoiceData({ lineItems }));
    const tables = html.match(/<table>[\s\S]*?<\/table>/g) ?? [];
    expect(tables).toHaveLength(2);
    for (const table of tables) {
      expect(table).toMatch(/<caption[^>]*>.+<\/caption>/);
      expect(table.match(/<th scope="col">/g)).toHaveLength(3);
    }
    expect(tables[0]).toContain('Testing &lt;A&gt; &amp; adjustment');
    expect(tables[0]).toMatch(
      /<td>1<\/td>\s*<td>\$1,800\.00<\/td>\s*<td>\$1,800\.00<\/td>/,
    );
    expect(tables[1]).toContain('Labor (4 hrs)');
    expect(tables[1]).toMatch(
      /<td>4<\/td>\s*<td>\$175\.00<\/td>\s*<td>\$700\.00<\/td>/,
    );
  });

  it('omits a blank site address without losing customer details or partial site details', () => {
    const empty = makeJob({ street: '  ', city: '', state: '', zip: ' ' });
    const html = generateInvoiceHtml(makeInvoiceData({ job: empty }));
    expect(html).not.toContain('Job Address');
    expect(html).toContain('Bill To');
    expect(html).toContain('jane@example.com');
    const partial = generateInvoiceHtml(
      makeInvoiceData({ job: { ...empty, city: 'Example Town' } }),
    );
    expect(partial).toContain('Job Address');
    expect(partial).toContain('Example Town');
  });

  it('shows correct subtotal from line items', () => {
    const html = generateInvoiceHtml(makeInvoiceData());
    // Subtotal = 180000c + 70000c = 250000c = $2,500.00
    expect(html).toContain('$2,500.00');
  });

  it('shows grand total from job.total', () => {
    const data = makeInvoiceData({ job: makeJob({ total: 300000 }) });
    const html = generateInvoiceHtml(data);
    expect(html).toContain('$3,000.00');
    expect(html).toContain('The line subtotal and invoice total differ.');
  });

  it('shows signed credits and an exact zero when the charges cancel', () => {
    const [charge] = makeLineItems();
    const credit = {
      ...charge,
      id: 'credit',
      unit_price: -180000,
      total: -180000,
    };
    const html = generateInvoiceHtml(
      makeInvoiceData({
        job: makeJob({ total: 0 }),
        lineItems: [charge, credit],
      }),
    );
    expect(html).toContain('<td>-$1,800.00</td>');
    expect(html).toContain('<dt>Subtotal</dt><dd>$0.00</dd>');
    expect(html).toContain('<dt>Invoice total</dt><dd><strong>$0.00</strong>');
    expect(html).not.toContain('differ');
  });

  it('withholds unsupported totals instead of printing a zero balance', () => {
    const [line] = makeLineItems();
    for (const invalid of [NaN, 0.1, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
      const html = generateInvoiceHtml(
        makeInvoiceData({
          lineItems: [{ ...line, unit_price: invalid, total: 0 }],
          job: makeJob({ total: invalid }),
        }),
      );
      expect(html).toContain('<td>Unavailable</td>');
      expect(html).toContain('<dt>Subtotal</dt><dd>Unavailable</dd>');
      expect(html).toContain(
        '<dt>Invoice total</dt><dd><strong>Unavailable</strong>',
      );
    }
  });

  // The regression guard for the unit itself: a cents value must never be
  // printed as if it were dollars.
  it('prints cents as dollars, not as the raw number', () => {
    const html = generateInvoiceHtml(
      makeInvoiceData({ job: makeJob({ total: 265213 }) }),
    );
    expect(html).toContain('$2,652.13');
    expect(html).not.toContain('$265,213.00');
  });

  it('renders a half-dollar amount exactly', () => {
    const html = generateInvoiceHtml(
      makeInvoiceData({
        lineItems: [
          {
            id: 'li-1',
            description: 'Permit',
            quantity: 1,
            unit_price: 50,
            total: 50,
          },
        ],
      }),
    );
    expect(html).toContain('$0.50');
  });

  it('handles empty line items gracefully', () => {
    const html = generateInvoiceHtml(makeInvoiceData({ lineItems: [] }));
    expect(html).toContain('No line items');
    expect(html).toContain('<dt>Subtotal</dt><dd>Unavailable</dd>');
  });

  it('labels a manual job mark without claiming settlement or directing a second payment', () => {
    const html = generateInvoiceHtml(
      makeInvoiceData({
        job: makeJob({ status: 'paid', paid_at: '2026-03-18T14:00:00Z' }),
      }),
    );
    expect(html).toContain('Job marked paid');
    expect(html).toContain('Mar 18, 2026');
    expect(html).toContain('This job status does not confirm a payment.');
    expect(html).toContain(
      '<dt>Invoice total</dt><dd><strong>$2,500.00</strong>',
    );
    expect(html).not.toMatch(
      /Total Due|make checks payable|due within 30 days/i,
    );
    expect(html).not.toContain('PAID');
  });

  it('ignores a stray paid timestamp while the job is still invoiced', () => {
    const html = generateInvoiceHtml(
      makeInvoiceData({ job: makeJob({ paid_at: '2026-03-18T14:00:00Z' }) }),
    );
    expect(html).not.toMatch(/PAID|Job marked paid|Mar(ch)? 18, 2026/);
    expect(html).toContain('Invoice total');
  });

  it.each([null, 'invalid'])(
    'retains the job mark without inventing a date for %s',
    (paid_at) => {
      const html = generateInvoiceHtml(
        makeInvoiceData({ job: makeJob({ status: 'paid', paid_at }) }),
      );
      expect(html).toContain('Job marked paid');
      expect(html).not.toMatch(/Invalid Date|Total Due|PAID/);
    },
  );

  it('never puts team notes on either invoice or invents terms of payment', () => {
    const initial = generateInvoiceHtml(makeInvoiceData());
    const changed = generateInvoiceHtml(
      makeInvoiceData({ job: makeJob({ notes: 'Team copy only' }) }),
    );
    expect(changed).toEqual(initial);
    expect(changed).toContain('Confirm the balance with');
    expect(changed).not.toMatch(
      /Team copy only|<h2>Notes|Total Due|due within|make checks payable|PAID/,
    );
  });

  it('uses the writer’s signed rounding for fractional service credits', () => {
    const [item] = makeLineItems();
    const lineItems = [
      { ...item, unit_price: 30000, total: 30000 },
      {
        id: 'credit',
        description: 'Approved labor credit',
        quantity: 1.5,
        unit_price: -1333,
        total: -1999,
      },
    ];
    const data = makeInvoiceData({ lineItems, job: makeJob({ total: 28001 }) });
    const html = generateInvoiceHtml(data);
    expect(html).toContain('<td>-$19.99</td>');
    expect(html).toContain('<dt>Subtotal</dt><dd>$280.01</dd>');
    expect(html).toContain(
      '<dt>Invoice total</dt><dd><strong>$280.01</strong>',
    );
    lineItems[1].total = -2000;
    const inconsistent = generateInvoiceHtml(data);
    expect(inconsistent).toContain('<dt>Subtotal</dt><dd>Unavailable</dd>');
    expect(inconsistent).toContain(
      'Some invoice amounts could not be verified.',
    );
  });

  it('allows only the fixed print action under the shared policy', () => {
    const html = generateInvoiceHtml(makeInvoiceData());
    expect(html).toContain('Print / Save as PDF');
    expect(html).toContain('id="print-invoice"');
    expect(html).not.toMatch(/\bonclick=/i);
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    expect(scripts).toHaveLength(1);
    const script = scripts[0][1];
    expect(script).toContain('window.print()');
    const hash = createHash('sha256').update(script).digest('base64');
    expect(
      INVOICE_CSP.split('; ').filter((s) => s.startsWith('script-src')),
    ).toEqual(["script-src 'sha256-" + hash + "'"]);
  });

  it('escapes HTML entities in user-provided strings', () => {
    const html = generateInvoiceHtml(
      makeInvoiceData({
        customer: makeCustomer({ first_name: '<script>alert("xss")</script>' }),
      }),
    );
    expect(html.match(/<script>/g)).toHaveLength(1);
    expect(html).toContain('&lt;script&gt;');
  });

  it('uses the recorded UTC day for issue and manual mark dates', () => {
    const html = generateInvoiceHtml(
      makeInvoiceData({
        job: makeJob({
          status: 'paid',
          invoiced_at: '2026-01-01T00:00:00Z',
          paid_at: '2026-01-02T22:30:00-06:00',
        }),
      }),
    );
    expect(html).toContain('<dt>Date</dt><dd>January 1, 2026</dd>');
    expect(html).toContain('Job marked paid · Jan 3, 2026');
  });

  it('does not normalize an impossible calendar date into another month', () => {
    const html = generateInvoiceHtml(
      makeInvoiceData({
        job: makeJob({
          status: 'paid',
          invoiced_at: '2026-02-30T00:00:00Z',
          paid_at: '2026-02-29T00:00:00Z',
        }),
      }),
    );
    expect(html).toContain('<dt>Date</dt><dd>—</dd>');
    expect(html).toContain('Job marked paid</b>');
  });

  it('formats invoice date correctly', () => {
    const html = generateInvoiceHtml(makeInvoiceData());
    // March 15, 2026
    expect(html).toContain('March');
    expect(html).toContain('2026');
  });

  it('shows dash for missing invoiced_at date', () => {
    const html = generateInvoiceHtml(
      makeInvoiceData({ job: makeJob({ invoiced_at: null }) }),
    );
    expect(html).toContain('—');
  });

  it('renders job address separately from customer address', () => {
    const data = makeInvoiceData({
      job: makeJob({ street: '999 Work Site Rd', city: 'Dallas' }),
      customer: makeCustomer({ street: '456 Oak Ave', city: 'Austin' }),
    });
    const html = generateInvoiceHtml(data);
    expect(html).toContain('999 Work Site Rd');
    expect(html).toContain('456 Oak Ave');
    expect(html).toContain('Dallas');
    expect(html).toContain('Austin');
  });
});
