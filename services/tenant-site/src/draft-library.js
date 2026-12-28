import { articleHeld, articleProfiles, editorialRecord } from '@duganlabs/greenput/editorial-collections';
import { PublicationError } from '@duganlabs/greenput/publishing';

const size = 8;
const pageNumber = /^[1-9]\d{0,4}$/;
const groups = { author:'authors', category:'categories' };

export function draftEntries(manifest, profileKind, now=Date.now()) {
  if(profileKind) return articleProfiles(manifest)[groups[profileKind]].map(row=>({...row,detail:'/'+groups[profileKind]+'/'+row.slug}));
  return manifest.pages.filter(page=>page.sections[0]?.type==='article').map(page=>{
    const record=editorialRecord(page,manifest.siteId,{inspect:true,manifest,now});
    const held=articleHeld(page), scheduled=!held && !!record && Date.parse(page.meta.releaseAt)>now;
    const withheld=!held && !record;
    const listing=page.meta.noindex?'unlisted':'listed';
    return {slug:page.path.slice('/articles/'.length),title:page.sections[0].props.title,held,scheduled,withheld,listing,
      collection:page.sections[0].props.collection,detail:[held?'On hold':withheld?'Needs review':scheduled?'Scheduled '+page.meta.releaseAt:'On publication',listing==='unlisted'?'Unlisted':'',page.path].filter(Boolean).join(' - ')};
  });
}
function filters(profileKind, collections) {
  return [{value:'all',label:'All '+(groups[profileKind]??'articles'),matches:()=>true},...profileKind?[]:[
    {value:'held',label:'On hold',matches:r=>r.held},
    {value:'scheduled',label:'Scheduled',matches:r=>r.scheduled},
    {value:'withheld',label:'Needs review',matches:r=>r.withheld},
    {value:'unlisted',label:'Unlisted',matches:r=>r.listing==='unlisted'},
    ...collections.map(c=>({value:c.value,label:c.title,matches:r=>r.collection===c.value})),
  ]];
}
export function libraryView(state,profileKind,choices,params,action,{retry=false}={}) {
  const entries=draftEntries(state.manifest,profileKind).reverse();
  const options=filters(profileKind,choices);
  const choice=options.find(c=>c.value===(params.get('list')??'all'));
  const page=params.get('page')??'1';
  const href=(list,n)=>action+'?list='+list+'&page='+n+'&draft='+state.generation;
  const home=href('all',1);
  const editing=params.get('edit');
  const error=(status,message)=>({status,error:message,home});
  if(!choice || !pageNumber.test(page) || [...params.keys()].some(k=>!['list','page','draft','edit','result'].includes(k)||params.getAll(k).length!==1)
      || !params.has('list')&&(params.has('page')||params.has('draft'))) return error(400,'Choose a valid draft list and page.');
  if(params.has('draft') && params.get('draft')!==String(state.generation)) return error(409,'The site has changed. Open the latest draft before continuing.');
  const matching=entries.filter(choice.matches), last=Math.max(1,Math.ceil(matching.length/size));
  const number=retry?Math.min(last,Number(page)):Number(page);
  if(number>last) return error(404,'This draft page is unavailable.');
  const start=(number-1)*size, shown=matching.slice(start,start+size);
  if(params.has('list')&&editing&&!(retry?entries:shown).some(r=>r.slug===editing)) return error(404,'This entry is unavailable on the selected page.');
  return {home,current:href(choice.value,number),returnList:params.has('list')&&editing?choice.value+'.'+number:null,
    browsing:params.has('list')&&!editing,entries:entries.slice(0,size),total:entries.length,
    count:matching.length,start:start+1,number,last,label:choice.label,
    rows:shown.map(r=>({...r,href:href(choice.value,number)+'&edit='+encodeURIComponent(r.slug)})),
    filters:options.map(c=>({label:c.label,count:entries.filter(c.matches).length,current:c===choice,href:href(c.value,1)})),
    previous:number>1?href(choice.value,number-1)+'#entries':null,next:number<last?href(choice.value,number+1)+'#entries':null};
}
export function draftReturn(value,profileKind,choices,slug,state,generation) {
  const [list,page,...extra]=value.split('.');
  if(extra.length||!pageNumber.test(page)||!filters(profileKind,choices).some(c=>c.value===list)) throw new PublicationError('Invalid draft list.',400);
  if(!state.manifest || generation!==state.generation) throw new PublicationError('The site has changed.',409);
  const view=libraryView(state,profileKind,choices,new URLSearchParams({list,page,edit:slug}), '');
  if(view.status) throw new PublicationError('Open the latest list before editing this entry.',409);
  return {list,page};
}
