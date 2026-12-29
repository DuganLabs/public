// Native reader surface under the existing verified account and explicit reader opt-in.
// Reuses the existing reviewed owner account authority; delivery management
// stays unavailable until a separately reviewed atomic withdrawal contract.
import { allowedOwners, htmlHeaders } from '@duganlabs/basenative';
import { bnEnrollment } from '@duganlabs/basenative/enrollment';
import { address, singleCookie } from './portal-session.js';
import { canAccessExperience, TENANT_EXPERIENCES } from './experiences.js';
import { createGovernance } from './governance.js';
import { readBoundedText } from './tenant-request.js';
import { readerEmail } from './reader-email.js';

const origin = 'https://account.greenput.com';
const cookie = '__Host-reader-form';
const publications = new Map([['boxsized','BoxSized'],['visitnorthwood','VisitNorthwood'],
  ['warrendugan','WarrenDugan'],['warrenmd','WarrenMD']]);
const privateHeaders = {'cache-control':'private, no-store, no-transform',
  'x-robots-tag':'noindex, nofollow, noarchive','referrer-policy':'same-origin'};
const check = (ok, status=403) => { if(!ok) throw Object.assign(new Error('reader-unavailable'),{status}); };
const tokenPattern = /^[a-f0-9]{32}$/;
const sha = async values => [...new Uint8Array(await crypto.subtle.digest('SHA-256',
  new TextEncoder().encode(JSON.stringify(values))))].map(b=>b.toString(16).padStart(2,'0')).join('');
const formStamp = (token, person) => sha([token,person.id,person.email,person.email_verified_at]);
const labelKey = value => String(value??'').normalize().trim().replace(/\s+/g,' ').toLowerCase();
const maxSaved = 40, perPage = 6;

function route(path) {
  const match = /^\/reader(?:\/([a-z]+)(\/directory)?(?:\/([1-9]\d{0,2}))?)?$/.exec(path);
  if(!match) return null;
  const [,site,collection,number] = match;
  if(site && !publications.has(site) && site!=='saved' && site!=='email') return null;
  if(collection && site!=='visitnorthwood' || number && (!site || site==='email')) return null;
  return {path,site,collection,number:Number(number??1),base:'/reader'+(site?'/'+site:'')+(collection??'')};
}

