/**
 * App shell — the GreenPut chrome around every route.
 *
 * Two shapes, one set of links:
 *
 *   ≥64rem  a fixed sidebar down the left, grouped into "the work / the
 *           money / the business". Fourteen destinations fit on fourteen
 *           lines, the active item takes the accent, and the content pane
 *           gets the full height of the viewport.
 *   <64rem  a material bar at the top (mark, route name, account) and a
 *           tab bar at the bottom holding Today / Jobs / Leads / More.
 *           The bottom bar is the point: a phone in one hand in a van is
 *           held low, and the top-right hamburger it replaces was the
 *           furthest pixel from the thumb.
 *
 * "More" opens a sheet from the bottom with every destination, which is
 * also where the rail's grouping is repeated.
 *
 * The shell is hidden entirely on routes whose `meta.bareLayout === true`
 * (login, recover, onboarding).
 */

import { effect } from '@basenative/runtime';
import {
  GP_ICON_CHEVRON_RIGHT,
  GP_ICON_CLOSE,
  GP_ICON_MENU,
} from '@greenput/shared/design';
import { platformMark, platformName } from '../brand.generated.js';
import type { PlatformDeps } from '../deps.js';
import { adoptSheet, defineSheet } from '../styles/sheet.js';
import { clear, el, on, type Cleanup } from '../lib/dom.js';
import {
  NAV_GROUP_LABELS,
  NAV_GROUP_ORDER,
  NAV_ITEMS,
  QUICK_NAV_ITEMS,
  type NavItem,
} from './nav-items.js';
import {
  ROUTE_TABLE,
  signupRedirect,
  type RouteName,
} from '../routes/table.js';
import { renderLoginRoute } from '../routes/login/login.js';
import { renderRecoverRoute } from '../routes/recover/recover.js';
import { renderAcceptInviteRoute } from '../routes/accept-invite/accept-invite.js';
import { renderDashboardRoute } from '../routes/dashboard/dashboard.js';
import { renderActivityRoute } from '../routes/activity/activity.js';
import { renderCustomersRoute } from '../routes/customers/customers.js';
import { renderCustomerDetailRoute } from '../routes/customers/customer-detail.js';
import { renderVehiclesRoute } from '../routes/vehicles/vehicles.js';
import { renderCampaignsRoute } from '../routes/campaigns/campaigns.js';
import { renderPluginsRoute } from '../routes/plugins/plugins.js';
import { renderReviewsRoute } from '../routes/reviews/reviews.js';
import { renderOpportunitiesRoute } from '../routes/opportunities/opportunities.js';
import { renderOpportunityDetailRoute } from '../routes/opportunities/opportunity-detail.js';
import { renderLeadsRoute } from '../routes/leads/leads.js';
import { renderLeadDetailRoute } from '../routes/leads/lead-detail.js';
import { renderInventoryRoute } from '../routes/inventory/inventory.js';
import { renderEstimatesRoute } from '../routes/estimates/estimates.js';
import { renderEstimateDetailRoute } from '../routes/estimates/estimate-detail.js';
import { renderReportsRoute } from '../routes/reports/reports.js';
import { renderOnboardingRoute } from '../routes/onboarding/onboarding.js';
import { renderSettingsRoute } from '../routes/settings/settings.js';
import { renderJobsRoute } from '../routes/jobs/jobs.js';
import { renderJobDetailRoute } from '../routes/jobs/job-detail.js';
import { renderChatRoute } from '../routes/chat/chat.js';
import { renderChatListRoute } from '../routes/chat/chat-list.js';
import { renderPortalLoginRoute } from '../routes/portal/portal-login.js';
import { renderPortalHomeRoute } from '../routes/portal/portal-home.js';
import { renderVerifyEmailRoute } from '../routes/verify-email/verify-email.js';
import { renderNotFoundRoute } from '../routes/not-found/not-found.js';
import type { RouteRender, RouteView } from '../routes/types.js';
import type { PlatformDeps as Deps } from '../deps.js';

const DESKTOP_LAYOUT = '(min-width: 64rem)';

