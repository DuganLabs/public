import { fontResponse } from './font-response.js';
import { privateMounts } from './private-mounts.js';
import { withProductHome } from './product-home.js';
// Private-host & Wave 2 platform route handlers for gp-tenant-site.
// Serves all 11 domains' private.<domain> owner hubs (including /pm boards,
// duganlabs /scorecard + portfolio, greenput /admin + compliance/mailtest routes,
// pendingbusiness /owner + invited-member session probe, and t4bs /owner + GAME_DB
// passkeys) behind the single multi-tenant Worker (ADR 0008, ADR 0011, ADR 0012).
import { createPrivateGate, originUpstream, serviceUpstream } from '@duganlabs/basenative';
import { ownerSessionProbe, OWNER_SESSION_PROBE_PATH } from '@duganlabs/basenative/auth/session-probe';
import { json } from '@duganlabs/basenative/headers';
import { COMING_SOON_FAVICON } from '@duganlabs/basenative/logo';
import { createTenant } from '@duganlabs/greenput';
import { ADMIN_LINK, adminRoute } from '@duganlabs/greenput/admin';
import { auditLogRoute } from '@duganlabs/greenput/audit-log';
import { complianceRoute } from '@duganlabs/greenput/compliance';
import { consentLedgerRoute } from '@duganlabs/greenput/consent-ledger';
import { dsarRoute } from '@duganlabs/greenput/dsar';
import { envMailer } from '@duganlabs/greenput/mailer';
import { mailTestRoute } from '@duganlabs/greenput/mailtest';
import { preferencesRoute } from '@duganlabs/greenput/preferences';
import { mountPmBoard, pmLoginLocation } from '@duganlabs/pm';
import { portfolioUpstream, PORTFOLIO_LINK } from '@duganlabs/pm/portfolio';
import { withScorecard, SCORECARD_LINK } from '@duganlabs/pm/scorecard';
import { withGamePasskeys } from './game-passkeys.js';
import { invitedMember } from './invited-members.js';

import epics from '../../../pm/epics.generated.mjs';

// Wave 1 content + brand assets (already under services/tenant-site/tenants/<slug>/).
import boxsizedContent from '../tenants/boxsized/content.json' with { type: 'json' };
import boxsizedBrand from '../tenants/boxsized/brand/assets.generated.js';
import boxsizedPm from '../../../apps/boxsized/pm/pm.generated.js';

import hipowerincContent from '../tenants/hipowerinc/content.json' with { type: 'json' };
import hipowerincBrand from '../tenants/hipowerinc/brand/assets.generated.js';
import hipowerincPm from '../../../apps/hipowerinc/pm/pm.generated.js';

import theduganhouseContent from '../tenants/theduganhouse/content.json' with { type: 'json' };
import theduganhouseBrand from '../tenants/theduganhouse/brand/assets.generated.js';
import theduganhousePm from '../../../apps/theduganhouse/pm/pm.generated.js';

import visitnorthwoodContent from '../tenants/visitnorthwood/content.json' with { type: 'json' };
import visitnorthwoodBrand from '../tenants/visitnorthwood/brand/assets.generated.js';
import visitnorthwoodPm from '../../../apps/visitnorthwood/pm/pm.generated.js';

import warrenmdContent from '../tenants/warrenmd/content.json' with { type: 'json' };
import warrenmdBrand from '../tenants/warrenmd/brand/assets.generated.js';
import warrenmdPm from '../../../apps/warrenmd/pm/pm.generated.js';

// Wave 2 content + brand assets (moved into services/tenant-site/tenants/<slug>/ in Wave 2 PR 3).
import basenativeContent from '../tenants/basenative/content.json' with { type: 'json' };
import basenativeBrand from '../tenants/basenative/brand/assets.generated.js';
import basenativePm from '../../../apps/basenative/pm/pm.generated.js';

import duganlabsContent from '../tenants/duganlabs/content.json' with { type: 'json' };
import duganlabsBrand from '../tenants/duganlabs/brand/assets.generated.js';
import duganlabsPm from '../../../apps/duganlabs/pm/pm.generated.js';

import greenputContent from '../tenants/greenput/content.json' with { type: 'json' };
import greenputBrand from '../tenants/greenput/brand/assets.generated.js';
import greenputPm from '../../../apps/greenput/pm/pm.generated.js';

import pendingbusinessContent from '../tenants/pendingbusiness/content.json' with { type: 'json' };
import pendingbusinessBrand from '../tenants/pendingbusiness/brand/assets.generated.js';
import pendingbusinessPm from '../../../apps/pendingbusiness/pm/pm.generated.js';

