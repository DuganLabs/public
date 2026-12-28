import { bnGroupedList } from '@duganlabs/basenative';
import { bnWorkspaceDirectory, bnWorkspaceSection } from '@duganlabs/basenative/evidence';

const platform = 'https://admin.greenput.com';
const studio = 'https://admin.duganlabs.com';
const details = new Map([
  ['/projects', 'Follow GreenPut engineering work and releases.'],
  ['/overview', 'Check the current publication and confirmed signups.'],
  ['/grant-review', 'Review access decisions for connected sites.'],
  ['/provision', 'Create and preview a private business site.'],
  ['/costs', 'Review charges and usage for GreenPut.'],
]);
const operations = '/operations';

// Only link tools served by this build and enabled on the owner host.
export function workspaceView(items, { pathname, links }) {
  const tools = links.filter(({ href }) => details.has(href)).map(({ label, href }) => ({
    title: label, detail: details.get(href), href: platform + href,
  }));
  const sidebar = tools.length ? [
    bnWorkspaceSection('GreenPut tools', bnGroupedList({ items: tools, ariaLabel: 'GreenPut tools' }), { target: 'tools' }),
  ] : [];
  if (items?.some(item => item.mark === 'duganlabs')) {
    sidebar.push(bnWorkspaceSection('Studio', bnGroupedList({
      ariaLabel: 'Studio',
      items: [{ title: 'DuganLabs operations', detail: 'Review the portfolio, deployments and usage.', href: studio + operations }],
    })));
  }
  return {
    title: 'Workspaces', context: 'GreenPut',
    links: [
      ...(tools.length ? [{ href: '#tools', label: 'GreenPut tools' }] : []),
      { href: '/', label: 'Administration' },
    ],
    content: bnWorkspaceDirectory({
      title: 'DuganLabs sites',
      items: items ?? [{ title: 'Retry site catalog', href: pathname }],
      description: items === null ? 'Site catalog unavailable'
        : 'Choose a site to manage its content and projects. Each site checks your access when you open it. Publication settings do not verify deployment.',
      empty: 'No sites are available for this account.',
    }),
    sidebar: sidebar.length ? sidebar : undefined,
  };
}
