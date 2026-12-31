// Private, read-only portfolio projection. The parent has verified the exact
// origin, primary owner role and session. No requests to GitHub from this UI.
import { htmlHeaders } from '@duganlabs/basenative/headers';
import { projectBoardPage } from '@duganlabs/basenative/project-board';
import { reviewFindings, targetReceipts } from './findings.js';

const root = '/pm/ei';
const github = 'https://github.com/DuganLabs/public/';
const layers = {template:'Page templates',layout:'Layouts',composite:'Composites',primitive:'Primitives',token:'Tokens'};
const row = (title,detail,href)=>({title,detail,href});
const group = (title,items,empty='No evidence available')=>({title,items,empty});
const rate = (n,d)=>d ? (100*n/d).toFixed(1)+'% ('+n+'/'+d+')' : 'Unknown';
const metrics = m => rate(m.reused,m.used)+' reused · '+rate(m.canonical,m.calls)+' canonical';
const short = id => id.slice(0,8);
const run = id => github+'actions/runs/'+id;
const label = id => id.split(':').at(-1);
const seconds = n => n==null?'Unknown':Math.floor(n/60)+'m '+n%60+'s';
const view = (title,groups,sidebarGroups=[])=>({title,state:{readOnly:true,groups,sidebarGroups}});

export function deliveryView(events,revision) {
  const publication = events.find(e=>Object.keys(e.content??{}).length);
  const deployments = new Map();
  for (const e of events) for (const item of e.items) {
    if (item.status==='verified' && item.deployment) deployments.set(item.name+'/'+item.deployment,item);
  }
  const verified = [...deployments.values()];
  const lead = verified.map(i=>i.leadSeconds).filter(Number.isFinite).sort((a,b)=>a-b);
  const middle = Math.floor(lead.length/2);
  const median = lead.length?Math.round((lead[middle]+lead[lead.length-1-middle])/2):null;
  const times = events.map(e=>e.recordedAt.slice(0,10));
  const days = times.length ? 1+(Date.parse(times[0])-Date.parse(times.at(-1)))/86400000 : null;
  return view('Delivery',[
    group('Production receipts',events.flatMap(e=>e.items.map(i=>row(i.name+' · '+i.status,
      [short(e.source),e.recordedAt,'build '+e.build,'promotion '+e.promotion+' / '+e.attempt,
        i.deployment && 'deployment '+i.deployment,i.version && 'version '+i.version,
        i.status==='verified' && 'commit to verification '+seconds(i.leadSeconds),
        'repeat builds '+(e.repeatBuilds??'unknown'),'repeat job names '+(e.repeatJobs??'unknown'),
        e.recovered && 'recovered from the release archive · content revision unknown',
        e.warm && 'synthetic warm picker '+e.warm,
        i.synthetic && i.synthetic.journeys+' synthetic journeys · '+i.synthetic.screenshots+' screenshots',
      ].filter(Boolean).join(' · '),run(e.promotion))))),
  ],[
    group('Observed window',[
      row(events.length+' latest promotion receipts',days?times.at(-1)+' to '+times[0]+' UTC · partial coverage':'Unknown'),
      row('Verified deployments',days?verified.length+' distinct · '+(verified.length/days).toFixed(2)+' per observed calendar day':'Unknown'),
      row('Median change lead time',seconds(median)+' · '+lead.length+' matched'),
      row('Change failures, recovery and rework','Unknown · incident and corrective-release links unavailable. A hold is not a failed deployment.'),
    ]),
    group('Last observed publication pointers',Object.entries(publication?.content??{}).map(([slug,version])=>
      row(slug,'Revision '+version+' · '+publication.recordedAt,root+'?site='+slug+(revision?'&revision='+revision:'')))),
    group('Quality evidence',[
      row('Responsive journeys','Synthetic evidence requires a matching compiled Worker digest. Physical iOS remains unknown.'),
      row('Completion and performance','Production task and interaction timings unknown. No visitor data collected.'),
    ]),
  ]);
}

