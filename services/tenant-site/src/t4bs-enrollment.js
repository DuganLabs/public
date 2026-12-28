// Product-specific enrollment surface, derived from the reviewed T4BS
// enrollment flow. Stay on the issuer for membership; send only a one-use
// proof to the fixed play host. Never send an invitation or create a customer.
import { membershipForm } from '../../../libs/basenative/src/membership-form.js';
import { withBrand } from '@duganlabs/basenative/brand';
import { htmlHeaders, json } from '@duganlabs/basenative/headers';
import { resolvePortalIdentity, singleCookie } from '../../../libs/greenput/src/portal-session.js';
import { tenantSessionRoutes } from '@duganlabs/greenput/handoff';
import { tenantExperience } from '@duganlabs/greenput/experiences';
import { readBoundedText, TenantRequestError } from '../../../libs/greenput/src/tenant-request.js';
import greenput from '../tenants/greenput/content.json' with {type: 'json'};

const issuer = 'https://account.greenput.com';
const join = '/join/t4bs';
const manage = join + '/invitations';
const formCookie = '__Host-t4bs-enrollment';
const err = (status, error) => json({ok:false, error}, status);
const brand = withBrand({name: greenput.name, domain: greenput.domain, brand: greenput.brand});
function view(request, params) {
  const nonce = crypto.randomUUID().replaceAll('-', '');
  const path = new URL(request.url).pathname;
  const old = singleCookie(request, formCookie);
  const csrf = /^[a-f0-9]{32}$/.test(old) ? old : crypto.randomUUID().replaceAll('-', '');
  const body = membershipForm(brand, {nonce, path, csrf, ...params});
  const headers = htmlHeaders(nonce, {allowFonts:true, extra:{'cache-control':'private, no-store', 'x-robots-tag':'noindex, nofollow, noarchive', 'referrer-policy':params.destination?'strict-origin':'same-origin'}});
  if (params.destination) headers['content-security-policy'] = headers['content-security-policy'].replace("form-action 'self'", "form-action 'self' https://" + params.destination);
  if (csrf !== old && !params.destination) headers['set-cookie'] = `${formCookie}=${csrf}; Secure; HttpOnly; SameSite=Strict; Path=/`;
  return new Response(request.method === 'HEAD' ? null : body, {status: params.status ?? 200, headers});
}
async function form(request, commands) {
  if (request.headers.get('origin') !== issuer) throw new TenantRequestError(403,'forbidden');
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/x-www-form-urlencoded') throw new TenantRequestError(415,'form-required');
  const data = new URLSearchParams(await readBoundedText(request,4096));
  const csrf = singleCookie(request,formCookie);
  if (!/^[a-f0-9]{32}$/.test(csrf) || data.get('csrf') !== csrf) throw new TenantRequestError(403,'forbidden');
  const command = data.get('command');
  if (!Object.hasOwn(commands,command)) throw new TenantRequestError(400,'invalid-request');
  const required = ['command','csrf',...commands[command]];
  if (data.size !== required.length || required.some(key=>data.getAll(key).length!==1)) throw new TenantRequestError(400,'invalid-request');
  return Object.fromEntries(data);
}
export async function t4bsEnrollment(request, context) {
  const url = new URL(request.url);
  if(url.origin !== issuer || ![join,manage].includes(url.pathname) || url.search) return err(404,'not-found');
  if(!['GET','HEAD','POST'].includes(request.method)) return err(405,'method-not-allowed');
  const {portal,store,registry} = context;
  if(!portal || !store) return err(503,'unavailable');
  const tenant = tenantExperience('t4bs',registry);
  const identity = await resolvePortalIdentity(request,portal);
  if(!identity) return view(request,{title:'Sign in to continue',description:'A verified GreenPut account is required for T4BS invitations.',status:401,links:[{href:'https://app.greenput.com/portal/login',label:'Sign in to GreenPut'},{href:'https://play.t4bs.com/owner/login',label:'Game owner sign-in'}]});
  let principal = await store.principal(tenant,identity);
  const read = request.method !== 'POST';
  try {
    if(url.pathname === manage) {
      // list() supplies the existing authorization check before rendering a
      // manager form; review/end also recheck the actor in their transactions.
      await store.list(tenant,principal);
      if(read) return managerView(request);
      const data = await form(request,{'review-player':['email'],'end-player':['id','confirmation']});
      if(data.command === 'review-player') {
        const result = await store.reviewPlayer(tenant,principal,data.email);
        return view(request,{title:'End T4BS player access?',description:'This ends only the selected active invitation grant. The original acceptance record and other members remain unchanged.',forms:[{command:'end-player',button:'End player access',fields:[{type:'hidden',name:'id',value:result.id},{type:'hidden',name:'confirmation',value:result.confirmation}]}],links:[{href:manage,label:'Cancel and return to invitations'}]});
      }
      await store.endPlayer(tenant,principal,data.id,data.confirmation);
      return managerView(request,'Player access ended. Acceptance history preserved.');
    }
    if(!read) {
      const data = await form(request,{accept:['code'],play:[],account:[]});
      if(data.command === 'accept') principal = await store.accept(tenant,identity,data.code);
      else {
        const host = data.command === 'account' ? 'account.t4bs.com' : 'play.t4bs.com';
        const response = await tenantSessionRoutes(new Request(issuer+'/api/session/authorize',{method:'POST',headers:{origin:issuer,'content-type':'application/json',cookie:request.headers.get('cookie')||''},body:JSON.stringify({hostname:host})}),{...context,tenant:tenantExperience('greenput',registry)});
        if(!response?.ok) return err(response?.status??503,'session-unavailable');
        const {action,proof} = await response.json();
        if(action !== 'https://' + host + '/api/session/claim' || !/^[a-zA-Z0-9_-]{43}$/.test(proof)) return err(503,'session-unavailable');
        return view(request,{title:'Confirm sign-in',description:'Continue within one minute to start a game session. You can cancel and return to your membership.',destination:host,forms:[{action,proof,button:'Continue to ' + host}],links:[{href:join,label:'Cancel'}]});
      }
    }
    const active = principal.memberships.some(m=>m.siteId==='t4bs' && m.role==='player'&&m.active===true);
    const manager = principal.memberships.some(m=>m.siteId==='t4bs' && m.role==='admin'&&m.active===true);
    return view(request,{title:active?'T4BS membership':'Join T4BS',description:active?'Your player access is active.':'Use the invitation code for your verified email. A waitlist signup does not grant access.',forms:active?[{command:'play',button:'Open game'},{command:'account',button:'View game history'}]:[{command:'accept',button:'Accept invitation',fields:[{name:'code',label:'Invitation code',pattern:'[A-Za-z0-9_-]{43}',minlength:43,maxlength:43,spellcheck:false}]}],links:manager?[{href:manage,label:'Manage invitations'}]:[]});
  } catch(error) {return err(error instanceof TenantRequestError?error.status:503,'unavailable');}
}
function managerView(request,notice) {
  return view(request,{title:'T4BS invitations',description:'Review an accepted player grant before ending access.',notice,forms:[{command:'review-player',button:'Review player access',fields:[{name:'email',type:'email',label:'Verified player email',maxlength:254}]}],links:[{href:join,label:'Back to membership'}]});
}
