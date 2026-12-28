// Owner-only verified waitlist review. A masked choice is not an invitation,
// and creating a code never sends mail or grants a membership.
import { membershipForm } from '../../../libs/basenative/src/membership-form.js';
import { withBrand } from '@duganlabs/basenative/brand';
import { htmlHeaders, json } from '@duganlabs/basenative/headers';
import { resolveExperiencePrincipal } from '@duganlabs/greenput/invitations';
import { singleCookie } from '../../../libs/greenput/src/portal-session.js';
import { readBoundedText, TenantRequestError } from '../../../libs/greenput/src/tenant-request.js';
import { isT4bsBrandPath, t4bsBrandAsset } from './t4bs-membership.js';
import t4bs from '../tenants/t4bs/content.json' with {type:'json'};

const origin='https://admin.t4bs.com', path='/invitations', cookieName='__Host-t4bs-waitlist';
const brand=withBrand({name:t4bs.name,domain:t4bs.domain,brand:t4bs.brand});
export function isT4bsWaitlistPath(pathname) { return pathname===path || isT4bsBrandPath(pathname); }
const fail=(status,error)=>json({ok:false,error},status);
const hidden=(name,value)=>({name,type:'hidden',value});
const select=(label,options)=>({name:'id',type:'select',label,options:[{value:'',label:'Choose a reference'},...options]});
const ref=row=>(row.source==='import'?'Import':'Waitlist')+' · '+row.id;
const activity=row=>({title:ref(row),detail:row.player_ended_at?'Accepted · Access ended':row.status});
const browse=(before,label)=>({command:'browse',button:label,fields:[hidden('before',String(before))]});
function view(request,params){
  const nonce=crypto.randomUUID().replaceAll('-',''),old=singleCookie(request,cookieName);
  const csrf=/^[a-f0-9]{32}$/.test(old)?old:crypto.randomUUID().replaceAll('-','');
  // The shared trusted picker is added only to pages with actual choices.
  const picker=params.forms?.some(form=>form.fields?.some(field=>field.type==='select'))===true;
  const headers=htmlHeaders(nonce,{allowFonts:true,allowScript:picker,extra:{'cache-control':'private, no-store, no-transform','x-robots-tag':'noindex, nofollow, noarchive','referrer-policy':'same-origin'}});
  if(old!==csrf)headers['set-cookie']=`${cookieName}=${csrf}; Secure; HttpOnly; SameSite=Strict; Path=/`;
  return new Response(request.method==='HEAD'?null:membershipForm(brand,{nonce,path,csrf,...params,picker}),{status:params.status??200,headers});
}
async function form(request){
  if(request.headers.get('origin')!==origin)throw new TenantRequestError(403,'forbidden');
  if(request.headers.get('content-type')?.split(';')[0]!=='application/x-www-form-urlencoded')throw new TenantRequestError(415,'form-required');
  const fields={browse:['before'],choose:['choice'],'review-import':['emails'],approve:['id','email'],revoke:['id']};
  const data=new URLSearchParams(await readBoundedText(request,49152)),csrf=singleCookie(request,cookieName),command=data.get('command');
  if(!/^[a-f0-9]{32}$/.test(csrf)||data.get('csrf')!==csrf)throw new TenantRequestError(403,'forbidden');
  if(!Object.hasOwn(fields,command))throw new TenantRequestError(400,'invalid-request');
  const expected=['csrf','command',...fields[command]];
  if(data.size!==expected.length||expected.some(key=>data.getAll(key).length!==1))throw new TenantRequestError(400,'invalid-request');
  return Object.fromEntries(data);
}
function home(request,rows,notice){
  const pending=rows.filter(row=>row.status==='review');const active=rows.filter(row=>['review','approved'].includes(row.status));
  const forms=[browse('latest','Browse waitlist'),{command:'review-import',button:'Review email list',fields:[{name:'emails',label:'Email addresses (one per line, up to 50)',multiline:true,rows:3,maxlength:12800,spellcheck:false}]}];
  if(pending.length)forms.push({command:'approve',button:'Create invitation code',fields:[select('Pending review',pending.map(row=>({value:row.id,label:ref(row)}))),{name:'email',type:'email',label:'Matching verified email',maxlength:254}]});
  if(active.length)forms.push({command:'revoke',button:'Cancel review or unused code',fields:[select('Pending review or unused code',active.map(row=>({value:row.id,label:ref(row)})))]});
  return view(request,{title:'T4BS invitations',description:'Choose confirmed signups or review an existing import. A code requires separate approval; no invitation is sent.',notice,forms,listHeading:rows.length?'Recent invitation activity (up to 100)':undefined,rows:rows.map(activity)});
}
function choices(request,page,before){
  const forms=[];
  if(page.entries.length)forms.push({command:'choose',button:'Review selected signup',fields:[{name:'choice',type:'select',label:'Confirmed signup',options:[{value:'',label:'Choose a signup'},...page.entries.map((row,i)=>({value:row.value,label:`${i+1} · ${row.masked} · ${row.confirmedAt.slice(0,10)} UTC`}))]}]});
  if(page.before)forms.push(browse(page.before,'Older signups'));
  if(before!==undefined)forms.push(browse('latest','Newest signups'));
  return view(request,{title:'Verified waitlist',description:page.entries.length?'Choose by masked address and confirmation date. Review within five minutes to see the full address.':'No eligible signups on this page.',forms,links:[{href:path,label:'Return to invitations'}]});
}
function reviewed(request,list,source){
  const rows=list.map(row=>({title:row.email,detail:(source==='waitlist'?'Waitlist':'Import')+' · '+row.id}));
  const options=list.map(row=>({value:row.id,label:(source==='waitlist'?'Waitlist':'Import')+' · '+row.id}));
  if(!list.length)return view(request,{title:'No pending review',description:'No eligible references were recovered. No code has been created.',links:[{href:path,label:'Return to invitations'}]});
  const reference=options.length===1?hidden('id',options[0].value):select('Reviewed reference',options);
  const cancel=options.length===1?hidden('id',options[0].value):select('Review to cancel',options);
  return view(request,{title:'Check recipients',description:'Check the selected address and re-enter it before approving. This review has not issued or sent a code.',listHeading:'Reviewed recipients',rows,forms:[{command:'approve',button:'Create invitation code',fields:[reference,{name:'email',type:'email',label:'Matching verified email',maxlength:254}]},{command:'revoke',button:'Cancel review',fields:[cancel]}],links:[{href:path,label:'Return to invitations'}]});
}