const SHEET = defineSheet(`
/* Phone: material bar / route / tab bar. The sheet is fixed, so it claims
   no track of its own. */
[data-bn-shell] {
  min-height: 100dvh;
  display: grid;
  grid-template-rows: auto 1fr auto;
  grid-template-columns: minmax(0, 1fr);
  background: var(--gp-bg);
}

/* ── Chrome ─────────────────────────────────────────────────────────────
   Header, sidebar and tab bar share the kit's material: a solid surface,
   a hairline, and a short frost blur. The active item is the accent. */
[data-bn-shell-header],
[data-bn-shell-rail],
[data-bn-shell-thumbbar] {
  background: var(--gp-surface);
  color: var(--gp-text);
  border-color: var(--gp-rule);
  backdrop-filter: blur(var(--glass-frost-regular));
  -webkit-font-smoothing: antialiased;
}

[data-bn-shell-header] {
  min-block-size: calc(max(44px, var(--gp-tap-min)) + 1px + env(safe-area-inset-top, 0px));
  padding-block-start: env(safe-area-inset-top, 0px);
  padding-inline: max(var(--gp-space-3), env(safe-area-inset-left, 0px))
    max(var(--gp-space-3), env(safe-area-inset-right, 0px));
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--gp-space-3);
  position: sticky;
  inset-block-start: 0;
  z-index: var(--gp-z-shell);
  border-block-end: 1px solid var(--gp-rule);
}
[data-bn-shell-brand] {
  display: inline-flex;
  align-items: center;
  gap: var(--gp-space-2);
  color: var(--gp-text);
  text-decoration: none;
  font-family: var(--font-family-wordmark, var(--gp-font-display));
  font-weight: var(--font-wordmark-weight);
  font-size: var(--gp-text-base);
  letter-spacing: var(--font-wordmark-tracking);
  min-block-size: max(44px, var(--gp-tap-min));
}
[data-bn-shell-brand] svg { flex: none; }
[data-bn-shell-title] {
  min-width: 0;
  font-size: var(--gp-text-sm);
  font-weight: var(--gp-weight-semibold);
  color: var(--gp-text-muted);
  text-align: end;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* ── Desktop rail ─────────────────────────────────────────────────────── */
[data-bn-shell-rail] { display: none; }
[data-bn-shell-rail] menu {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 1px;
}
[data-bn-nav-group-label] {
  font-size: var(--gp-text-2xs);
  font-weight: var(--gp-weight-bold);
  letter-spacing: var(--gp-tracking-label);
  text-transform: uppercase;
  color: var(--gp-text-subtle);
  padding: var(--gp-space-5) var(--gp-space-3) var(--gp-space-2);
}
[data-bn-nav-group]:first-of-type [data-bn-nav-group-label] {
  padding-block-start: var(--gp-space-3);
}

/* One link style for the rail and the sheet. Flat until it matters: the
   active row takes a green left rule and the leaf-green label, so which page
   you are on survives sunlight and a dirty screen. */
[data-bn-shell-rail] a,
[data-bn-shell-sheet] a {
  display: flex;
  align-items: center;
  gap: var(--gp-space-3);
  min-block-size: var(--gp-tap-min);
  padding: var(--gp-space-2) var(--gp-space-3);
  border-inline-start: 3px solid transparent;
  color: var(--gp-text-muted);
  text-decoration: none;
  font-size: var(--gp-text-sm);
  font-weight: var(--gp-weight-medium);
  transition: background var(--gp-motion-1), color var(--gp-motion-1);
}
[data-bn-shell-rail] a:not([data-bn-rail-brand]) svg,
[data-bn-shell-sheet] a svg {
  inline-size: 1.25rem;
  block-size: 1.25rem;
  flex: none;
  opacity: 0.85;
}
[data-bn-shell-rail] a:hover,
[data-bn-shell-sheet] a:hover {
  background: var(--gp-surface-sunk);
  color: var(--gp-text);
}
[data-bn-shell-rail] a[data-bn-active],
[data-bn-shell-sheet] a[data-bn-active] {
  background: var(--gp-surface-sunk);
  border-inline-start-color: var(--gp-mark);
  color: var(--gp-primary-text);
  font-weight: var(--gp-weight-semibold);
}
[data-bn-shell-rail] a[data-bn-active] svg,
[data-bn-shell-sheet] a[data-bn-active] svg { opacity: 1; }
[data-bn-shell-rail] a:focus-visible,
[data-bn-shell-sheet] a:focus-visible,
[data-bn-shell-thumbbar] a:focus-visible,
[data-bn-shell-header] :focus-visible {
  outline: 2px solid var(--gp-focus);
  outline-offset: -2px;
}

/* ── Account block ────────────────────────────────────────────────────── */
[data-bn-shell-account] {
  display: flex;
  align-items: center;
  gap: var(--gp-space-2);
}
[data-bn-avatar] {
  inline-size: 2rem;
  block-size: 2rem;
  margin: 0;
  border-radius: var(--gp-radius-md);
  background: var(--gp-green-800);
  color: var(--gp-text-on-ink);
  display: grid;
  place-items: center;
  font-size: var(--gp-text-xs);
  font-weight: var(--gp-weight-bold);
  letter-spacing: 0.02em;
}
[data-bn-shell-header] [data-bn-button][data-bn-variant='ghost'],
[data-bn-shell-rail] [data-bn-button][data-bn-variant='ghost'] {
  background: transparent;
  border: none;
  color: var(--gp-text-subtle);
  font-size: var(--gp-text-sm);
  font-weight: var(--gp-weight-medium);
  min-block-size: var(--gp-tap-min);
  padding-inline: var(--gp-space-2);
  border-radius: var(--gp-radius-md);
}
[data-bn-shell-header] [data-bn-button][data-bn-variant='ghost']:hover,
[data-bn-shell-rail] [data-bn-button][data-bn-variant='ghost']:hover {
  color: var(--gp-text);
  background: var(--gp-surface-sunk);
}
[data-bn-profile-trigger]:not([hidden]) {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: var(--gp-space-2);
  inline-size: 100%;
  min-inline-size: 0;
  anchor-name: --gp-profile-trigger;
}
[data-bn-shell-rail] [data-bn-profile-trigger][data-bn-button] {
  min-block-size: var(--size-app-footer-control);
  padding-block: var(--gp-space-1);
}
[data-bn-profile-trigger] :is(svg, [data-bn-avatar]) { flex: none; }
[data-bn-profile-trigger] svg {
  inline-size: var(--gp-space-4);
  block-size: var(--gp-space-4);
  margin-inline-start: auto;
  transform: rotate(-90deg);
}
[data-bn-profile-trigger] [data-bn-user-name] {
  min-inline-size: 0;
  color: var(--gp-text);
  font-weight: var(--gp-weight-semibold);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
[data-bn-profile-popover] {
  position: fixed;
  inset: auto;
  inset-inline-start: var(--gp-space-3);
  inset-block-end: calc((var(--gp-app-footer-height, 5rem) + var(--size-app-footer-control)) / 2 + var(--gp-space-1));
  margin: 0;
  min-inline-size: 10rem;
  max-inline-size: calc(100vw - 2 * var(--gp-space-3));
  padding: var(--gp-space-1);
  background: var(--gp-surface);
  color: var(--gp-text);
  border: 1px solid var(--gp-rule);
  border-radius: var(--gp-radius-md);
  box-shadow: var(--glass-shadow);
  z-index: var(--gp-z-shell);
}
[data-bn-profile-popover] [data-bn-button] { inline-size: 100%; justify-content: flex-start; }
@supports (bottom: anchor(top)) {
  [data-bn-profile-popover] {
    position-anchor: --gp-profile-trigger;
    inset-inline-start: anchor(start);
    inset-block-end: calc(anchor(top) + var(--gp-space-1));
  }
}

/* ── Phone thumb bar ──────────────────────────────────────────────────── */
[data-bn-shell-thumbbar] {
  position: sticky;
  inset-block-end: 0;
  z-index: var(--gp-z-shell);
  border-block-start: 1px solid var(--gp-rule);
  padding-block-end: env(safe-area-inset-bottom, 0);
}
[data-bn-shell-thumbbar] menu {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
}
[data-bn-shell-thumbbar] a,
[data-bn-shell-thumbbar] button {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: 2px;
  min-block-size: 3.25rem;
  inline-size: 100%;
  background: none;
  border: 0;
  border-block-start: 2px solid transparent;
  color: var(--gp-text-subtle);
  text-decoration: none;
  font-size: var(--gp-text-2xs);
  font-weight: var(--gp-weight-semibold);
  letter-spacing: 0.01em;
}
[data-bn-shell-thumbbar] svg { inline-size: 1.375rem; block-size: 1.375rem; }
[data-bn-shell-thumbbar] a[data-bn-active] {
  color: var(--gp-primary-text);
  border-block-start-color: var(--gp-mark);
}
[data-bn-shell-thumbbar] button:focus-visible {
  outline: 2px solid var(--gp-focus);
  outline-offset: -2px;
}

/* ── "More" sheet ─────────────────────────────────────────────────────── */
[data-bn-shell-sheet] {
  position: fixed;
  inset: 0;
  margin: 0;
  padding: 0;
  border: 0;
  inline-size: 100%;
  block-size: 100%;
  max-inline-size: none;
  max-block-size: none;
  background: transparent;
  color: inherit;
}
[data-bn-shell-sheet][open] {
  display: grid;
  grid-template-rows: 1fr auto;
}
[data-bn-shell-sheet]::backdrop { background: var(--gp-scrim); }
[data-bn-shell-sheet] > [data-bn-sheet-scrim] { cursor: default; }
[data-bn-shell-sheet] > nav {
  background: var(--gp-surface);
  border-block-start: 2px solid var(--gp-mark);
  max-block-size: 82dvh;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding-inline: env(safe-area-inset-left, 0px) env(safe-area-inset-right, 0px);
  padding-block-end: calc(var(--gp-space-4) + env(safe-area-inset-bottom, 0px));
  animation: gp-sheet-in var(--gp-motion-3);
}
@keyframes gp-sheet-in {
  from { transform: translateY(8%); opacity: 0; }
  to { transform: translateY(0); opacity: 1; }
}
[data-bn-sheet-head] {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--gp-space-3);
  padding: var(--gp-space-3) var(--gp-space-3) 0 var(--gp-space-4);
}
[data-bn-sheet-head] [data-bn="bn-grabber"] {
  grid-column: 1 / -1;
  justify-self: center;
  margin-block-end: var(--gp-space-2);
}
[data-bn-sheet-head] h2 {
  font-size: var(--gp-text-sm);
  font-weight: var(--gp-weight-bold);
  letter-spacing: var(--gp-tracking-label);
  text-transform: uppercase;
  color: var(--gp-text-subtle);
}
[data-bn-sheet-close] {
  display: grid;
  place-items: center;
  min-inline-size: var(--gp-tap-min);
  min-block-size: var(--gp-tap-min);
  background: none;
  border: 0;
  color: var(--gp-text-muted);
  border-radius: var(--gp-radius-md);
}
[data-bn-sheet-close] svg { inline-size: 1.25rem; block-size: 1.25rem; }
[data-bn-sheet-appearance] {
  display: grid;
  gap: var(--gp-space-2);
  padding: var(--gp-space-2) var(--gp-space-4);
  --color-fill-3: var(--color-fill-tertiary);
}
[data-bn-sheet-appearance] h3 {
  font-size: var(--gp-text-sm);
  font-weight: var(--gp-weight-semibold);
}
[data-bn-sheet-appearance] fieldset[data-bn="appearance"] span {
  min-block-size: max(44px, var(--gp-tap-min));
}
[data-bn-shell-sheet] menu {
  list-style: none;
  margin: 0;
  padding: 0 0 var(--gp-space-2);
  display: grid;
}

@media ${DESKTOP_LAYOUT} {
  [data-bn-shell] {
    grid-template-rows: 1fr auto;
    grid-template-columns: 14rem minmax(0, 1fr);
  }
  [data-bn-shell-header],
  [data-bn-shell-thumbbar] { display: none; }
  [data-bn-shell-rail] {
    grid-row: 1 / -1;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    position: sticky;
    inset-block-start: 0;
    block-size: 100dvh;
    border-inline-end: 1px solid var(--gp-rule);
  }
  /* Keep account controls available when the destination list must scroll. */
  [data-bn-rail-nav] {
    min-block-size: 0;
    overflow-y: auto;
  }
  [data-bn-shell-rail] [data-bn-rail-brand] {
    display: flex;
    align-items: center;
    gap: var(--gp-space-2);
    padding: var(--gp-space-4) var(--gp-space-4) var(--gp-space-2);
    color: var(--gp-text);
    text-decoration: none;
    font-size: var(--gp-text-lg);
    font-family: var(--font-family-wordmark, var(--gp-font-display));
    font-weight: var(--font-wordmark-weight);
    letter-spacing: var(--font-wordmark-tracking);
  }
  [data-bn-shell-rail] > [data-bn-rail-foot] {
    display: grid;
    min-block-size: var(--gp-app-footer-height, auto);
  }
}

main[data-bn-main] {
  display: block;
  width: 100%;
  min-width: 0;
}

/* A conversation owns the phone's visual viewport. On desktop it uses the
   usual shell with its rail and footer. */
[data-bn-shell]:has([data-bn="conversation"]) {
  block-size: var(--gp-visual-viewport-height, 100dvh);
  min-block-size: 0;
  grid-template-rows: minmax(0, 1fr) auto;
}
[data-bn-shell]:has([data-bn="conversation"]) > main[data-bn-main] { min-block-size: 0; }
@media not all and (min-width: 64rem) {
  body:has([data-bn="conversation"]) { overflow: hidden; }
  [data-bn-shell]:has([data-bn="conversation"]) {
    position: fixed;
    inset-inline: 0;
    inset-block-start: var(--gp-visual-viewport-top, 0px);
    grid-template-rows: minmax(0, 1fr);
  }
  [data-bn-shell]:has([data-bn="conversation"]) > :is([data-bn-shell-header], [data-bn-shell-thumbbar]) {
    display: none;
  }
}

[data-bn-route-error] {
  padding: var(--gp-space-9) var(--gp-gutter);
  text-align: center;
  color: var(--gp-danger);
  font-weight: var(--gp-weight-medium);
}
`);