async function view(readers, email, person, location, token, command) {
  const {path,site,collection,number,base}=location;
  const choices=await readers.list();
  const saved=choices.filter(row=>row.kind==='save');
  const follows=choices.filter(row=>row.kind==='follow');
  const links=[{href:'/reader',label:'Reading list'},{href:'/reader/saved',label:`Saved (${saved.length})`}];
  const sidebar=[{title:'Publications',rows:[...publications].map(([key,title])=>({title,
    detail:follows.some(row=>row.site===key)?'Following':'',href:'/reader/'+key}))},
    {title:'Email subscriptions',description:'Email and reading choices are separate. Use an existing unsubscribe link to manage email.',
      rows:[{title:'Email status',href:'/reader/email'}]}];
  const actions=new Map();
  async function form(action,label,button) {
    const selector=await sha([token,person.id,person.email_verified_at,path,action]);
    actions.set(selector,action);
    return {action:path,label,button,buttonLabel:label,command:selector,variant:action.remove?'ghost':undefined};
  }
  const sections=[];
  const projection=publications.has(site)?await readers.browse(site):null;
  if(site==='email') {
    let subscriptions;
    try { subscriptions=await email?.list(); } catch { subscriptions=undefined; }
    if(!subscriptions) sections.push({title:'Email subscriptions',description:'Verified email status and account withdrawal are unavailable. An existing unsubscribe link remains independent of following or saving.'});
    else {
      sections.push({title:'Email subscriptions',description:'Stop email for a single publication. This leaves follows, saved links and other subscriptions unchanged.'});
      const labels={confirmed:'Email signup confirmed',pending:'Email confirmation pending',unsubscribed:'Unsubscribed',blocked:'Delivery blocked',unknown:'Email status unavailable'};
      for(const [key,title] of publications) {
        const row=subscriptions.find(item=>item.siteId===key);
        sections.push({title,description:row?labels[row.status]:'No signup on file',forms:row?.revision?
          [await form({withdraw:true,siteId:key,revision:row.revision},'Stop '+title+' email','Stop email')]:[]});
      }
    }
  } else if(!site) {
    sections.push({title:'Reading list',description:'Follow publications to see their latest public reading. Following does not subscribe you to email.'});
    for(const row of follows) {
      const published=await readers.browse(row.site);
      sections.push({title:publications.get(row.site),description:published?'':'Publication unavailable. Your follow is retained.',
        rows:(published?.records??[]).slice(0,3).map((item,index,all)=>({title:all.some(other=>other!==item&&labelKey(other.title)===labelKey(item.title))?
          [item.title,item.eventDetail??item.place??item.summary,'Item '+(index+1)].join(' · '):item.title,detail:item.eventDetail??item.place??item.summary,href:item.href})),
        forms:[await form({remove:true,id:row.id,fromSaved:true},'Unfollow '+publications.get(row.site),'Unfollow')]});
    }
  } else {
    const isSaved=site==='saved';
    const items=isSaved?saved:projection?(collection?projection.directory:projection.records):[];
    const title=isSaved?'Saved links':publications.get(site)+(collection?' directory':'');
    const offset=(number-1)*perPage;
    if(collection&&!items.length||number>1&&offset>=items.length) {
      return {links,sidebar,sections:[{title:'Page unavailable',description:'Return to the current publication list before making a decision.',
        rows:[{title:'Open '+title,href:collection&&!items.length?'/reader/'+site:base}]}],unavailable:true};
    }
    const top={title,description:isSaved?'Removing a saved choice leaves follows and email unchanged.':projection?'Choose items from the current published revision.':'Publication unavailable.',rows:[],forms:[]};
    if(!isSaved&&!collection) {
      const follow=follows.find(row=>row.site===site);
      if(follow) top.forms.push(await form({remove:true,id:follow.id,fromSaved:true},'Unfollow '+title,'Unfollow'));
      else if(projection) top.forms.push(await form({site,kind:'follow',version:projection.version},'Follow '+title,'Follow'));
      if(projection?.directory.length) top.rows.push({title:'Browse directory',href:'/reader/'+site+'/directory'});
    }
    if(collection) top.rows.push({title:'Back to VisitNorthwood',href:'/reader/visitnorthwood'});
    sections.push(top);
    if(saved.length>=maxSaved) sections.push({title:'Saved list is full',description:'Remove a link before saving another.'});
    const visible=items.slice(offset,offset+perPage);
    for(const [index,item] of visible.entries()) {
      const key=isSaved?item.site:site;
      const name=item.title??'Article unavailable';
      const repeats=visible.filter(other=>labelKey(other.title)===labelKey(item.title));
      // Include only currently public branch details/path. A withheld record
      // has an opaque choice ID used server-side and never exposes its slug.
      const qualifier=repeats.length>1?[item.eventDetail??item.place??item.summary??publications.get(key),
        'Item '+(offset+index+1)].filter(Boolean).join(' · '):item.eventDetail??item.place??'';
      const label=[name,qualifier].filter(Boolean).join(' · ');
      const existing=isSaved?item:saved.find(row=>row.site===site&&row.slug===item.slug);
      const forms=[];
      if(existing) forms.push(await form({remove:true,id:existing.id,...(isSaved?{fromSaved:true}:{version:projection.version})},'Remove from saved · '+label,'Remove from saved'));
      else if(!isSaved&&saved.length<maxSaved) forms.push(await form({site,kind:'save',slug:item.slug,version:projection.version},'Save · '+label,'Save'));
      sections.push({title:name,description:[item.summary??publications.get(key),qualifier].filter(Boolean).join(' · '),
        rows:item.href?[{title:'Read on '+publications.get(key)+' · '+label,href:item.href}]:[],forms});
    }
    if(number>1) links.push({href:number===2?base:base+'/'+(number-1),label:'Previous'});
    if(offset+perPage<items.length) links.push({href:base+'/'+(number+1),label:'Next'});
  }
  return {sections,links,sidebar,action:actions.get(command),returnTo:site==='saved'&&command&&number>1&&saved.length-1<=(number-1)*perPage
    ? (number===2?base:base+'/'+(number-1)):path};
}