export async function t4bsWaitlist(request,env,context){
  const url=new URL(request.url);
  if(url.origin!==origin||!isT4bsWaitlistPath(url.pathname)||url.search)return fail(404,'not-found');
  if(!['GET','HEAD','POST'].includes(request.method))return fail(405,'method-not-allowed');
  if(env.T4BS_WAITLIST_REVIEW_ENABLED!=='true'||env.T4BS_PLAY_ENABLED!=='true'||env.ALLOW_PREVIEW_HOST==='true')return fail(404,'not-found');
  const {tenant,store}=context;
  if(!store || tenant?.siteId!=='t4bs')return fail(503,'unavailable');
  if(url.pathname!==path)return t4bsBrandAsset(request,url);
  // Only the explicitly mapped primary owner's existing signed session can
  // select; a consumer session or delegated administrator cannot browse.
  const identity=await resolveExperiencePrincipal(request,tenant,{...context,ownerEnv:env,ownerSubject:env.GREENPUT_OWNER_ID});
  if(!identity?.owner||!store.canChooseWaitlist(tenant,identity))return fail(403,'forbidden');
  try{
    if(request.method!=='POST')return home(request,await store.list(tenant,identity));
    const data=await form(request);
    if(data.command==='browse'){
      const before=data.before==='latest'?undefined:Number(data.before);
      if(before!==undefined&&(!Number.isSafeInteger(before)||before<1||String(before)!==data.before))return fail(400,'invalid-request');
      return choices(request,await store.waitlist(tenant,identity,before),before);
    }
    if(data.command==='choose')return reviewed(request,await store.reviewWaitlist(tenant,identity,data.choice),'waitlist');
    if(data.command==='review-import'){
      const emails=data.emails.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
      return reviewed(request,await store.review(tenant,identity,{emails},{includePending:true}),'import');
    }
    if(data.command==='approve'){
      const result=await store.approve(tenant,identity,data.id,data.email);
      return view(request,{title:'Invitation code created',description:'Copy this code now. No invitation has been sent and no membership has been granted.',code:result.token,links:[{href:path,label:'Return to invitations'}]});
    }
    await store.revoke(tenant,identity,data.id);
    return home(request,await store.list(tenant,identity),'Review or unused code cancelled. No invitation was sent.');
  }catch(error){
    if(error instanceof TenantRequestError&&error.status===409)return view(request,{title:'Review unavailable',description:'The signup, recipient or decision changed. Return to the invitations page and review again. No code was issued.',status:409,links:[{href:path,label:'Return to invitations'}]});
    return fail(error instanceof TenantRequestError?error.status:503,'unavailable');
  }
}
