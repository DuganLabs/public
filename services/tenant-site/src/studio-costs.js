// Read from the owner's private, precomputed snapshots only. No live provider
// requests, account balances, customer payments, or identifiers in this view.
import { bnStatGrid, bnGroupedList, html } from '@duganlabs/basenative';
import { bnWorkspaceSection, bnWorkspaceDirectory } from '@duganlabs/basenative/evidence';
import { privateWorkspace } from './studio.js';
import { TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import { readPortfolioCosts, readSiteCosts } from '../../../libs/usage/src/cost-read.js';

const brands = new Map([
  ['github', 'GitHub'], ['nx', 'Nx'], ['cloudflare', 'Cloudflare'], ['aws', 'AWS'],
  ['stripe', 'Stripe'], ['twilio', 'Twilio'], ['doppler', 'Doppler'], ['ai', 'AI'],
]);
const label = name => brands.get(name) ?? name.charAt(0).toUpperCase() + name.slice(1);
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const qty = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });
const money = value => value == null ? 'Unknown' : usd.format(value / 100);
const section = (title, items, empty) => bnWorkspaceSection(title, items.length ?
  bnGroupedList({ items, ariaLabel: title, inset: false }) : html`<p>${empty}</p>`);
const breakdown = row => row.status === 'unknown' ? 'No measured expenses' : 'Direct ' + money(row.directMinor) + ' · Allocated ' + money(row.allocatedMinor);
const allocation = new Map([['usage', 'Metered share'], ['fixed', 'Fixed share'], ['equal', 'Equal share']]);
const cadence = new Map([['annual', ' per year'], ['monthly', ' per month'], ['once', ' once']]);

function charges(rows) {
  return rows.map(row => {
    const parts = [row.date, label(row.sourceType), allocation.get(row.basis) ??
      (row.kind === 'pass_through' ? 'Pass-through' : label(row.kind))];
    if (row.quantity != null) parts.push(qty.format(row.quantity) + ' ' + row.unit.replaceAll('_', ' ') +
      (row.included == null ? ' · Limit unknown' : ' · ' + qty.format(row.included) + ' included'));
    parts.push('Gross ' + money(row.grossMinor), 'Discount ' + money(row.discountMinor));
    return { title: label(row.category), detail: parts.join(' · '), trailing: money(row.netMinor) };
  });
}

// The snapshot determines cost coverage. The site catalog only supplies
// verified destinations. A missing publication must not hide a recorded share.
function projectDirectory(projects, sites) {
  const items = projects.map(row => {
    const domain = TENANT_EXPERIENCES[row.project]?.domain;
    const site = sites?.find(s => s.mark === row.project && domain && s.href === 'https://admin.' + domain + '/');
    return {
      title: domain ?? row.project, mark: row.project, href: site ? site.href + 'costs' : undefined,
      detail: breakdown(row) + (site ? '' : ' · Link unavailable'),
      trailing: row.netMinor == null ? undefined : money(row.netMinor), amount: row.netMinor,
    };
  }).sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1));
  const linked = items.filter(item => item.href).length;
  const coverage = sites == null ? 'Site catalog unavailable.' : linked + ' of ' + items.length + ' project links verified.';
  return bnWorkspaceDirectory({
    title: 'Project costs', items, empty: 'No projects recorded.',
    description: coverage + ' Shared charges count once. Each project shows its own share.',
  });
}

// A site is a first-party cost center, not an entitlement to the associated
// legal merchant's accounts or private billing record.
export async function studioCosts(source, { tenant, sites }) {
  const portfolio = tenant === undefined;
  const report = portfolio ? await readPortfolioCosts(source) : await readSiteCosts(source, tenant.siteId);
  const totals = portfolio ? report?.totals : report;
  const summary = [];
  if (report) {
    summary.push({ title: 'Recorded expenses', trailing: money(totals.netMinor),
      detail: 'Through ' + report.asOf + (report.stale ? ' · Stale' : '') + ' · USD' });
    summary.push({ title: 'Direct', trailing: money(totals.directMinor), detail: 'Assigned to one project.' },
      { title: 'Allocated', trailing: money(totals.allocatedMinor), detail: 'Documented shares of pooled expenses.' });
    if (portfolio) summary.push({ title: 'Unattributed', trailing: money(report.unattributed.netMinor),
      detail: 'Shared costs without a documented project allocation.' });
    summary.push({ title: 'Pass-through expenses', trailing: money(totals.passThroughMinor),
      detail: 'Excluded from recorded expenses.' });
    if (portfolio) summary.push({ title: 'Project coverage',
      trailing: report.projects.filter(p => p.status === 'measured').length + ' of ' + report.projects.length,
      detail: 'Projects with measured expenses.' });
  }
  const directory = portfolio && report ? projectDirectory(report.projects, sites) : '';
  const commitments = (report?.plans ?? []).map(p => ({
    title: label(p.category), detail: p.date + ' · ' + label(p.kind),
    trailing: money(p.amountMinor) + (cadence.get(p.cadence) ?? ' · Interval unknown'),
  }));
  const billing = report ? bnWorkspaceSection('Billing summary', bnStatGrid({
    ariaLabel: 'Expenses in US dollars', attrs: { 'data-layout': 'summary' },
    stats: summary.map(item => ({ label: item.title, value: item.trailing, detail: item.detail })),
  })) : section('Billing summary', [], 'Unknown. No verified cost snapshot is available.');
  return {
    title: portfolio ? 'Portfolio costs' : 'Project costs',
    context: (portfolio ? 'DuganLabs' : tenant.domain) + ' · Owner only',
    links: [portfolio ? { href: '/operations#costs', label: 'Studio costs' }
      : { href: privateWorkspace(tenant), label: 'Product board' }],
    content: html`${billing}
      <p>Recorded expenses and eligible pass-through charges are separate. Costs paid directly by a merchant are not necessarily in this snapshot; unrecorded payer and spend are unknown. Included allowance is shown only where supplied.</p>
      ${report ? section('Charges and usage', charges(totals.usage), 'No dated charges recorded.') : ''}
      ${report ? section(portfolio ? 'Shared plans and estimates' : 'Plans and estimates', commitments,
        'No plan commitments recorded. Estimates are excluded from expenses.') : ''}`,
    sidebar: directory,
  };
}