type ParamRouteRender = (
  deps: Deps,
  params: Record<string, string>,
) => RouteView;

const ROUTE_RENDERERS: Partial<Record<RouteName, RouteRender>> = {
  login: renderLoginRoute,
  'portal-login': renderPortalLoginRoute,
  'portal-home': (deps) => renderPortalHomeRoute(deps),
  'verify-email': renderVerifyEmailRoute,
  recover: renderRecoverRoute,
  onboarding: renderOnboardingRoute,
  dashboard: renderDashboardRoute,
  activity: renderActivityRoute,
  customers: renderCustomersRoute,
  vehicles: renderVehiclesRoute,
  campaigns: renderCampaignsRoute,
  plugins: renderPluginsRoute,
  reviews: renderReviewsRoute,
  opportunities: renderOpportunitiesRoute,
  leads: renderLeadsRoute,
  inventory: renderInventoryRoute,
  estimates: renderEstimatesRoute,
  reports: renderReportsRoute,
  settings: renderSettingsRoute,
  jobs: renderJobsRoute,
  'chat-list': renderChatListRoute,
  'not-found': renderNotFoundRoute,
};

const PARAM_ROUTE_RENDERERS: Partial<Record<RouteName, ParamRouteRender>> = {
  chat: (deps, params) => renderChatRoute(deps, { id: params['id'] ?? '' }),
  'portal-chat': (deps, params) =>
    renderPortalHomeRoute(deps, { id: params['id'] ?? '' }),
  'lead-detail': (deps, params) =>
    renderLeadDetailRoute(deps, { id: params['id'] ?? '' }),
  'customer-detail': (deps, params) =>
    renderCustomerDetailRoute(deps, { id: params['id'] ?? '' }),
  'job-detail': (deps, params) =>
    renderJobDetailRoute(deps, { id: params['id'] ?? '' }),
  'opportunity-detail': (deps, params) =>
    renderOpportunityDetailRoute(deps, { id: params['id'] ?? '' }),
  'estimate-detail': (deps, params) =>
    renderEstimateDetailRoute(deps, { id: params['id'] ?? '' }),
  'accept-invite': (deps, params) =>
    renderAcceptInviteRoute(deps, { token: params['token'] ?? '' }),
};

