import {
  generatedIdentityFor,
  generatedMarkSvg,
  GP_BASE_CSS,
  GP_PLATFORM_CSS,
  GP_TOKENS_CSS,
  SURFACE_CSS,
} from '../../design/src/server.js';
import { STANDALONE_DOCUMENT_CSS } from '../../../../../../../libs/basenative/src/standalone-document.js';
import { formatPhone } from '@greenput/shared/utils';

// ─────────────────────────────────────────────────────────────
// Invoice HTML Generator
// Generates a print-ready HTML invoice for a completed job.
// ─────────────────────────────────────────────────────────────

/**
 * Data needed to render an invoice — uses DB row shapes (snake_case).
 *
 * MONEY: every amount here is INTEGER CENTS, like every other amount in the
 * system (see the MONEY note in libs/shared/models/src/wire.ts). This file
 * used to print the raw column value with a `$` in front of it, so a $2,652.13
 * job invoiced as "$265,213.00" — 100x wrong, on a billing surface, in a
 * document a contractor sends a homeowner.
 */
export interface InvoiceJobRow {
  id: string;
  job_number: string;
  title: string;
  /** Manual job state only. A timestamp alone cannot establish this state. */
  status?: 'invoiced' | 'paid';
  invoiced_at: string | null;
  paid_at: string | null;
  /** Integer cents. */
  total: number;
  /** Ignored for older callers. Internal job notes never belong on an invoice. */
  notes?: string;
  street: string;
  city: string;
  state: string;
  zip: string;
}

export interface InvoiceLineItemRow {
  id: string;
  description: string;
  quantity: number;
  /** Integer cents. */
  unit_price: number;
  /** Integer cents. */
  total: number;
}

export interface InvoiceCustomerRow {
  first_name: string;
  last_name: string;
  company: string | null;
  email: string;
  phone: string;
  street: string;
  city: string;
  state: string;
  zip: string;
}

export interface InvoiceWorkspaceRow {
  name: string;
  /**
   * Needed only for the generated mark, and needed for it to be RIGHT: the
   * colourway is seeded on the slug, so an invoice that did not carry the slug
   * would print a different colour tile from the same contractor's micro-site
   * and share card. Nullable because `workspaces.slug` is (five rows in
   * `greenput` carry NULL); the mark then falls back to seeding on the name,
   * which is what every surface does for those rows.
   */
  slug: string | null;
  phone: string;
  email: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  license_num: string | null;
  logo_url: string | null;
}

export interface InvoiceData {
  job: InvoiceJobRow;
  lineItems: InvoiceLineItemRow[];
  customer: InvoiceCustomerRow;
  workspace: InvoiceWorkspaceRow;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatCurrency(cents: number | null): string {
  if (cents === null || !Number.isSafeInteger(cents)) return 'Unavailable';
  const abs = Math.abs(cents);
  const whole = Math.floor(abs / 100).toLocaleString('en-US');
  return `${cents < 0 ? '-' : ''}$${whole}.${String(abs % 100).padStart(2, '0')}`;
}

// Credits are signed. Use the change-order writer's rounding for half cents.
function lineSubtotal(items: InvoiceLineItemRow[]): number | null {
  if (!items.length) return null;
  let sum = 0;
  for (const item of items) {
    if (
      !Number.isFinite(item.quantity) ||
      !(item.quantity > 0 && item.quantity <= Number.MAX_SAFE_INTEGER) ||
      !Number.isSafeInteger(item.unit_price) ||
      !Number.isSafeInteger(item.total) ||
      Math.round(item.quantity * item.unit_price) !== item.total
    )
      return null;
    sum += item.total;
    if (!Number.isSafeInteger(sum)) return null;
  }
  return sum < 0 ? null : sum;
}

function formatDate(
  iso: string | null,
  month: 'short' | 'long' = 'long',
): string {
  if (!iso) return '—';
  // An invoice is identical across hosts. D1 emits UTC without a suffix,
  // while the job writer emits an ISO instant. Reject normalized bad days.
  const value = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(iso)
    ? iso.replace(' ', 'T') + 'Z'
    : iso;
  const match =
    /^(\d{4}-\d\d-\d\d)(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d))?$/.exec(
      value,
    );
  if (
    !match ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(match[1]).toISOString().slice(0, 10) !== match[1]
  )
    return '—';
  return new Date(value).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month,
    day: 'numeric',
  });
}

