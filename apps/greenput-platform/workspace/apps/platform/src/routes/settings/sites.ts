import { ownerVerification } from './owner-verification.js';
import { siteEditor, websiteSetup } from './site-editor.js';
import { effect } from '@basenative/runtime';
import { isApiError } from '@basenative/fetch';
import { BN_EDITOR_CSS } from '@greenput/shared/design';
import type { ManagedSite } from '@greenput/shared/models';
import type { PlatformDeps } from '../../deps.js';
import { el } from '../../lib/dom.js';
import { adoptSheet, defineSheet } from '../../styles/sheet.js';
import { field } from '../shared/field.js';

const sheet = defineSheet(BN_EDITOR_CSS);
const note = (copy: string) => el('p', { 'data-bn-secondary': '' }, copy);
const section = (label: string, ...content: Node[]) =>
  el('section', { 'data-bn-card': '' }, el('h3', {}, label), ...content);
const roles: Record<string, string> = {
  public_apex: 'Public site',
  public_www: 'WWW redirect',
  private_owner: 'Owner access',
  subdomain: 'Site alias',
  admin: 'Administration',
  account: 'Account',
  app: 'Application',
  api: 'API',
  brand: 'Brand assets',
  demo: 'Demo',
  docs: 'Documentation',
  play: 'Game',
};

function hostnamePlan(
  site: ManagedSite,
  deps: PlatformDeps,
  current: () => boolean,
) {
  const description = el('p');
  const showPlan = () => {
    description.textContent = site.plan
      ? `Proposed redirect from ${site.plan.hostname} to ${site.apex}. DNS, routing and TLS still need review.`
      : 'No proposed redirect.';
  };
  showPlan();
  const box = section('Subdomain plan', description);
  if (!site.canPlanDns) return box;
  const label = el('input', {
    'data-bn-input': '',
    name: 'label',
    required: true,
    autocapitalize: 'none',
    autocomplete: 'off',
    spellcheck: 'false',
    maxlength: '63',
    pattern: '[a-z][a-z0-9\\-]{0,61}[a-z0-9]',
    value: site.plan?.hostname.split('.')[0] ?? '',
  });
  const button = el(
    'button',
    {
      type: 'submit',
      'data-bn-button': '',
      'data-bn-variant': 'secondary',
    },
    'Save plan',
  );
  const result = el('p', { role: 'status' });
  const form = el(
    'form',
    { 'aria-label': 'Plan a public redirect', method: 'post' },
    field('New subdomain under ' + site.apex + ' (required)', label),
    note(
      'Use 2–63 lowercase letters, digits or hyphens. Start with a letter and end with a letter or digit. Saving a plan leaves DNS unchanged.',
    ),
    button,
    result,
  );
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!current() || button.disabled) return;
    button.disabled = label.disabled = true;
    result.textContent = 'Saving plan…';
    try {
      const saved = await deps.api.put<{
        data: NonNullable<ManagedSite['plan']>;
      }>('/api/sites/' + encodeURIComponent(site.siteId) + '/hostname-plan', {
        label: label.value,
        revision: site.plan?.revision ?? 0,
      });
      if (!current()) return;
      site.plan = saved.data;
      showPlan();
      result.textContent = 'Plan saved for review. No DNS records changed.';
    } catch (err) {
      if (current())
        result.textContent = isApiError(err)
          ? 'Plan not saved. ' + err.message
          : 'Plan not saved. Check the name and refresh site access before retrying.';
    } finally {
      button.disabled = label.disabled = false;
    }
  });
  box.append(form);
  return box;
}