export interface ShellMount {
  readonly element: HTMLElement;
  dispose(): void;
}

export function renderShell(
  deps: PlatformDeps,
  footer: HTMLElement | null = null,
): ShellMount {
  adoptSheet(SHEET);
  const desktop = window.matchMedia(DESKTOP_LAYOUT);
  const appearance = footer?.querySelector('fieldset[data-bn="appearance"]');
  const footerAppearanceSlot = appearance?.parentElement;

  const skipLink = el(
    'a',
    { href: '#main-content', 'data-bn-skip-link': '' },
    'Skip to main content',
  );

  // Every route's link is tracked here — the rail, the thumb bar and the
  // sheet each render the same NAV_ITEMS as independent anchors, so a
  // route's active state has to be applied to every anchor representing it.
  const navAnchors = new Map<string, HTMLAnchorElement[]>();

  function trackAnchor(route: string, anchor: HTMLAnchorElement): void {
    const existing = navAnchors.get(route);
    if (existing) existing.push(anchor);
    else navAnchors.set(route, [anchor]);
  }

  function navLink(item: NavItem, testIdPrefix: string): HTMLAnchorElement {
    const platformControl =
      testIdPrefix === 'shell-quick-nav'
        ? 'bn-tab'
        : testIdPrefix === 'shell-nav'
          ? 'bn-sidebar-item'
          : null;
    const link = el(
      'a',
      {
        href: item.route,
        'data-bn-nav-item': item.route,
        ...(platformControl ? { 'data-bn': platformControl } : {}),
        'data-testid': `${testIdPrefix}-${item.route.slice(1)}`,
      },
      htmlFragment(item.icon),
      el('span', {}, item.label),
    );
    trackAnchor(item.route, link);
    return link;
  }

  function groupedNav(testIdPrefix: string): HTMLElement[] {
    return NAV_GROUP_ORDER.map((group) => {
      const list = el('menu', {});
      for (const item of NAV_ITEMS.filter((i) => i.group === group)) {
        list.append(el('li', {}, navLink(item, testIdPrefix)));
      }
      const headingId = `${testIdPrefix}-group-${group}`;
      return el(
        'section',
        { 'data-bn-nav-group': group, 'aria-labelledby': headingId },
        el(
          'h2',
          { 'data-bn-nav-group-label': '', id: headingId },
          NAV_GROUP_LABELS[group],
        ),
        list,
      );
    });
  }

  // ── Account ────────────────────────────────────────────────────────────
  // The rail (desktop) and the header (phone) each host their own avatar
  // node; both are driven by the one `deps.auth` effect below rather than
  // being cloned, so neither can go stale.
  const avatar = el('span', { 'data-bn-avatar': '', 'aria-hidden': 'true' });
  const headerAvatar = el('figure', {
    'data-bn-avatar': '',
    'aria-hidden': 'true',
  });
  const userName = el('span', {
    'data-bn-user-name': '',
  });

  const logout = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'ghost',
      hidden: true,
    },
    'Sign out',
  );
  const profileId = 'shell-profile-actions';
  const profilePopover = el(
    'div',
    {
      id: profileId,
      'data-bn-profile-popover': '',
      role: 'group',
      'aria-label': 'Account actions',
    },
    logout,
  );
  const nativePopover = typeof profilePopover.showPopover === 'function';
  if (nativePopover) profilePopover.setAttribute('popover', 'auto');
  else profilePopover.hidden = true;
  const profile = el(
    'button',
    {
      type: 'button',
      'data-bn-button': '',
      'data-bn-variant': 'ghost',
      'data-bn-profile-trigger': '',
      popovertarget: nativePopover ? profileId : undefined,
      'aria-controls': profileId,
      'aria-expanded': 'false',
      hidden: true,
    },
    avatar,
    userName,
    htmlFragment(GP_ICON_CHEVRON_RIGHT),
  );
  const headerAccount = el(
    'aside',
    { 'data-bn-shell-account': '', 'aria-label': 'Account' },
    headerAvatar,
  );

  // ── Desktop rail ───────────────────────────────────────────────────────
  const railBrand = el(
    'a',
    { href: '/dashboard', 'data-bn-rail-brand': '' },
    htmlFragment(platformMark(26)),
    el('span', {}, platformName),
  );
  const railNav = el(
    'nav',
    { 'data-bn-rail-nav': '', 'aria-label': 'Primary' },
    ...groupedNav('shell-nav'),
  );
  const railFoot = el(
    'aside',
    { 'data-bn-rail-foot': '', 'aria-label': 'Account' },
    profile,
    profilePopover,
  );
  const rail = el(
    'div',
    { 'data-bn-shell-rail': '', 'data-bn': 'bn-sidebar' },
    railBrand,
    railNav,
    railFoot,
  );

  // ── Phone header ───────────────────────────────────────────────────────
  const headerBrand = el(
    'a',
    { href: '/dashboard', 'data-bn-shell-brand': '' },
    htmlFragment(platformMark(22)),
    el('span', {}, platformName),
  );
  const headerTitle = el('span', { 'data-bn-shell-title': '' });
  const header = el(
    'header',
    { 'data-bn-shell-header': '' },
    headerBrand,
    headerTitle,
    headerAccount,
  );

  // ── Phone thumb bar ────────────────────────────────────────────────────
  const moreButton = el(
    'button',
    {
      type: 'button',
      'data-bn-shell-menu-toggle': '',
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
      'aria-controls': 'shell-more-sheet',
      'data-testid': 'shell-menu-toggle',
    },
    htmlFragment(GP_ICON_MENU),
    el('span', {}, 'More'),
  );
  const thumbList = el('menu', {});
  for (const item of QUICK_NAV_ITEMS) {
    thumbList.append(el('li', {}, navLink(item, 'shell-quick-nav')));
  }
  thumbList.append(el('li', {}, moreButton));
  const thumbBar = el(
    'nav',
    {
      'data-bn-shell-thumbbar': '',
      'data-bn': 'bn-tab-bar',
      'aria-label': 'Quick navigation',
    },
    thumbList,
  );

  // ── "More" sheet ───────────────────────────────────────────────────────
  const sheetClose = el(
    'button',
    {
      type: 'button',
      'data-bn-sheet-close': '',
      'aria-label': 'Close menu',
      autofocus: true,
    },
    htmlFragment(GP_ICON_CLOSE),
  );
  const sheetScrim = el('div', {
    'data-bn-sheet-scrim': '',
    'aria-hidden': 'true',
  });
  const sheetAppearance = appearance
    ? el(
        'section',
        {
          'data-bn-sheet-appearance': '',
          'aria-labelledby': 'shell-appearance-heading',
        },
        el('h3', { id: 'shell-appearance-heading' }, 'Appearance'),
      )
    : null;
  const sheetFoot = el('div', { 'data-bn-rail-foot': '' });
  const sheetNav = el(
    'nav',
    { 'aria-label': 'All sections', 'data-bn': 'bn-sheet' },
    el(
      'div',
      { 'data-bn-sheet-head': '' },
      el('span', { 'data-bn': 'bn-grabber', 'aria-hidden': 'true' }),
      el('h2', { id: 'shell-more-heading' }, 'More'),
      sheetClose,
    ),
    sheetAppearance,
    ...groupedNav('shell-mobile-nav'),
    sheetFoot,
  );
  const sheet = el(
    'dialog',
    {
      'data-bn-shell-sheet': '',
      id: 'shell-more-sheet',
      'aria-labelledby': 'shell-more-heading',
    },
    sheetScrim,
    sheetNav,
  );

  const main = el('main', { id: 'main-content', 'data-bn-main': '' });

  const shellRoot = el(
    'div',
    { 'data-bn-shell': '' },
    header,
    rail,
    main,
    thumbBar,
    sheet,
  );

  // Bare wrapper holds either the full shell or just the bare main slot.
  const root = el('div', { 'data-bn-app-root': '' });

  // iOS browsers may resize the visual viewport without resizing the layout
  // viewport when a keyboard appears. Preserve the shell track instead of
  // letting the composer fall behind browser chrome. Ignore pinch zoom.
  const cleanups: Cleanup[] = [];
  if (footer && typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(() => {
      const height = footer.getBoundingClientRect().height;
      if (height > 0)
        shellRoot.style.setProperty('--gp-app-footer-height', `${height}px`);
    });
    observer.observe(footer);
    cleanups.push(() => observer.disconnect());
  }
  const viewport = window.visualViewport;
  const resizeViewport = () => {
    if (viewport && viewport.scale === 1 && viewport.height > 0) {
      shellRoot.style.setProperty(
        '--gp-visual-viewport-height',
        `${viewport.height}px`,
      );
      shellRoot.style.setProperty(
        '--gp-visual-viewport-top',
        `${viewport.offsetTop}px`,
      );
    } else {
      shellRoot.style.removeProperty('--gp-visual-viewport-height');
      shellRoot.style.removeProperty('--gp-visual-viewport-top');
    }
  };
  viewport?.addEventListener('resize', resizeViewport);
  viewport?.addEventListener('scroll', resizeViewport);
  resizeViewport();
  cleanups.push(() => {
    viewport?.removeEventListener('resize', resizeViewport);
    viewport?.removeEventListener('scroll', resizeViewport);
  });
  let currentView: RouteView | null = null;
  let currentRouteName: string | null = null;
  let currentParamsKey = '';
  let bareMainNode: HTMLElement | null = null;

  // Both controls keep their identity as they move between the rail and
  // More. Appearance preserves the native radio state on resize.
  function placeFooterControls(): void {
    const inSheet = !bareMainNode && !desktop.matches;
    const logoutParent = inSheet ? sheetFoot : profilePopover;
    if (logout.parentElement !== logoutParent) logoutParent.append(logout);
    logout.dataset.testid = inSheet ? 'shell-sheet-logout' : 'shell-logout';
    logout.autofocus = nativePopover && !inSheet;
    if (!footer) return;
    if (inSheet) {
      if (appearance && appearance.parentElement !== sheetAppearance)
        sheetAppearance?.append(appearance);
      footer.remove();
      return;
    }
    if (appearance && appearance.parentElement !== footerAppearanceSlot)
      footerAppearanceSlot?.append(appearance);
    if (bareMainNode) root.append(footer);
    else shellRoot.insertBefore(footer, thumbBar);
  }

  function applyLayout(bare: boolean): HTMLElement {
    if (bare) {
      if (!bareMainNode || !bareMainNode.isConnected) {
        clear(root);
        // Same id as the shell's <main>: the skip link is rendered on the
        // bare layout too, and without a target axe flags both the dangling
        // skip link and the content that then sits outside any landmark.
        bareMainNode = el('main', {
          id: 'main-content',
          'data-bn-main': '',
          'data-bn-bare': '',
        });
        root.append(skipLink, bareMainNode);
        placeFooterControls();
      }
      return bareMainNode;
    }
    bareMainNode = null;
    if (!shellRoot.isConnected) {
      clear(root);
      root.append(skipLink, shellRoot);
      placeFooterControls();
    }
    return main;
  }

  function disposeView(): void {
    if (currentView) {
      currentView.dispose();
      currentView = null;
    }
  }

  function mountView(slot: HTMLElement, view: RouteView): void {
    clear(slot);
    slot.append(view.element);
    currentView = view;
  }

  function showError(slot: HTMLElement, message: string): void {
    clear(slot);
    slot.append(el('p', { 'data-bn-route-error': '', role: 'alert' }, message));
  }

  cleanups.push(
    effect(() => {
      const match = deps.router.currentRoute();
      const routeName = match.name as RouteName | null;
      // A direct visit or history navigation resolves before guards run.
      const alias =
        routeName === 'not-found' && signupRedirect(match.params['path']);
      if (alias) {
        void deps.router.navigate(alias, { replace: true });
        return;
      }
      const route = ROUTE_TABLE.find((r) => r.name === routeName);

      const bare = route?.meta?.bareLayout === true;
      const slot = applyLayout(bare);

      if (route?.meta?.title) {
        document.title = `${route.meta.title} · ${platformName}`;
        headerTitle.textContent = route.meta.title;
      } else {
        document.title = platformName;
        headerTitle.textContent = '';
      }

      // Only resume credential setup after confirming a provider session.
      if (routeName === 'onboarding') {
        if (!deps.auth.sessionChecked()) return;
        const signedIn = deps.auth.isAuthenticated();
        let pending = false;
        try {
          pending = Boolean(
            localStorage.getItem('gp_onboarding_needs_credential'),
          );
        } catch {
          // Without the local resume marker the wizard would offer signup.
        }
        if (!signedIn || !pending) {
          void deps.router.navigate(signedIn ? '/settings' : '/login', {
            replace: true,
          });
          return;
        }
      }
      const paramsKey = JSON.stringify(match.params);
      if (currentRouteName === routeName && currentParamsKey === paramsKey) {
        return;
      }
      currentRouteName = routeName;
      currentParamsKey = paramsKey;
      disposeView();

      if (!routeName) {
        // No match yet (very first paint or unknown route) — leave slot empty.
        return;
      }

      if (route?.name === 'placeholder') {
        // Root path — redirect to dashboard. Guard runs again when needed.
        void deps.router.navigate('/dashboard', { replace: true });
        return;
      }

      const paramRenderer = PARAM_ROUTE_RENDERERS[routeName];
      const renderer = ROUTE_RENDERERS[routeName];
      if (!paramRenderer && !renderer) {
        showError(slot, `Route '${routeName}' is not yet migrated.`);
        return;
      }

      try {
        const view = paramRenderer
          ? paramRenderer(deps, match.params)
          : renderer
            ? renderer(deps)
            : null;
        if (!view) {
          showError(slot, `Route '${routeName}' is not yet migrated.`);
          return;
        }
        mountView(slot, view);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Failed to render route.';
        showError(slot, message);
      }
    }).dispose,
  );

  cleanups.push(
    effect(() => {
      const path = deps.router.pathname();
      for (const [route, links] of navAnchors) {
        for (const link of links) {
          if (path.startsWith(route)) {
            link.setAttribute('data-bn-active', '');
            link.setAttribute('aria-current', 'page');
          } else {
            link.removeAttribute('data-bn-active');
            link.removeAttribute('aria-current');
          }
        }
      }
    }).dispose,
  );

  cleanups.push(
    effect(() => {
      const user = deps.auth.user();
      if (user) {
        const initials = deps.auth.initials();
        avatar.textContent = initials;
        headerAvatar.textContent = initials;
        const name = deps.auth.displayName();
        userName.textContent = name;
        profile.setAttribute('aria-label', `Account options for ${name}`);
        profile.title = name;
        profile.hidden = false;
        headerAvatar.hidden = false;
        logout.hidden = false;
      } else {
        avatar.textContent = '';
        headerAvatar.textContent = '';
        userName.textContent = '';
        profile.hidden = true;
        headerAvatar.hidden = true;
        logout.hidden = true;
        closeProfile();
      }
    }).dispose,
  );

  function profileOpen(): boolean {
    return nativePopover
      ? profilePopover.matches(':popover-open')
      : !profilePopover.hidden;
  }

  function closeProfile(restoreFocus = false): void {
    if (!profileOpen()) return;
    profile.setAttribute('aria-expanded', 'false');
    if (nativePopover) profilePopover.hidePopover();
    else profilePopover.hidden = true;
    if (restoreFocus && !profile.hidden) profile.focus({ preventScroll: true });
  }

  if (nativePopover) {
    cleanups.push(
      on(profilePopover, 'toggle', () => {
        const open = profileOpen();
        const wasOpen = profile.getAttribute('aria-expanded') === 'true';
        profile.setAttribute('aria-expanded', String(open));
        if (
          !open &&
          wasOpen &&
          document.activeElement === document.body &&
          !profile.hidden
        )
          profile.focus({ preventScroll: true });
      }),
    );
  } else {
    cleanups.push(
      on(profile, 'click', () => {
        if (profileOpen()) closeProfile(true);
        else {
          profilePopover.hidden = false;
          profile.setAttribute('aria-expanded', 'true');
          logout.focus({ preventScroll: true });
        }
      }),
      on(document, 'click', (event) => {
        if (event.target instanceof Node && !railFoot.contains(event.target)) {
          const active = document.activeElement;
          closeProfile(
            active === document.body || profilePopover.contains(active),
          );
        }
      }),
      on(root, 'keydown', (event) => {
        if (event.key === 'Escape' && profileOpen()) {
          event.preventDefault();
          closeProfile(true);
        }
      }),
    );
  }

  function closeSheet(): void {
    if (sheet.open) sheet.close();
    moreButton.setAttribute('aria-expanded', 'false');
  }

  cleanups.push(
    on(logout, 'click', () => {
      closeProfile();
      closeSheet();
      void deps.auth.logout();
    }),
    on(moreButton, 'click', () => {
      sheet.showModal();
      moreButton.setAttribute('aria-expanded', 'true');
    }),
    on(sheetClose, 'click', closeSheet),
    on(sheetScrim, 'click', closeSheet),
    on(sheet, 'cancel', (event) => {
      event.preventDefault();
      closeSheet();
    }),
    on(desktop, 'change', () => {
      if (desktop.matches) closeSheet();
      else closeProfile();
      placeFooterControls();
    }),
    effect(() => {
      deps.router.pathname();
      closeSheet();
      closeProfile();
    }).dispose,
  );

  cleanups.push(
    on(root, 'click', (event) => {
      const anchor = (event.target as Element | null)?.closest?.(
        'a[href]',
      ) as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute('href') ?? '';
      if (!href.startsWith('/') || href.startsWith('//')) return;
      if (anchor.target === '_blank' || anchor.hasAttribute('download')) return;
      const ev = event as MouseEvent;
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      event.preventDefault();
      if (sheet.contains(anchor)) closeSheet();
      void deps.router.navigate(href);
    }),
  );

  return {
    element: root,
    dispose: () => {
      closeSheet();
      closeProfile();
      disposeView();
      for (const fn of cleanups) fn();
    },
  };
}

function htmlFragment(html: string): DocumentFragment {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  return tpl.content;
}
