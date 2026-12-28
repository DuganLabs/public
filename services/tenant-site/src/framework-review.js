// The existing mapped primary admin owner gate calls these read-only views.
// Facts derive from committed framework source, not the current npm registry,
// deployments, live provider state, or writable project/changeset tools.
import { html, bnGroupedList, htmlHeaders, baseSecurityHeaders } from '@duganlabs/basenative';
import { evidencePage, bnWorkspaceSection as section } from '@duganlabs/basenative/evidence';
import { TENANT_EXPERIENCES } from '@duganlabs/greenput/experiences';
import release from '../../../libs/basenative/src/framework-release.generated.json' with {type:'json'};
import factories from '../../../libs/basenative/src/framework-factories.generated.json' with {type:'json'};
import { componentExample } from '../../../libs/basenative/src/component-examples.js';

const origin='https://admin.basenative.com';
const originOnly={ 'cache-control':'private, no-store, no-transform','x-robots-tag':'noindex, nofollow, noarchive','referrer-policy':'no-referrer' };
const pathFor=slug=>'/framework-components?factory='+encodeURIComponent(slug);
const rootLinks=[{label:'Administration',href:'/'},{label:'Projects',href:'/projects'}];
const group=(items, label)=>bnGroupedList({items,inset:false,ariaLabel:label});
const empty=(status,extra={})=>new Response(null,{status,headers:{...baseSecurityHeaders(),...originOnly,...extra}});
export function frameworkConfigured(env,tenant) {
  return env.GREENPUT_ENGINEERING_ENABLED==='true' && tenant===TENANT_EXPERIENCES.basenative
    && tenant.capabilities.includes('releases')&&tenant.capabilities.includes('catalog');
}
function releaseView() {
  const versions=[...new Set(release.packages.map(p=>p.version))].sort();
  const fixed=release.changesets.fixed;
  const known=new Set(release.packages.map(p=>p.name));
  const unmatched=fixed.flat().filter(name=>!known.has(name));
  const packages=release.packages.map(p=>({title:p.name,detail:[p.version,p.private?'Private manifest':'Not marked private in local manifest',
    p.fixedGroup?'Fixed group '+p.fixedGroup:'Not in a fixed group',p.changelog?'Changelog exists':'Changelog not recorded'].join(' · ')}));
  return {
    title:'Framework release readiness',context:'Repository evidence · Read only',
    links:[...rootLinks,{label:'Component review',href:'/framework-components'}],
    content:html`
      ${section('Local release evidence',html`
        <p>These are the package manifests, changeset configuration and roadmap shipped with this reviewed source bundle. They do not establish a published version, successful release or deployed host.</p>
        ${group([{title:'Package manifests',detail:release.packages.length+' local packages'},{title:'Local versions',detail:versions.join(', ')},
          {title:'Registry status',detail:'Not checked'},{title:'Deployment status',detail:'Not checked'}],'Local release evidence')}`)}
      ${section('Package manifests',group(packages,'Package manifests'))}
      ${section('Changesets',html`
        ${group([{title:'Authored release access',detail:release.changesets.access},{title:'Base branch',detail:release.changesets.baseBranch},
          {title:'Fixed release groups',detail:fixed.length+' groups / '+fixed.flat().length+' package entries'},
          {title:'Unmatched configured packages',detail:unmatched.length?unmatched.join(', '):'None in this source'},
          {title:'Pending local changeset files',detail:String(release.changesets.pending.length)}],'Changesets')}
        ${release.changesets.pending.length?group(release.changesets.pending.map(name=>({title:name})),'Pending files'):html`<p>No pending changeset files are present in this source. This is not approval to release.</p>`}
      `)}
      ${section('Authored roadmap',html`<p>These are the roadmap document’s own markings, not independently verified delivery.</p>
        ${group(release.roadmap.map(row=>({title:row.title,detail:(row.markedComplete?'Marked complete':'Not marked complete')+' · '+row.items.filter(i=>i.markedComplete).length+' of '+row.items.length+' items marked complete'})),'Roadmap milestones')}
      `)}
    `,
  };
}
function proposal(item) {
  return item.slug==='app-shell'
    ? 'Review the named main focus target against published 3.3.1: the local workspace adds a focusable main target, while the installed package omits that tabindex. Keep the compatibility note and independent release decision visible.'
    : 'No specific reviewed difference is recorded for this factory in this snapshot. Compare its source, runnable example and installed package before making a maintenance decision.';
}
function componentView(item,env) {
  const links=[...rootLinks,{label:'Framework releases',href:'/releases'}];
  if(!item)return {title:'Component parity review',context:'Repository evidence · Read only',links,
    content:html`${section('Review local component source',html`
      <p>${factories.length} documented factories are projected from the local registry and declarations. This is not a live registry or published parity certification.</p>
      ${group(factories.map(record=>({title:record.title,href:pathFor(record.slug),detail:record.group+' · <'+record.root+'> · '+record.inputs.length+' documented inputs'})),'Component factories')}
    `)}`};
  return {title:item.title+' review',context:'Component parity · Read only',
    links:[{label:'Component review',href:'/framework-components'},...links,
      ...(env.GREENPUT_DOCS_ENABLED==='true'?[{label:'Configured public reference',href:'https://docs.basenative.com/components/'+item.slug}]:[])],
    content:html`
      ${section('Local source evidence',html`<p>${item.summary}</p>
        ${group([{title:'Package import',detail:'@basenative/components/'+item.slug},
          {title:'Registered root',detail:'<'+item.root+'>'},{title:'Variants',detail:item.variants.join(', ')},
          {title:'Factory source',detail:'packages/components/src/'+item.slug+'/index.js'},
          {title:'Type declaration',detail:'packages/components/types/'+item.slug+'.d.ts'},
          {title:'Current registry and deployment',detail:'Not checked'}],'Local component evidence')}`)}
      ${section('Declared inputs',group(item.inputs.map(input=>({title:input.name,detail:input.type+(input.optional?' · Optional':' · Required')})),'Declared inputs'))}
      ${section('Runnable example',html`<p>Copy the documented module into the framework example consumer. It is not executed by this Worker.</p>
        <p><code>${componentExample(item).split('\n').map((line,i)=>html`${i?html`<br>`:''}${line}`)}</code></p>`)}
      ${section('Maintenance review',html`<p>${proposal(item)}</p><p>Review only. No proposal has been written to a board, changeset or release.</p>`)}
    `};
}
export function frameworkReviewPage(request,env,{tenant,principal,brand,nonce}) {
  const url=new URL(request.url);
  if(url.origin!==origin||!frameworkConfigured(env,tenant))return empty(404);
  if(!principal?.owner||principal.subject!==env.GREENPUT_OWNER_ID)return empty(403);
  if(!['GET','HEAD'].includes(request.method))return empty(405,{allow:'GET, HEAD'});
  let view;
  if(url.pathname==='/releases'&&!url.search)view=releaseView();
  else if(url.pathname==='/framework-components'){
    const key=url.searchParams.get('factory');
    if(url.search&&(url.searchParams.size!==1||!key||url.searchParams.getAll('factory').length!==1))return empty(404);
    const item=key?factories.find(record=>record.slug===key):null;
    if(key&&!item)return empty(404);
    view=componentView(item,env);
  }else return empty(404);
  return new Response(request.method==='HEAD'?null:evidencePage(brand,{...view,nonce,path:url.pathname+url.search}),
    {headers:htmlHeaders(nonce,{allowFonts:true,extra:originOnly})});
}
