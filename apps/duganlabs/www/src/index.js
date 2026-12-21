import { createPrivateGate, serviceUpstream } from '@duganlabs/basenative';
import { createTenant } from '@duganlabs/greenput';
import { portfolioUpstream, PORTFOLIO_LINK } from '@duganlabs/pm/portfolio';
import { withScorecard, SCORECARD_LINK } from '@duganlabs/pm/scorecard';
import content from '../content.json';
import brandAssets from '../brand/assets.generated.js';
import epics from '../../../../pm/epics.generated.mjs';
import pm from '../../pm/pm.generated.js';
import basenativeContent from '../../../basenative/www/content.json';
import basenativePm from '../../../basenative/pm/pm.generated.js';
import boxsizedContent from '../../../../services/tenant-site/tenants/boxsized/content.json';
import boxsizedPm from '../../../boxsized/pm/pm.generated.js';
import greenputContent from '../../../greenput/content.json';
import greenputPm from '../../../greenput/pm/pm.generated.js';
import hipowerincContent from '../../../../services/tenant-site/tenants/hipowerinc/content.json';
import hipowerincPm from '../../../hipowerinc/pm/pm.generated.js';
import pendingbusinessContent from '../../../pendingbusiness/www/content.json';
import pendingbusinessPm from '../../../pendingbusiness/pm/pm.generated.js';
import t4bsContent from '../../../t4bs/www/content.json';
import t4bsPm from '../../../t4bs/pm/pm.generated.js';
import theduganhouseContent from '../../../../services/tenant-site/tenants/theduganhouse/content.json';
import theduganhousePm from '../../../theduganhouse/pm/pm.generated.js';
import visitnorthwoodContent from '../../../../services/tenant-site/tenants/visitnorthwood/content.json';
import visitnorthwoodPm from '../../../visitnorthwood/pm/pm.generated.js';
import warrenduganContent from '../../../warrendugan/www/content.json';
import warrenduganPm from '../../../warrendugan/pm/pm.generated.js';
import warrenmdContent from '../../../../services/tenant-site/tenants/warrenmd/content.json';
import warrenmdPm from '../../../warrenmd/pm/pm.generated.js';

// private.duganlabs.com is the only owner area: hub at /, leads at /leads, login at /login.
// The legacy site (Worker duganlabs) stays behind the same passkey login at its own paths, and its
// home page is also reachable at /site. Reached through the UPSTREAM service binding.
// /scorecard on this host is the dogfooding scorecard (brief F25, card T27), behind the same gate.
// /pm on this host is the cross-app portfolio (brief F5, card T7): every apps/<app>/pm board and pm/EPICS.md,
// read-only, behind the same gate (no session: 302 to /login, no upstream call). This app's own board is at
// /pm/duganlabs so F4 never needs a second board at /pm. Any other private path still reaches UPSTREAM.
const links = [PORTFOLIO_LINK, SCORECARD_LINK, { href: '/site', icon: 'layers', title: 'DuganLabs blog and legacy site', text: 'Legacy site · behind the same login' }];

// t4bs and pendingbusiness own private.<domain>/, so their boards sit at /owner/pm.
const apps = [
  { app: 'duganlabs', content, pm },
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

export default createPrivateGate(createTenant(content, brandAssets, { links }), {
  domain: content.domain,
  upstream: withScorecard(portfolioUpstream({ content, apps, epics, next: serviceUpstream('UPSTREAM') }), { content, tenants: apps, boards: apps.filter((a) => a.app === 'greenput' || a.app === 'basenative') }),
});