export async function dormantReaderPage(request, env, {tenant,identity,manifest,nonce,resolveReaderPublication,lookupReaderSubject,readerTransport}) {
  const url=new URL(request.url);
  const location=route(url.pathname);
  const render=(status,parts,csrf,error)=>new Response(bnEnrollment({manifest,nonce,brandHref:'/',path:url.pathname,
    title:'Reading list',context:'GreenPut account',...parts,csrf,error}),{status,headers:htmlHeaders(nonce,{extra:privateHeaders})});
  try {
    check(env.GREENPUT_READER_ENABLED==='true'&&env.GREENPUT_DSAR_MODE==='reviewed'&&env.GREENPUT_ACCOUNT_PERMISSIONS_ENABLED==='true'&&
      tenant===TENANT_EXPERIENCES.greenput&&tenant.registration==='owner-only'&&url.origin===origin&&location&&!url.search&&
      env.ALLOW_PREVIEW_HOST!=='true',404);
    check(identity?.owner===true&&identity.subject===env.GREENPUT_OWNER_ID&&canAccessExperience(tenant,url.hostname,identity));
    check(env.GREENPUT_DB?.prepare&&env.GREENPUT_DB!==env.DB&&typeof resolveReaderPublication==='function',503);
    check(request.method==='GET'||request.method==='POST',405);
    const person=await env.GREENPUT_DB.prepare('SELECT id,email,email_verified_at FROM consumer_accounts WHERE id=?').bind(identity.subject).first();
    check(person&&address(person.email)&&address(person.email)===address(allowedOwners(env)[0])&&Number.isFinite(Date.parse(person.email_verified_at)));
    const readers=createGovernance({db:env.GREENPUT_DB,resolveReaderPublication}).account({consumerId:person.id,verifiedIdentity:person}).readers;
    check(readers);
    let token,command;
    if(request.method==='POST') {
      check(request.headers.get('origin')===origin);
      check(request.headers.get('content-type')?.split(';')[0].trim()==='application/x-www-form-urlencoded',415);
      const form=new URLSearchParams(await readBoundedText(request,512));
      check(form.size===2&&form.getAll('csrf').length===1&&form.getAll('command').length===1,400);
      token=form.get('csrf');command=form.get('command');
      check(tokenPattern.test(token??'')&&/^[a-f0-9]{64}$/.test(command??'')&&singleCookie(request,cookie)===await formStamp(token,person));
    } else token=crypto.randomUUID().replaceAll('-','');
    const email=env.GREENPUT_READER_EMAIL_ENABLED==='true'&&typeof lookupReaderSubject==='function'&&typeof readerTransport==='function'?readerEmail({db:env.GREENPUT_DB,person,lookup:lookupReaderSubject,transport:readerTransport}):null;
    const parts=await view(readers,email,person,location,token,command);
    check(await env.GREENPUT_DB.prepare('SELECT 1 FROM consumer_accounts WHERE id=? AND email=? AND email_verified_at=?').bind(person.id,person.email,person.email_verified_at).first());
    if(parts.unavailable||command&&!parts.action) return render(command?409:404,{...parts,sections:parts.unavailable?parts.sections:[{title:'Review the current list',description:'No change was saved. Open the current page again.',rows:[{title:'Review current page',href:location.path}]}]},token);
    if(command) {
      if(parts.action.withdraw) {
        try {
          await email.withdraw(parts.action.siteId,parts.action.revision);
        } catch (error) {
          if(error?.status===400||error?.status===403) throw error;
          // Leads can commit before the reply is lost or the account link changes.
          return render(error?.status===409?409:503,{sections:[{
            title:'Check email status',description:'We could not confirm the withdrawal. Check the current email status before trying again.',
            rows:[{title:'Open email status',href:location.path}],
          }]},undefined);
        }
      } else if(parts.action.remove) await readers.remove(parts.action);else await readers.add(parts.action);
      return new Response(null,{status:303,headers:{...privateHeaders,location:parts.returnTo,
        'set-cookie':cookie+'=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0'}});
    }
    const response=render(200,parts,token);
    response.headers.set('set-cookie',cookie+'='+await formStamp(token,person)+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=900');
    return response;
  } catch(err) {
    const status=[400,403,404,405,409,413,415,503].includes(err.status)?err.status:503;
    return status===409?render(409,{sections:[{title:'Review current choices',description:'Your change was not applied.',rows:[{title:'Open current list',href:location.path}]}]},undefined):Response.json({error:'reader-unavailable'},{status,headers:privateHeaders});
  }
}
