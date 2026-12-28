// Only an actual host-local player session can see recorded daily results.
// History is read-only, bounded and keyed by the original invitation claim.
import { membershipForm } from '../../../libs/basenative/src/membership-form.js';
import { withBrand } from '@duganlabs/basenative/brand';
import { baseSecurityHeaders, htmlHeaders, json } from '@duganlabs/basenative/headers';
import { resolveTenantSession } from '@duganlabs/greenput/handoff';
import { d1Dailies } from '../../../apps/t4bs/private/functions/_shared/d1.js';
import { invitedPlayerClaim } from './t4bs-player-claim.js';
import { faviconSvg } from '@duganlabs/basenative/logo';
import { fontResponse } from './font-response.js';
import brandAssets from '../tenants/t4bs/brand/assets.generated.js';
import t4bs from '../tenants/t4bs/content.json' with {type:'json'};

const origin = 'https://account.t4bs.com';
const join = 'https://account.greenput.com/join/t4bs';
const brand = withBrand({name:t4bs.name, domain:t4bs.domain, brand:t4bs.brand});
const icons = Object.freeze({
  '/favicon.ico': ['faviconIco', 'image/x-icon'],
  '/favicon-light.png': ['faviconLight', 'image/png'],
  '/favicon-dark.png': ['faviconDark', 'image/png'],
  '/apple-touch-icon.png': ['appleTouchIcon', 'image/png'],
});
export function isT4bsBrandPath(path) {
  return path === '/favicon.svg' || Object.hasOwn(icons,path) || path.startsWith('/_bn/fonts/');
}
export function isT4bsMembershipPath(path) { return path === '/membership' || isT4bsBrandPath(path); }
export function t4bsBrandAsset(request,url) {
  if (url.pathname.startsWith('/_bn/fonts/')) return fontResponse(request);
  if (!['GET','HEAD'].includes(request.method) || url.search) return fail(404,'not-found');
  const icon=icons[url.pathname];
  const bytes=url.pathname==='/favicon.svg'?faviconSvg(brand):Uint8Array.from(atob(brandAssets[icon[0]]),c=>c.charCodeAt(0));
  return new Response(request.method==='HEAD'?null:bytes,{headers:{...baseSecurityHeaders(),'content-type':icon?icon[1]:'image/svg+xml','cache-control':'public, max-age=86400, no-transform','x-robots-tag':'noindex, nofollow'}});
}
const unavailable = 'Daily results are unavailable. Try again later.';
const hasPlayer = identity => identity?.verified === true && identity.owner !== true && identity.memberships?.some(m => m.siteId==='t4bs' && m.role==='player' && m.active===true);
const fail = (status,error) => json({ok:false,error},status);

// A saved puzzle day represents a calendar date, not an instant in the
// viewer's local zone. Keep February leap days and avoid timezone shifts.
function dailyRow({day,outcome,score}) {
  if (typeof day!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !['won','lost'].includes(outcome) || !Number.isSafeInteger(score) || score<0) throw new TypeError('Invalid recorded result');
  const date = new Date(day);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10)!==day) throw new TypeError('Invalid recorded date');
  return {title:date.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}),detail:(outcome==='won'?'Solved':'Busted')+' · '+score+(score===1?' point':' points')};
}
async function readHistory(request,env,context,identity) {
  if (!env.GAME_DB?.prepare || env.GAME_DB===env.GREENPUT_DB || env.GAME_DB===env.DB) return null;
  const claim = await invitedPlayerClaim(env,identity);
  if (!claim) return null;
  const results = await d1Dailies(env.GAME_DB).history('u:gp_'+claim,7);
  // Re-resolve the current account session and the original grant after
  // crossing the database boundary; a revocation/expiry during the read
  // must suppress even a previously valid result.
  const after = await resolveTenantSession(request,context.tenant,context);
  if (!hasPlayer(after) || after.subject!==identity.subject || (await invitedPlayerClaim(env,after))!==claim) return null;
  return results;
}

export async function t4bsMembership(request, env, context) {
  const url = new URL(request.url);
  if (url.origin!==origin || !isT4bsMembershipPath(url.pathname) || url.search) return fail(404,'not-found');
  if (!['GET','HEAD'].includes(request.method)) return fail(405,'method-not-allowed');
  if (env.T4BS_PLAY_ENABLED!=='true' || env.ALLOW_PREVIEW_HOST==='true' || context.tenant?.siteId!=='t4bs') return fail(403,'forbidden');
  if (url.pathname !== '/membership') return t4bsBrandAsset(request,url);
  const identity = await resolveTenantSession(request,context.tenant,context);
  if (!hasPlayer(identity)) return fail(403,'forbidden');
  const nonce = crypto.randomUUID().replaceAll('-','');
  const head = request.method==='HEAD';
  let rows=[],notice='';
  if (!head) {
    try {
      const result = await readHistory(request,env,context,identity);
      if (!Array.isArray(result)) notice=unavailable;
      else if (!result.length) notice='Finish a daily puzzle to see your first result here.';
      else {
        rows=result.map(dailyRow);
        const solved=result.filter(row=>row.outcome==='won').length;
        notice=rows.length===1?'Your latest daily puzzle.':`You solved ${solved} of your last ${rows.length} daily puzzles.`;
      }
    } catch { rows=[]; notice=unavailable; }
  }
  const headers=htmlHeaders(nonce,{allowFonts:true,extra:{'cache-control':'private, no-store, no-transform','x-robots-tag':'noindex, nofollow, noarchive','referrer-policy':'no-referrer'}});
  return new Response(head?null:membershipForm(brand,{nonce,title:'T4BS membership',description:'Your player access is active. Only your completed daily puzzles are recorded here.',path:'/membership',notice,rows,listHeading:rows.length?'Daily results':undefined,links:[{href:join,label:'Return to GreenPut'}]}),{headers});
}