export function renderSites(deps: PlatformDeps) {
  adoptSheet(sheet);
  const node = el('div', {
    'data-bn-editor': '',
    'data-testid': 'managed-sites',
  });
  const title = el('h2', {}, 'Sites');
  const status = el('p', { role: 'status' });
  const body = el('div', { 'data-bn-editor': '' });
  node.append(title, status, body);
  const actor = deps.auth.user();
  let disposed = false;
  const active = () => {
    const user = deps.auth.user();
    return (
      !disposed &&
      !!actor?.id &&
      !!actor.workspaceId &&
      user?.id === actor.id &&
      user.workspaceId === actor.workspaceId &&
      user.role === 'owner'
    );
  };
  const watch = effect(() => {
    if (!active()) {
      body.replaceChildren();
      status.textContent = 'Only a linked workspace owner can manage sites.';
    }
  });
  const dispose = () => {
    disposed = true;
    watch.dispose();
  };
  if (!active()) return { node, dispose };
  const load = async () => {
    status.textContent = 'Checking site access…';
    body.replaceChildren();
    try {
      const {
        data: { sites, canWrite, unresolved },
      } = await deps.api.get<{
        data: { sites: ManagedSite[]; canWrite: boolean; unresolved: number };
      }>('/api/sites');
      if (!active()) return;
      if (canWrite) body.append(websiteSetup(deps, active));
      if (!sites.length) {
        status.textContent = unresolved
          ? 'The linked domains need review before they can be managed.'
          : 'No sites are linked to your account in this workspace. ' +
            (canWrite
              ? 'Open Create a website to propose a domain. Existing domains need owner review.'
              : 'This workspace is read-only.');
        return;
      }
      status.textContent = canWrite
        ? 'Choose a site to review its settings and publication history.'
        : 'This workspace is read-only. Check Billing before editing a site.';
      if (unresolved)
        status.textContent += ' Some domain mappings need review.';
      const picker = el(
        'select',
        { name: 'site', 'data-bn-input': '' },
        ...sites.map((site) => el('option', { value: site.siteId }, site.apex)),
      );
      const requested = new URLSearchParams(location.search).get('site');
      if (requested && sites.some((s) => s.siteId === requested)) {
        picker.value = requested;
      } else if (requested) {
        // Never silently open a different tenant after a revoked or stale link.
        picker.prepend(
          el('option', { value: '', disabled: true }, 'Choose a site'),
        );
        picker.value = '';
        status.textContent =
          'The requested site is unavailable to this account. Choose another site.';
      }
      const detail = el('div', { 'data-bn-editor': '' });
      const render = () => {
        detail.replaceChildren();
        const site = sites.find((item) => item.siteId === picker.value);
        if (!site || !active()) return;
        const current = () => active() && picker.value === site.siteId;
        const r = site.revisions;
        const revision = (n: number | null) =>
          n === null ? 'None' : 'Revision ' + n;
        const item = (label: string, value: string) =>
          el('li', {}, el('strong', {}, label), note(value));
        const summary = section(
          site.apex,
          r
            ? el(
                'ul',
                { 'data-bn-editor-list': '' },
                item(
                  'Selected revision',
                  revision(r.visible) +
                    (r.private
                      ? ' · Private'
                      : r.comingSoon
                        ? ' · Coming soon'
                        : ' · Public'),
                ),
                item(
                  'Draft',
                  revision(r.draft) + (r.approved ? ' · Approved' : ''),
                ),
                item('Published marketing site', revision(r.marketing)),
              )
            : note('Publishing data is unavailable.'),
        );
        if (r?.comingSoon && !r.private)
          summary.append(
            note('Visitors see the coming-soon page until launch.'),
          );
        if (site.editor) {
          const editor = new URL(site.editor);
          if (
            editor.origin === 'https://private.' + site.apex &&
            /^\/(owner\/)?publish$/.test(editor.pathname)
          ) {
            const login = editor.pathname.replace(/publish$/, 'login');
            summary.append(
              el(
                'a',
                {
                  href:
                    editor.origin +
                    login +
                    '?next=' +
                    encodeURIComponent(editor.pathname),
                  'data-bn-button': '',
                  'data-bn-variant': 'primary',
                  referrerpolicy: 'no-referrer',
                },
                'Open site editor',
              ),
              note(
                r?.comingSoon
                  ? 'Edit branding and pages, preview a draft, approve, publish or restore a revision.'
                  : 'Edit branding and pages or preview a draft. Live publication and restore require separate release access.',
              ),
            );
          }
        } else if (canWrite)
          summary.append(
            note('The owner editor is not connected for this site.'),
          );
        const domains = section(
          'Domains and DNS',
          note(
            r?.observation
              ? 'Last verified Worker deployment · ' +
                  r.observation.recordedAt +
                  ' · ' +
                  r.observation.source.slice(0, 8) +
                  ' · Revision ' +
                  r.observation.version +
                  '. Check the host for later changes.'
              : 'No verified deployment observation for this site.',
          ),
          note(
            'These are configuration records. Live DNS and certificate checks are separate.',
          ),
          el(
            'ul',
            { 'data-bn-editor-list': '' },
            ...site.hosts.map((host) =>
              item(
                host.hostname,
                (roles[host.role] ?? host.role) +
                  ' · ' +
                  (host.catalogTls === null
                    ? 'Policy only'
                    : 'Catalog TLS ' + host.catalogTls) +
                  (host.paths
                    ? ' · ' +
                      host.surface +
                      ' · ' +
                      host.access +
                      ' · ' +
                      host.paths.join(', ')
                    : ''),
              ),
            ),
          ),
        );
        const controls = el(
          'div',
          { 'data-bn-editor': '' },
          summary,
          hostnamePlan(site, deps, current),
        );
        const inventory = el(
          'div',
          { 'data-bn-editor-body': '' },
          controls,
          domains,
        );
        if (canWrite) {
          const editing = siteEditor(
            deps,
            site.siteId,
            site.apex,
            current,
            () => {
              // The editor has fresher revision pointers than the initial directory.
              summary.querySelector('ul')?.remove();
              for (const note of summary.querySelectorAll('p')) note.remove();
            },
          );
          detail.append(editing);
        }
        detail.append(inventory);
      };
      picker.addEventListener('change', render);
      body.append(field('Site', picker), detail);
      render();
    } catch (err) {
      if (!active()) return;
      status.textContent =
        isApiError(err) && err.status === 403
          ? 'Sign in with a verified workspace owner account to view managed sites.'
          : 'Site management is unavailable. The platform operator must check the site directory connection and management tables before you can review domains.';
      const retry = el(
        'button',
        { type: 'button', 'data-bn-button': '' },
        'Try again',
      );
      retry.addEventListener('click', () => void load());
      const guidance = section(
        'Website setup',
        note(
          'An invited workspace owner needs a verified email address. A passkey signs you in. Email verification is a separate step.',
        ),
        note(
          'Then choose a domain and brand. You can start with an email signup page without adding services or taking bookings.',
        ),
        note(
          'After domain review, preview privately. Publishing a draft and opening the site to visitors are separate decisions.',
        ),
      );
      body.replaceChildren(guidance, retry);
      if (isApiError(err) && err.status === 403) {
        const current = () => active() && body.contains(retry);
        const verification = await ownerVerification(
          deps,
          current,
          async () => {
            await load();
            if (active())
              status.textContent = 'Email verified. ' + status.textContent;
          },
        );
        if (verification && current()) {
          status.textContent =
            'Verify your account email to check which sites are linked to this workspace.';
          retry.textContent = 'Check request status';
          guidance.replaceWith(verification);
        }
      }
    }
  };
  void load();
  return { node, dispose };
}