function project(s,q,history,events,live) {
  const {domains,summary,definitions,presentation:p}=s;
  const rev = q.get('revision');
  const link = args => root+'?'+new URLSearchParams({...rev && {revision:rev},...args});
  const source = path => github+'blob/'+s.source+'/'+path;
  const site = domains.find(d=>d.slug===q.get('site'));
  const layer = q.get('layer');
  const issue = q.get('issue');
  const tab = q.get('view');
  const stat = site?summary.byDomain[site.slug].layers:summary.totals;
  const usage = Object.keys(layers).map(k=>row(layers[k],metrics(stat[k])+' · '+stat[k].covered+' views',
    link({layer:k,...site && {site:site.slug}})));
  const issues = reviewFindings(s,events).filter(r=>!site || r.product===site.slug);
  const list = group('Regression history',issues.map(r=>row(r.component+' · '+r.route,
    r.disposition+' · '+r.impact,link({issue:r.id,revision:s.source}))));
  if (tab==='delivery') return deliveryView(events,rev);
  if (tab==='history') return view('Source history',[group('Retained revisions',history.map(h=>
    row(short(h.source)+' · '+h.committed_at,(h.average?.toFixed(2)??'Unknown')+' layouts per measured domain · '+rate(h.custom,h.total)+' outside BaseNative',
      root+'?revision='+h.source)))]);
  if (tab==='regressions') return view('Regression history',[list],[group('Review queue',[
    ...Array.from(new Set(issues.map(r=>r.disposition)),kind=>row(kind,String(issues.filter(r=>r.disposition===kind).length))),
    row(p.duplicateGroups+' matching presentation groups','Duplicate source patterns require design review before consolidation.',link({view:'code',revision:s.source})),
    row('Inspect delivery attempts','Only this revision · '+short(s.source),link({view:'delivery',revision:s.source})),
  ]),group('Evidence',[
    row(issues.length+' distinct signatures','Related PRs and repeated reports stay together.'),
    row('Confirmed returns after a fix','Unknown until a new failure follows a verified fix.'),
    row('Warm cache','Check the picker evidence separately from physical iOS.'),
  ])]);
  if (issue) {
    const r=issues.find(r=>r.id===issue);
    if (!r) return null;
    const proof=r.serving;
    const trace=s.picker.signature===r.id?s.picker:null;
    return view(r.component,[
      group('Review',[
        row(r.disposition,r.reason),
        row('Next check',r.prevention,r.testPresent?source(r.test):undefined),
        ...(r.card?[row('Related PM task',r.card,github+'blob/main/apps/'+r.card.split('/')[0]+'/pm/cards/'+r.card.split('/')[1]+'.md')]:[]),
        row('Source '+short(s.source),r.id+' · '+r.release,link({view:'delivery',revision:s.source})),
      ]),
      group(r.route,[row(r.impact,r.reproduce),row(r.status,r.cause)]),
      ...(trace?[group('Implementation path',[
        row(trace.route,trace.field,source(trace.field)),row('Platform assets',trace.bundle,source(trace.bundle)),
        row('BaseNative picker',trace.implementation,source(trace.implementation)),row('Browser regression',trace.test,source(trace.test)),
      ])]:[]),
    ],[
      group('Serving evidence',proof?[row(proof.target+' · '+short(proof.source),proof.verifiedAt+' · '+seconds(Math.round((Date.parse(proof.verifiedAt)-Date.parse(proof.committedAt))/1000))+' · '+proof.deployment,run(proof.promotion))]:[],'Unknown'),
      group('Related changes',r.changes.map(c=>row('#'+c.pr,c.commit,github+'pull/'+c.pr))),
    ]);
  }
  if (tab==='code') return view('Presentation code',[
    group('Largest sources outside BaseNative',p.candidates.map(c=>row(c.loc+' lines · '+c.owner,c.ref,source(c.ref)))),
    group('Matching blocks',p.duplicates.flatMap((g,i)=>g.map(c=>row('Group '+(i+1)+' · '+c.lines+' lines',c.ref,source(c.ref))))),
  ],[group('Measured scope',[
    row(rate(p.totals.bespoke,p.totals.bespoke+p.totals.shared)+' outside BaseNative','Identified presentation lines, counted once per path. Domain-specific design may be intentional.'),
    row(p.duplicateGroups+' duplicate groups','Exact runs in separate paths. Review before consolidating.'),
    row(p.scanned+' files scanned',p.excludedFiles+' excluded files · '+p.totals.unknown+' ambiguous lines · '+p.totals.excluded+' other lines'),
  ])]);
  if (q.has('site') && !site) return null;
  const scope = site?[site]:domains;
  const pages = scope.flatMap(d=>d.pages);
  const used = page=>({...page.calls,...s.sheets[page.sheet]?.counts});
  if (layer) {
    if (!Object.hasOwn(layers,layer)) return null;
    const ids=Object.keys(definitions).filter(id=>id.startsWith(layer+':'));
    const counts = new Map();
    for (const page of pages) for (const [id,n] of Object.entries(used(page))) counts.set(id,(counts.get(id)??0)+n);
    const offset=Number(q.get('offset')??0);
    if (!Number.isSafeInteger(offset) || offset<0 || offset>ids.length) return null;
    const sorted=ids.filter(id=>!site||counts.has(id)).sort((a,b)=>(counts.get(b)??0)-(counts.get(a)??0));
    const base={layer,...site&&{site:site.slug}};
    const m=stat[layer];
    return view(layers[layer]+(site?' · '+site.domain:''),[
      group('Definitions by usage',sorted.slice(offset,offset+24).map(id=>row(label(id),
        definitions[id].owner+' · '+(counts.has(id)?counts.get(id)+' uses':'unobserved'),link({definition:id})))),
      ...(sorted.length>24?[group('Browse definitions',Array.from({length:Math.ceil(sorted.length/24)},(_,i)=>
        row('Page '+(i+1),i*24===offset?'Current':'',link({...base,offset:i*24}))))]:[]),
    ],[group('Coverage',[
      row('Used by at least two domains',rate(m.reused,m.used)),row('Canonical implementations',rate(m.canonical,m.calls)),
      row('Views with identified usage',rate(m.covered,pages.length)),row('Unobserved in portfolio',String(summary.totals[layer].unobserved??0)),
      ...(layer==='token'?[row('Delivered CSS references','Includes inactive rules. DTCG and site definitions have separate identities.'),
        row('Unresolved references',String(scope.reduce((n,d)=>n+summary.byDomain[d.slug].unresolved,0)))]:[]),
    ])]);
  }
  if (q.has('definition')) {
    const id=q.get('definition');
    if (!Object.hasOwn(definitions,id)) return null;
    const def=definitions[id];
    return view(label(id),[
      group('Observed consumers',scope.flatMap(d=>d.pages.filter(page=>used(page)[id]).map(page=>
        row(page.id,used(page)[id]+' uses',link({site:d.slug,route:page.id}))))),
    ],[group('Definition',[row(def.owner,def.source,source(def.source))]),
      group('Token references',s.references.filter(([from])=>from===id).map(([,to,ref])=>row(label(to),ref,source(ref))))]);
  }
  if (site) {
    const {slug,domain,hosts,mount}=site;
    if (q.has('route')) {
      const page=site.pages.find(p=>p.id===q.get('route'));
      if (!page) return null;
      const receipts=targetReceipts(events,s.source,page.target);
      return view(page.id,[
        group('Composition',(page.edges??[]).map(([from,to,relation])=>row(label(to),label(from)+' · '+relation,link({definition:to})))),
        group('Token references',s.references.filter(([from])=>page.calls?.[from]).map(([from,to])=>
          row(label(to),label(from)+' · '+to,link({definition:to}))),'No direct selector references measured'),
        group('Rendered variants',Object.entries(page.variants??{}).map(([key,n])=>row(key,n+' elements'))),
      ],[group('Origins',[
        row(domain,'Return to domain',link({site:slug})),
        row('Renderer',page.renderer??'Unknown',page.renderer?source(page.renderer):undefined),
        row('Assets',page.assets?.join(' · ')||'Unknown'),row('Seed manifest',site.content,source(site.content)),
      ]),group('Production evidence',[
        row('Source '+short(s.source),'Deployment observations only. The rendered route and current published content need independent checks.',link({view:'delivery',revision:s.source})),
        ...receipts.map(({item,event})=>row(item.name+' · '+item.status,
          [event.recordedAt,item.deployment,item.version].filter(Boolean).join(' · '),run(event.promotion))),
        ...(!receipts.length?[row(page.target??'Unknown target','No matching receipt for this source')]:[]),
      ])]);
    }
    const current=live.find(l=>l.slug===slug);
    return view(domain,[
      group('Source views',site.pages.map(page=>row(page.id,Object.keys(page.calls??{}).filter(k=>/^(template|layout):/.test(k)).map(label).join(' · ')||'Unknown',link({site:slug,route:page.id})))),
      group('Declared hosts',hosts.map(h=>row(h.hostname,[h.publication,h.roles.join(', ')||h.access,h.catalog?'seeded':'outside seed',...h.patterns].join(' · ')))),
      ...(mount?[group('Proposed mount',[row(mount.from+' → '+mount.to,'Future access · '+(mount.roles.join(', ')||mount.access||'unknown')+' · hosting unverified',source(mount.source))])]:[]),
      group('Additional route patterns',site.patterns.map(r=>row(r.pattern,r.kind+' · source only',source(r.source)))),
    ],[group('Current configuration',[row('D1 publication',current?(current.coming_soon?'Coming soon':'Published')+' · revision '+current.version+' · '+current.active+' active host records':'Unknown'),
      row('Direct presentation',p.owners[slug]?p.owners[slug].bespoke+' identified lines outside BaseNative':'Unknown')]),
      group('Reuse',usage),list]);
  }
  const rendered=Object.values(summary.byDomain).reduce((n,d)=>n+d.rendered,0);
  return view('Experience Intelligence',[
    group('Portfolio',[
      row((summary.average?.toFixed(2)??'Unknown')+' layouts per domain',summary.layoutSum+' domain-layout pairs · '+summary.known+'/'+domains.length+' domains measured',link({layer:'layout'})),
      row(rate(p.totals.bespoke,p.totals.bespoke+p.totals.shared)+' outside BaseNative','Identified presentation lines · '+p.duplicateGroups+' matching source groups',link({view:'code'})),
      row(issues.length+' regression signatures','Reports, related fixes and serving checks',link({view:'regressions'})),
    ]),
    group('Domains',domains.map(d=>{
      const m=summary.byDomain[d.slug].layers.layout;
      return row(d.domain,m.used?m.used+' layouts · '+rate(m.reused,m.used)+' reused':'Unknown',link({site:d.slug}));
    })),
  ],[group('Repository intelligence',usage),group('Measurement scope',[
    row(rendered+' local views','Seeded Workers and game templates. Reuse counts distinct domains. Canonical counts identifiable uses.'),
    row('Host inventory',domains.flatMap(d=>d.hosts).filter(h=>h.catalog).length+' seeded · '+domains.flatMap(d=>d.hosts).length+' declared · serving separate'),
    row('Package inventory',s.catalog.length+' factories · '+s.catalog.reduce((n,f)=>n+f.variants,0)+' registered variants · components '+(s.packages.find(pkg=>pkg.name==='@basenative/components')?.version??'unknown')+' · npm publication unknown'),
    row('Source '+short(s.source),s.committedAt+' · '+s.graph.projects+' Nx projects · schema '+s.schema,source('docs/architecture/experience-portfolio.md')),
  ])]);
}