import t4bsContent from '../tenants/t4bs/content.json' with { type: 'json' };
import t4bsBrand from '../tenants/t4bs/brand/assets.generated.js';
import t4bsPm from '../../../apps/t4bs/pm/pm.generated.js';

import warrenduganContent from '../tenants/warrendugan/content.json' with { type: 'json' };
import warrenduganBrand from '../tenants/warrendugan/brand/assets.generated.js';
import warrenduganPm from '../../../apps/warrendugan/pm/pm.generated.js';

const PORTFOLIO_APPS = [
  { app: 'duganlabs', content: duganlabsContent, pm: duganlabsPm },
  { app: 'basenative', content: basenativeContent, pm: basenativePm },
  { app: 'boxsized', content: boxsizedContent, pm: boxsizedPm },
  { app: 'greenput', content: greenputContent, pm: greenputPm },
  { app: 'hipowerinc', content: hipowerincContent, pm: hipowerincPm },
  { app: 'pendingbusiness', content: pendingbusinessContent, pm: pendingbusinessPm, mount: '/owner' },
  { app: 't4bs', content: t4bsContent, pm: t4bsPm, mount: '/owner' },
  { app: 'theduganhouse', content: theduganhouseContent, pm: theduganhousePm },
  { app: 'visitnorthwood', content: visitnorthwoodContent, pm: visitnorthwoodPm },
  { app: 'warrendugan', content: warrenduganContent, pm: warrenduganPm },
  { app: 'warrenmd', content: warrenmdContent, pm: warrenmdPm },
];

// Bind the existing notice to both the registered first-party host and the
// published site. Independent businesses must supply their own legal content.
export function portfolioContent(siteId, hostname) {
  return PORTFOLIO_APPS.find(({ app, content }) => app === siteId && content.domain === hostname)?.content;
}

// Only public brand files are served before sign-in. Never forward the
// request or credentials to a mounted product just to obtain a favicon.
const brands = new Map([
  ['basenative', basenativeBrand], ['boxsized', boxsizedBrand], ['duganlabs', duganlabsBrand],
  ['greenput', greenputBrand], ['hipowerinc', hipowerincBrand], ['pendingbusiness', pendingbusinessBrand],
  ['t4bs', t4bsBrand], ['theduganhouse', theduganhouseBrand], ['visitnorthwood', visitnorthwoodBrand],
  ['warrendugan', warrenduganBrand], ['warrenmd', warrenmdBrand],
]);
const iconKeys = new Map([
  ['/favicon.ico', 'faviconIco'], ['/favicon-light.png', 'faviconLight'],
  ['/favicon-dark.png', 'faviconDark'], ['/apple-touch-icon.png', 'appleTouchIcon'],
  [COMING_SOON_FAVICON.png, 'comingSoonFaviconPng'],
  [COMING_SOON_FAVICON.ico, 'comingSoonFaviconIco'],
]);
export function siteIcon(siteId, path) {
  const key = iconKeys.get(path);
  const encoded = key && brands.get(siteId)?.[key];
  return encoded ? Uint8Array.from(atob(encoded), ch => ch.charCodeAt(0)) : null;
}

// Admin reads the same generated repository boards as /pm. A tenant gets
// its own board only. Never infer portfolio access from a URL parameter.
const ENGINEERING_BOARDS = Object.freeze(Object.fromEntries(PORTFOLIO_APPS.map(
  ({ app, content, pm, mount }) => [app, Object.freeze({
    app, pm, mount, content: Object.freeze({ name: content.name, domain: content.domain }),
  })],
)));

export function engineeringBoardsFor(tenant, principal, ownerId) {
  if (!ownerId || principal?.verified !== true || principal.owner !== true || principal.subject !== ownerId
      || !principal.memberships?.some(m => m.active === true && m.siteId === tenant.siteId && m.role === 'owner')) return null;
  const own = Object.hasOwn(ENGINEERING_BOARDS, tenant.siteId) && ENGINEERING_BOARDS[tenant.siteId];
  if (!own || own.content.domain !== tenant.domain || own.pm.app !== tenant.siteId) return null;
  return Object.freeze(own.app === 'duganlabs' ? Object.values(ENGINEERING_BOARDS) : [own]);
}

const pbInvitedMember = (env, email) => invitedMember({ APP: env?.APP_PENDINGBUSINESS ?? env?.APP }, email);

export const OWNER_MOUNTS = Object.freeze({
  pendingbusiness: '/owner',
  t4bs: '/owner',
});