function formatAddress(row: {
  street: string;
  city: string;
  state: string;
  zip: string;
}): string {
  const parts: string[] = [];
  if (row.street?.trim()) parts.push(escapeHtml(row.street.trim()));
  const cityStateZip = [row.city?.trim(), row.state?.trim()]
    .filter(Boolean)
    .join(', ');
  const line2 = [cityStateZip, row.zip?.trim()].filter(Boolean).join(' ');
  if (line2) parts.push(escapeHtml(line2));
  return parts.join('<br>');
}

function contactBlock(row: InvoiceCustomerRow | InvoiceWorkspaceRow): string {
  const lines = [
    formatAddress(row),
    row.phone?.trim() ? escapeHtml(formatPhone(row.phone)) : '',
    row.email?.trim() ? escapeHtml(row.email) : '',
  ].filter(Boolean);
  return lines.length ? `<p data-bn="bn-note">${lines.join('<br>')}</p>` : '';
}

// The only script on both invoice copies is fixed, with no invoice data
// interpolated into it. The spec checks the hash against the emitted bytes.
const PRINT_SCRIPT =
  "document.getElementById('print-invoice').addEventListener('click', () => window.print());";
export const INVOICE_CSP =
  "default-src 'none'; script-src 'sha256-JLfyOhHyCV9N7F8sLtZ2NrgedHEOzehCAgP7lvbeZ6w='; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";

export function generateInvoiceHtml(data: InvoiceData): string {
  const { job, lineItems, customer, workspace } = data;

  // An uploaded logo can be unavailable on the invoice origin. Always
  // print the merchant name, with a decorative mark beside it.
  const mark = workspace.logo_url
    ? `<img src="${escapeHtml(workspace.logo_url)}" alt="" width="56" height="56" referrerpolicy="no-referrer">`
    : generatedMarkSvg(generatedIdentityFor(workspace), {
        size: 56,
        fontFamily: "'Helvetica Neue', Helvetica, Arial, sans-serif",
      });
  const logoBlock = `<p data-bn="bn-cluster" data-bn-issuer>${mark}<strong>${escapeHtml(workspace.name)}</strong></p>`;

  // A full-width caption names the service without competing with amounts
  // for space. Each printed item keeps its own quantity and price headers.
  const lineItemTables = lineItems
    .map(
      (li) => `
        <div data-bn="bn-scroll">
          <table>
            <caption data-bn="bn-row"><strong>${escapeHtml(li.description)}</strong></caption>
            <thead>
              <tr>
                <th scope="col">Qty</th>
                <th scope="col">Unit Price</th>
                <th scope="col">Total</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>${Number.isFinite(li.quantity) && li.quantity > 0 ? li.quantity : 'Unavailable'}</td>
                <td>${formatCurrency(li.unit_price)}</td>
                <td>${formatCurrency(li.total)}</td>
              </tr>
            </tbody>
          </table>
        </div>`,
    )
    .join('\n');

  const subtotal = lineSubtotal(lineItems);
  const grandTotal =
    Number.isSafeInteger(job.total) && job.total >= 0 ? job.total : null;

  const markedDate = formatDate(job.paid_at, 'short');
  const paidStamp =
    job.status === 'paid'
      ? `<div data-bn="bn-row">
          <b data-bn="bn-badge">Job marked paid${markedDate === '—' ? '' : ' · ' + markedDate}</b>
          <p data-bn="bn-note">This job status does not confirm a payment.</p>
        </div>`
      : '';

  const licenseInfo = workspace.license_num
    ? `<p data-bn="bn-note">License: ${escapeHtml(workspace.license_num)}</p>`
    : '';

  const article = renderInvoiceArticle({
    logoBlock,
    licenseInfo,
    paidStamp,
    lineItemTables,
    workspace,
    customer,
    job,
    subtotal,
    grandTotal,
  });
  const title = `Invoice ${escapeHtml(job.job_number)} — ${escapeHtml(workspace.name)}`;
  return `<!DOCTYPE html>
<html lang="en" data-bn-platform="ios">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, nofollow">
  <title>${title}</title>
  <style>
${GP_PLATFORM_CSS}
${GP_TOKENS_CSS}
@layer base { ${GP_BASE_CSS} }
${SURFACE_CSS}
${STANDALONE_DOCUMENT_CSS}
  </style>
</head>
<body>
  <main id="main-content">
    <section data-bn="bn-section" data-bn-column>${article}</section>
  </main>
  <script>${PRINT_SCRIPT}</script>
</body>
</html>`;
}