export async function intelligence(request,db,brand,nonce,navigation) {
  const headers=htmlHeaders(nonce,{allowFonts:true,allowScript:true,extra:{
    'cache-control':'private, no-store, no-transform','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow, noarchive',
  }});
  if (!['GET','HEAD'].includes(request.method)) return new Response(null,{status:405,headers:{...headers,allow:'GET, HEAD'}});
  const query=new URL(request.url).searchParams;
  if ([...query.keys()].some(key=>!['revision','view','site','route','layer','issue','definition','offset'].includes(key) || query.getAll(key).length!==1) ||
      (query.has('revision') && !/^[0-9a-f]{40}$/.test(query.get('revision')))) return new Response(null,{status:404,headers});
  const links=[];
  const page=(v,status=200,context='Owner · Read only')=>new Response(request.method==='HEAD'?null:
    projectBoardPage(brand,{...v,nonce,links,context,navigation,path:root}),{headers,status});
  try {
    const revision=query.get('revision');
    const result=await (revision?db.prepare('SELECT snapshot FROM ei_source WHERE source=?').bind(revision):
      db.prepare('SELECT snapshot FROM ei_source ORDER BY committed_at DESC,source LIMIT 1')).first();
    if (!result && revision) return new Response(null,{status:404,headers});
    const tab=query.get('view');
    const s=result?JSON.parse(result.snapshot):null;
    const scope=tab==='delivery'?revision:s?.source;
    const readEvents=tab==='delivery'||tab==='regressions'||query.has('route')||query.has('issue');
    const events=readEvents?(await (scope?
      db.prepare('SELECT payload FROM ei_receipt WHERE source=? ORDER BY recorded_at DESC,event_id LIMIT 50').bind(scope):
      db.prepare('SELECT payload FROM ei_receipt ORDER BY recorded_at DESC,event_id LIMIT 50')).all())
      .results.map(r=>JSON.parse(r.payload)).filter(e=>!scope||e.source===scope):[];
    const history=tab==='history'?(await db.prepare("SELECT source,committed_at,json_extract(snapshot,'$.summary.average') average,json_extract(snapshot,'$.presentation.totals.bespoke') custom,json_extract(snapshot,'$.presentation.totals.shared')+json_extract(snapshot,'$.presentation.totals.bespoke') total FROM ei_source ORDER BY committed_at DESC,source LIMIT 30").all()).results:[];
    const live=query.has('site')?(await db.prepare("SELECT t.slug,t.coming_soon,c.version,(SELECT count(*) FROM tenant_hostnames h WHERE h.tenant_id=t.id AND h.ssl_status='active') active FROM tenants t JOIN tenant_site_configs c ON c.tenant_id=t.id AND c.status='published' WHERE t.slug=?").bind(query.get('site')).all()).results:[];
    if (query.size) links.push({label:'Overview',href:root+(revision?'?revision='+revision:'')});
    if (tab!=='history') links.push({label:'History',href:root+'?view=history'});
    if (tab!=='delivery') links.push({label:'Delivery',href:root+'?view=delivery'+(revision?'&revision='+revision:'')});
    else if (revision) links.push({label:'All deliveries',href:root+'?view=delivery'});
    if (!result) return page(tab==='delivery'?deliveryView(events):view('Experience Intelligence',[group('Source coverage',[],'Awaiting the first approved snapshot. Metrics are unknown.')]));
    const output=project(s,query,history,events,live);
    return output?page(output,200,'Read only · '+short(s.source)):new Response(null,{status:404,headers});
  } catch {
    return page(view('Experience Intelligence',[group('Evidence unavailable',[],'No verified snapshot could be read. Return to PM Boards to view the boards.')]),503);
  }
}