async function runGreenputPlatformRoutes(request, env) {
  const gated = await mailTestRoute(request, env, {
    mailer: envMailer(env, greenputContent.name),
    siteName: greenputContent.name,
    domain: greenputContent.domain,
  });
  if (gated) return gated;
  // Let POST /api/consent/preferences on public hosts reach the shared CMP handler.
  const cmpUrl = new URL(request.url);
  const cmpPublic = cmpUrl.pathname === '/api/consent/preferences' && !cmpUrl.hostname.startsWith('private.');
  const consent = cmpPublic ? null : await consentLedgerRoute(request, env, { content: greenputContent });
  if (consent) return consent;
  const audit = await auditLogRoute(request, env, { content: greenputContent });
  if (audit) return audit;
  const dsar = await dsarRoute(request, env, { content: greenputContent });
  if (dsar) return dsar;
  const compliance = await complianceRoute(request, env, { content: greenputContent });
  if (compliance) return compliance;
  const preferences = await preferencesRoute(request, env, { content: greenputContent });
  if (preferences) return preferences;
  return adminRoute(request, env, { content: greenputContent, sites: PORTFOLIO_APPS });
}

/**
 * Platform routes (/_mail/test and fail-closed owner APIs) on greenput.com apex.
 */
export async function handleGreenputPublicPlatformRoutes(request, env) {
  return runGreenputPlatformRoutes(request, env);
}

/**
 * Answer service-binding probes (`GET https://*.internal/internal/owner-session`)
 * from pending-business (`owner.internal`) and T4BS Pages (`hub.internal`).
 * Returns null for non-internal hostnames.
 */
export function handleInternalProbe(request, env) {
  const url = new URL(request.url);
  if (!url.hostname.endsWith('.internal')) return null;
  if (request.method === 'GET' && url.pathname === OWNER_SESSION_PROBE_PATH) {
    if (url.hostname === 'hub.internal') {
      return ownerSessionProbe(request, env, { domain: t4bsContent.domain });
    }
    return ownerSessionProbe(request, env, {
      domain: pendingbusinessContent.domain,
      invitedMember: pbInvitedMember,
    });
  }
  const res = json({ ok: false }, 404);
  res.headers.set('cache-control', 'no-store');
  return res;
}

const ownerContent = (content, siteIconMode, siteIconPrefix = '') => ({
  ...content, siteIconMode, siteIconPrefix,
});

