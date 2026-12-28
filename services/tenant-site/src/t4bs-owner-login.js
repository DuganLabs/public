// Reuse the existing BaseNative game-owner passkey ceremony without a new
// relying party, registration route, credential store, or external provider.
import { withBrand } from '@duganlabs/basenative/brand';
import { htmlHeaders, json } from '@duganlabs/basenative/headers';
import { createPasskeyAuth } from '@duganlabs/basenative/auth/passkeys';
import { buildOwnerSessionCookie } from '@duganlabs/basenative/auth/webauthn';
import { login, actionPage, mountPaths } from '@duganlabs/basenative/render';
import { leadsPasskeyStore } from '@duganlabs/greenput/leads-store';
import { tenantSessionRoutes } from '@duganlabs/greenput/handoff';
import { gamePasskeys } from './game-passkeys.js';
import t4bs from '../tenants/t4bs/content.json' with {type:'json'};

const origin = 'https://play.t4bs.com';
const paths = mountPaths('/owner');
const brand = withBrand({name:t4bs.name,domain:t4bs.domain,brand:t4bs.brand});
const auth = createPasskeyAuth({passkeyStore:env=>env?.LEADS?.fetch?leadsPasskeyStore(env.LEADS):null,storeLabel:'LEADS (service binding)'});
export const t4bsOwnerPaths = new Set([paths.login,paths.auth+'/login/options',paths.auth+'/login/verify',paths.logout,'/signed-out']);
const fail = (status,error) => json({ok:false,error},status);
export async function t4bsOwnerLogin(request,env,context) {
  const url = new URL(request.url);
  if(url.origin!==origin || !t4bsOwnerPaths.has(url.pathname)) return fail(404,'not-found');
  const path = url.pathname;
  const read = ['GET','HEAD'].includes(request.method);
  if(!read && (request.method!=='POST'||request.headers.get('origin')!==origin)) return fail(403,'forbidden');
  const scoped = {...env,PRIVATE_HOST:url.hostname,APP:env.GAME_DB?.prepare?gamePasskeys(env.GAME_DB):undefined,OWNER_HANDLES:env.OWNER_HANDLES??'wmd'};
  if(read && [paths.login,'/signed-out'].includes(path)) {
    const nonce=crypto.randomUUID().replaceAll('-','');
    const html=path===paths.login?login(brand,{nonce,host:url.hostname,enrolled:true,paths}):actionPage(brand,{nonce,title:'Signed out',text:'Your session on this site has ended.',home:'https://t4bs.com/',links:[{href:'https://account.greenput.com/join/t4bs',label:'Use a T4BS invitation'}]});
    return new Response(request.method==='HEAD'?null:html,{headers:htmlHeaders(nonce,{allowScript:path===paths.login,allowFonts:true,extra:{'cache-control':'private, no-store','x-robots-tag':'noindex, nofollow, noarchive'}})});
  }
  if(read) return fail(405,'method-not-allowed');
  if(path===paths.auth+'/login/options') return auth.authLoginOptions(brand,url,scoped);
  if(path===paths.auth+'/login/verify') return auth.authLoginVerify(brand,url,request,scoped);
  if(path===paths.logout) {
    const headers = new Headers({'location':'/signed-out','cache-control':'private, no-store','x-robots-tag':'noindex, nofollow','set-cookie':buildOwnerSessionCookie('',{maxAge:0})});
    if(request.headers.get('cookie')?.includes('__Host-gp-tenant=')) {
      const session=await tenantSessionRoutes(new Request(origin+'/api/session/logout',{method:'POST',headers:request.headers}),context);
      if(!session?.headers.has('set-cookie')) return fail(503,'session-unavailable');
      headers.append('set-cookie',session.headers.get('set-cookie'));
    }
    return new Response(null,{status:303,headers});
  }
  return fail(404,'not-found');
}