/** Both the private and shared copies use the same customer-facing document. */
function renderInvoiceArticle(parts: {
  logoBlock: string;
  licenseInfo: string;
  paidStamp: string;
  lineItemTables: string;
  workspace: InvoiceWorkspaceRow;
  customer: InvoiceCustomerRow;
  job: InvoiceJobRow;
  subtotal: number | null;
  grandTotal: number | null;
}): string {
  const {
    logoBlock,
    licenseInfo,
    paidStamp,
    lineItemTables,
    workspace,
    customer,
    job,
    subtotal,
    grandTotal,
  } = parts;
  const discrepancy =
    subtotal === null || grandTotal === null
      ? 'Some invoice amounts could not be verified.'
      : subtotal !== grandTotal
        ? 'The line subtotal and invoice total differ.'
        : '';
  const address = formatAddress(job);
  const jobAddress = address
    ? `<div data-bn="bn-row">
        <p data-bn="bn-kicker">Job Address</p>
        <p data-bn="bn-note">${address}</p>
      </div>`
    : '';
  return `<article data-bn="bn-panel" data-bn-document>
        <div data-bn="bn-split">
          <header>
            <div data-bn="bn-row">
              ${logoBlock}
              ${contactBlock(workspace)}
              ${licenseInfo}
            </div>
            <h1 data-bn="bn-large-title">INVOICE</h1>
          </header>
          <dl data-bn="bn-definitions">
            <div><dt>Invoice No</dt><dd>${escapeHtml(job.job_number)}</dd></div>
            <div><dt>Date</dt><dd>${formatDate(job.invoiced_at)}</dd></div>
            <div><dt>Job</dt><dd data-bn="bn-row">${escapeHtml(job.title)}</dd></div>
          </dl>
        </div>
        ${paidStamp}
        <div data-bn="${address ? 'bn-split' : 'bn-row'}">
          <div data-bn="bn-row">
            <p data-bn="bn-kicker">Bill To</p>
            <p><strong>${escapeHtml(customer.first_name)} ${escapeHtml(customer.last_name)}</strong></p>
            ${customer.company ? `<p>${escapeHtml(customer.company)}</p>` : ''}
            ${contactBlock(customer)}
          </div>
          ${jobAddress}
        </div>
        ${lineItemTables || '<p data-bn="bn-note">No line items</p>'}
        <dl data-bn="bn-definitions" data-bn-totals>
          <div><dt>Subtotal</dt><dd>${formatCurrency(subtotal)}</dd></div>
          <div><dt>Invoice total</dt><dd><strong>${formatCurrency(grandTotal)}</strong></dd></div>
        </dl>
        ${discrepancy ? `<p data-bn="bn-note"><strong>${discrepancy}</strong></p>` : ''}
        <p data-bn="bn-note">Confirm the balance with <strong>${escapeHtml(workspace.name)}</strong> before paying.</p>
        <p data-bn="bn-cluster"><button type="button" id="print-invoice" data-bn="bn-button" data-variant="prominent" data-size="large">Print / Save as PDF</button></p>
      </article>`;
}