const PRIVATE_HANDLERS = {
  boxsized: (siteIconMode) => mountPmBoard({
    content: ownerContent(boxsizedContent, siteIconMode),
    brandAssets: boxsizedBrand,
    pm: boxsizedPm,
    createSite: createTenant,
  }),
  hipowerinc: (siteIconMode) => mountPmBoard({
    content: ownerContent(hipowerincContent, siteIconMode),
    brandAssets: hipowerincBrand,
    pm: hipowerincPm,
    createSite: createTenant,
  }),
  theduganhouse: (siteIconMode) => mountPmBoard({
    content: ownerContent(theduganhouseContent, siteIconMode),
    brandAssets: theduganhouseBrand,
    pm: theduganhousePm,
    createSite: createTenant,
  }),
  visitnorthwood: (siteIconMode) => mountPmBoard({
    content: ownerContent(visitnorthwoodContent, siteIconMode),
    brandAssets: visitnorthwoodBrand,
    pm: visitnorthwoodPm,
    createSite: createTenant,
  }),
  warrenmd: (siteIconMode) => mountPmBoard({
    content: ownerContent(warrenmdContent, siteIconMode),
    brandAssets: warrenmdBrand,
    pm: warrenmdPm,
    createSite: createTenant,
  }),
  duganlabs: (siteIconMode) => createPrivateGate(
    createTenant(ownerContent(duganlabsContent, siteIconMode), duganlabsBrand, {
      links: [
        PORTFOLIO_LINK,
        SCORECARD_LINK,
        { href: '/site', icon: 'layers', title: 'DuganLabs blog and legacy site', text: 'Legacy site · behind the same login' },
      ],
    }),
    {
      domain: duganlabsContent.domain,
      upstream: withScorecard(
        portfolioUpstream({
          content: ownerContent(duganlabsContent, siteIconMode),
          apps: PORTFOLIO_APPS,
          epics,
          next: serviceUpstream('UPSTREAM_DUGANLABS'),
        }),
        {
          content: ownerContent(duganlabsContent, siteIconMode),
          tenants: PORTFOLIO_APPS,
          boards: PORTFOLIO_APPS.filter((a) => a.app === 'greenput' || a.app === 'basenative'),
        },
      ),
    },
  ),
  warrendugan: (siteIconMode) => mountPmBoard({
    content: ownerContent(warrenduganContent, siteIconMode),
    brandAssets: warrenduganBrand,
    pm: warrenduganPm,
    createSite: createTenant,
    links: [{ href: '/site', icon: 'layers', title: 'WarrenDugan.com (legacy site)', text: 'Legacy site · behind the same login' }],
    next: serviceUpstream('UPSTREAM_WARRENDUGAN'),
  }),
  basenative: (siteIconMode) => mountPmBoard({
    content: ownerContent(basenativeContent, siteIconMode),
    brandAssets: basenativeBrand,
    pm: basenativePm,
    createSite: createTenant,
    links: [
      { href: privateMounts.basenative.path, icon: 'layers', title: 'BaseNative docs and tools', text: 'API reference, guides, components, builder and playground' },
    ],
    next: originUpstream('https://basenative-docs.pages.dev'),
  }),
  greenput: (siteIconMode) => {
    const site = mountPmBoard({
      content: ownerContent(greenputContent, siteIconMode),
      brandAssets: greenputBrand,
      pm: greenputPm,
      createSite: createTenant,
      links: [
        { href: 'https://app.greenput.com/login', icon: 'layers', title: 'Business portal', text: 'Manage leads, jobs and invoices with your provider passkey' },
        ADMIN_LINK,
        { href: '/site', icon: 'layers', title: 'GreenPut marketing site', text: 'Full marketing site (BaseNative) · behind the same login' },
      ],
      next: withProductHome(serviceUpstream('UPSTREAM_GREENPUT'), greenputContent),
    });
    return {
      async fetch(request, env, ctx) {
        const routed = await runGreenputPlatformRoutes(request, env);
        return routed ?? site.fetch(request, env, ctx);
      },
    };
  },
  pendingbusiness: (siteIconMode) => {
    const hub = mountPmBoard({
      content: ownerContent(pendingbusinessContent, siteIconMode, '/owner'),
      brandAssets: pendingbusinessBrand,
      pm: pendingbusinessPm,
      createSite: createTenant,
      links: [{ href: '/', icon: 'layers', title: 'PendingBusiness app', text: 'The product · same sign-in' }],
      siteOptions: { ownerMount: '/owner' },
    });
    return {
      fetch: (request, env, ctx) => hub.fetch(request, {
        ...env,
        APP: env?.APP_PENDINGBUSINESS ?? env?.APP,
        OWNER_HANDLES: env?.OWNER_HANDLES ?? 'wmd,warren',
        invitedMember: pbInvitedMember,
      }, ctx),
    };
  },
  t4bs: (siteIconMode) => {
    const hub = withGamePasskeys(mountPmBoard({
      content: ownerContent(t4bsContent, siteIconMode, '/owner'),
      brandAssets: t4bsBrand,
      pm: t4bsPm,
      createSite: createTenant,
      links: [{ href: privateMounts.t4bs.path, icon: 'layers', title: 'T4BS game', text: 'The product · same sign-in' }],
      siteOptions: { ownerMount: '/owner' },
    }));
    return {
      fetch: (request, env, ctx) => hub.fetch(request, {
        ...env,
        OWNER_HANDLES: env?.OWNER_HANDLES ?? 'wmd',
      }, ctx),
    };
  },
};

const handlerCache = new Map();

export function getPrivateHandler(siteId, siteIconMode) {
  if (!Object.hasOwn(PRIVATE_HANDLERS, siteId)) return null;
  const key = siteId + ':' + (siteIconMode ?? '');
  let handler = handlerCache.get(key);
  if (!handler) {
    handler = PRIVATE_HANDLERS[siteId](siteIconMode);
    handlerCache.set(key, handler);
  }
  return handler;
}

/**
 * Dispatch a private.<domain> request for one of the 11 hosted domains.
 * Returns null if siteId is a dynamically onboarded tenant without a static handler.
 */
export async function handlePrivateHost(siteId, request, env, ctx, siteIconMode) {
  const handler = getPrivateHandler(siteId, siteIconMode);
  if (!handler) return null;
  const result = fontResponse(request, OWNER_MOUNTS[siteId] ?? '') ?? await handler.fetch(request, env, ctx);
  // Keep the gate's decision and the docs site's native child path. A
  // signed-out visit should resume at that page after the passkey ceremony.
  if (siteId === 'basenative' && result.status === 302 && result.headers.get('location') === '/login') {
    const url = new URL(request.url);
    if (privateMounts.basenative.contains(url)) {
      result.headers.set('location', pmLoginLocation('/login', url.pathname, url.search));
    }
  }
  return result;
}
