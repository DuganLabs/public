import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { createHash } from 'node:crypto';
import { regressionCorpus } from './regressions.mjs';
import { summarize } from './summary.mjs';
import { presentation } from './presentation.mjs';

const git = (...args) => execFileSync('git', args, {encoding:'utf8', maxBuffer: 8<<20}).trim();
const read = file => readFileSync(file,'utf8').replaceAll('\r\n','\n');
const files = git('ls-files','-z').split('\0').filter(Boolean);
const kit = 'libs/basenative/src/';
const pkg = 'apps/basenative-framework/workspace/packages/components/';
const store = 'apps/greenput-platform/workspace/apps/tenant-site/src/';
const game = 'apps/t4bs/private/src/bn/';
const builder = kit+'builder.js';
const ref = (file, needle) => {
  const n = read(file).split('\n').findIndex(line=>line.includes(needle));
  if (n < 0) throw Error('Missing EI definition in '+file+' for '+needle);
  return file+'#L'+(n+1);
};
const hash = value => createHash('sha256').update(value).digest('hex');

// This executable runs alone, before loading the Worker. Instrument the real
// synchronous factories only in this process. Never ship a visitor observer.
const definitions = {}, sheets = [], probes = [];
function define(id, source, owner='BaseNative') {
  if (Object.hasOwn(definitions,id)) throw Error('Duplicate EI ID '+id);
  definitions[id] = {source,owner};
  return id;
}
let calls, edges, parent;
function trace(id,render,args) {
  if (!calls) return render(...args);
  hit(id);
  const from = parent;
  edges.push([from,id]);
  parent = id;
  try { return render(...args); } finally { parent = from; }
}
function hit(id) {
  if (!definitions[id]) throw Error('Unknown definition '+id);
  if (calls) calls[id] = (calls[id] ?? 0)+1;
}

function instrument() {
  globalThis.__eiTrace = trace;
  return registerHooks({load(url,context,next) {
    const result = next(url,context);
    if (url.endsWith('/'+builder)) {
      const source = read(builder).replace('Object.freeze({ id, description, render })',
        "Object.freeze({ id, description, render(...args) { return globalThis.__eiTrace('composite:registry/'+id,render,args); } })");
      if (source === read(builder)) throw Error('Composite adapter changed');
      return {...result,source};
    }
    for (const file of ['components.js','accordion.js','appearance.js','render.js']) {
      if (!url.endsWith('/'+kit+file)) continue;
      const source = read(kit+file).replace(/export function (bn\w+|login)\(/g, (decl,name)=>{
        const layer = name==='login' ? 'template' : /^bn(Button|Field|Badge|SelectOption)$/.test(name) ? 'primitive' : 'composite';
        const id = define(layer+':kit/'+name,ref(kit+file,decl));
        return 'export function '+name+'(...args){return globalThis.__eiTrace("'+id+'",original_'+name+',args)}\nfunction original_'+name+'(';
      });
      return {...result,source};
    }
    return result;
  }});
}

function inventory({COMPOSITE_REGISTRY,PAGE_TEMPLATES}) {
  for (const name of PAGE_TEMPLATES) define('template:builder/'+name,ref(builder,"'"+name+"'"));
  for (const name of Object.keys(COMPOSITE_REGISTRY)) define('composite:registry/'+name,ref(builder,"composite('"+name+"'"));
  // Package factories have a different implementation from the site kit.
  for (const file of files.filter(f=>f.startsWith(pkg+'src/') && /\/src\/[^/]+\/index.js$/.test(f))) {
    const name = file.split('/').at(-2);
    const layer = name==='app-shell' ? 'layout' :
      /^(avatar|badge|button|checkbox|divider|input|progress|radio|select|spinner|tag|textarea|toggle)$/.test(name) ? 'primitive' : 'composite';
    define(layer+':package/'+name,file+'#L1');
  }
  for (const file of files.filter(f=>f.startsWith(pkg+'tokens/') && f.endsWith('.json'))) {
    const values = Object.entries(JSON.parse(read(file))).filter(([,v])=>v?.$value!==undefined);
    if (file.includes('/modes/')) { probes.push({file,overrides:values.length}); continue; }
    for (const [key] of values) define('token:dtcg/'+key,ref(file,'"'+key+'"'));
  }
  // Definitions in the site stylesheet have their own origin. Same spelling
  // as a package token does not prove an import from that package.
  for (const file of ['styles','liquid-glass','appearance','builder','showcase','identity-art','native-controls']) {
    const path = kit+file+'.js';
    for (const m of read(path).matchAll(/(?:^|[;{])\s*--([\w-]+)\s*:/gm)) {
      const id = 'token:kit/'+m[1];
      if (!definitions[id]) define(id,ref(path,'--'+m[1]+':'));
    }
  }
  for (const m of read(store+'surface-pages.ts').matchAll(/export function (\w+Page)\(/g))
    define('template:storefront/'+m[1],ref(store+'surface-pages.ts',m[0]),'GreenPut');
  define('layout:storefront/shell',ref(store+'render.ts','let layoutTemplate'),'GreenPut');
  define('layout:t4bs/shell',game+'views/layout.js#L1','t4bs');
  define('composite:t4bs/header',game+'views/header.js#L1','t4bs');
}

const layouts = [
  ['center','styles','.center{', /<main [^>]*class="center"/],
  ['prose','styles','.prose{', /class="[^"]*\bprose\b/],
  ['identity','identity-art','.identity-stage{', /class="wrap identity-stage"/],
  ['signup','builder','const signupIntroduction', /main\[data-template\]\{display:grid/],
  ['showcase','showcase','@media(min-width:56rem)', /data-bn="feature-row"/],
  ['wrap','styles','.wrap{', /<main[^>]*>[\s\S]*?class="wrap(?: |")/],
];
function observe(css,body) {
  const main = body.match(/<main\b[\s\S]*?<\/main>/)?.[0] ?? '';
  const template = main.match(/data-template="([\w-]+)"/)?.[1];
  if (template) hit('template:builder/'+template);
  const layout = layouts.find(([id,,,match])=>match.test(id==='signup'?css:main));
  if (layout) hit('layout:kit/'+layout[0]);
  // Intern identical vectors across documents. These are delivered references,
  // not browser-computed styles or evidence about a particular viewport.
  const counts = {};
  let unresolved = 0;
  for (const [,key] of css.matchAll(/var\(\s*--([\w-]+)/g)) {
    const id = 'token:kit/'+key;
    if (!definitions[id]) { unresolved++; continue; }
    counts[id] = (counts[id] ?? 0)+1;
  }
  const vector = {counts,unresolved};
  const index = sheets.findIndex(v=>JSON.stringify(v)===JSON.stringify(vector));
  return index<0 ? sheets.push(vector)-1 : index;
}

function patterns(slug,domain) {
  const routes = [];
  function table(file,host,kind) {
    const seen = new Set();
    for (const m of read(file).matchAll(/^\s*(?:\{\s*)?path: '([/*][\w:/*-]*)'/gm)) {
      if (seen.has(m[1]) || m[1]==='/test-signals') continue;
      seen.add(m[1]);
      routes.push({pattern:host+m[1],kind,source:ref(file,"path: '"+m[1]+"'")});
    }
  }
  if (slug==='greenput') {
    table('apps/greenput-platform/workspace/apps/platform/src/routes/table.ts','app.'+domain,'platform');
    table(store+'render.ts','*.'+domain,'storefront');
  }
  if (slug==='basenative') {
    const file='apps/basenative-framework/workspace/examples/express/page.js';
    table(file,'private.'+domain,'docs');
    routes.push({pattern:'private.'+domain+'/components/:slug',kind:'docs',source:ref(file,'/components/$')});
  }
  const mount = ['pendingbusiness','t4bs'].includes(slug) ? '/owner' : '';
  for (const suffix of ['/pm','/pm/briefs/:id']) {
    const path = slug==='duganlabs' && suffix!=='/pm' ? suffix.replace('/pm','/pm/duganlabs') : suffix;
    routes.push({pattern:'private.'+domain+mount+path,kind:'owner',source:ref('services/tenant-site/src/private-hosts.js','  '+slug+': (')});
  }
  return routes;
}

async function renderSource(sites,worker,registry,index) {
  const {privateMounts} = await import('../../services/tenant-site/src/private-mounts.js');
  const {gameRouting} = await import('../../apps/t4bs/private/src/bn/private-routing.js');
  const {routes} = await import('../../apps/t4bs/private/src/bn/route-table.js');
  const {renderPage} = await import('../../apps/t4bs/private/src/bn/server/render.js');
  const domains = [];
  for (const [slug,policy] of Object.entries(registry)) {
    const site = sites.find(s=>s.slug===slug);
    const {domain} = policy;
    const hosts = policy.routes.map(({hostname,access,roles,publication})=>({
      hostname,access,roles,publication,catalog:site?.hostnames.some(h=>h.hostname===hostname)??false,
      patterns:index.routes.filter(r=>r.stage==='production' && r.pattern.split('/')[0]===hostname).map(r=>r.pattern)
    }));
    const pages = [];
    const entry = {slug,domain,hosts,pages,patterns:patterns(slug,domain),content:site?.contentPath,revision:site?.manifestSha256};
    domains.push(entry);
    if (!site?.valid || domain!==site.domain) continue;
    const privateHost = 'private.'+domain;
    const login = ['pendingbusiness','t4bs'].includes(slug)?'/owner/login':'/login';
    const paths = new Set(site.manifest.pages.map(p=>domain+p.path));
    if (slug==='greenput') paths.add(domain+'/contact');
    paths.add(privateHost+login);
    for (const id of paths) {
      calls = {};
      edges = [];
      const response = await worker.fetch(new Request('https://'+id),{});
      const body = await response.text();
      const row = {id,status:response.status,target:'gp-tenant-site'};
      if (response.ok && /<main\b/.test(body)) {
        const css = [...body.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(m=>m[1]).join('\n');
        row.sheet = observe(css,body);
        row.calls = calls;
        const layout = Object.keys(calls).find(k=>k.startsWith('layout:'));
        const template = Object.keys(calls).find(k=>k.startsWith('template:'));
        // Composition and synchronous calls are distinct relationships.
        row.edges = edges.filter(([,to])=>to!==template).map(([from,to])=>
          [!from || from===template ? layout ?? template ?? id : from, to, !from || from===template?'contains':'calls']);
        if (template) row.edges.unshift([id,template,'renders']);
        if (layout) row.edges.push([template ?? id,layout,'uses']);
        row.variants = {};
        for (const [,name,variant] of body.matchAll(/<[^<>]+data-bn="([\w-]+)" data-variant="([\w-]+)"/g)) {
          const key = name+'/'+variant;
          row.variants[key] = (row.variants[key] ?? 0)+1;
        }
        row.renderer = id.startsWith(privateHost) ? kit+'render.js' : builder;
        row.assets = [...new Set([...body.matchAll(/(?:src="|url\(['"]?)(https?:\/\/[^/"']+|\/_bn\/[\w-]+\/)/g)].map(m=>m[1]))].sort();
      }
      pages.push(row);
      calls = null;
    }
    if (privateMounts[slug]) {
      const mount = privateMounts[slug];
      const future = policy.routes.find(r=>r.surface===mount.path.split('/')[1]);
      if (future) entry.mount = {from:privateHost+mount.path+'*',to:future.hostname+'/*',roles:future.roles,
        access:future.access,source:ref('services/tenant-site/src/private-mounts.js',slug+': mount(')};
    }
    if (slug==='t4bs') {
      const mount = privateMounts.t4bs;
      const routing = gameRouting(new URL(mount.path,mount.origin));
      for (const {path,name} of routes) {
        const tpl = define('template:t4bs/'+name,game+'views/'+name+'.js#L1','t4bs');
        const html = renderPage({route:name,pathname:path,user:null,daily:null,play:null,error:null,
          submit:{existingCategories:[]},moderate:{pending:null,forbidden:true},admin:{elevated:null,forbidden:true}},
          {js:'/assets/app.js',css:[]});
        if (!html.includes('<main')) throw Error('Missing game view');
        const external = routing.href(path);
        if (routing.localPath(external)!==path) throw Error('Inconsistent game mount');
        entry.patterns.push({pattern:privateHost+external,kind:'Private session · game role checks · local '+path+
          ' · proposed '+entry.mount.to.slice(0,-1)+external.slice(mount.path.length),
          source:ref(game+'private-routing.js','const paths =')});
        const id = privateHost+external;
        pages.push({id,target:'t4bs',renderer:game+'server/render.js',source:ref(game+'route-table.js','path: "'+path+'"'),
          edges:[[id,tpl,'renders'],[tpl,'layout:t4bs/shell','uses'],['layout:t4bs/shell','composite:t4bs/header','contains']],
          calls:{[tpl]:1,'layout:t4bs/shell':1,'composite:t4bs/header':1}});
      }

    }
  }
  return domains;
}

export async function collect() {
  const index = JSON.parse(read('repo-index/index.json'));
  const project = index.projects.find(p=>p.name==='tenant-site-worker');
  if (!project?.dependsOn?.includes('basenative-kit')) throw Error('Generate the Nx repo index before measuring');
  const hooks = instrument();
  try {
    const {loadAllDomainConfigs} = await import('../greenput/seed-all-domains.mjs');
    const {TENANT_EXPERIENCES} = await import('../../libs/greenput/src/experiences.js');
    const {memoryTenantConfigStore} = await import('../../libs/greenput/src/index.js');
    const {createTenantSiteWorker} = await import('../../services/tenant-site/src/index.js');
    inventory(await import('../../libs/basenative/src/builder.js'));
    for (const [key,file,needle] of layouts) define('layout:kit/'+key,ref(kit+file+'.js',needle));
    const sites = loadAllDomainConfigs();
    const worker = createTenantSiteWorker({store:memoryTenantConfigStore(sites.filter(s=>s.valid).map((s,i)=>({...s,tenantId:i+1}))),enablePrivateApps:true});
    const domains = await renderSource(sites,worker,TENANT_EXPERIENCES,index);
    const styles = kit+'styles.js';
    const references = [];
    for (const [symbol,selector] of [['bnField','.field{'],['bnButton','.btn{']]) {
      const rule = read(styles).split('\n').find(line=>line.startsWith(selector));
      for (const [,key] of rule?.matchAll(/var\(--([\w-]+)/g) ?? []) {
        if (definitions['token:kit/'+key]) references.push(['primitive:kit/'+symbol,'token:kit/'+key,ref(styles,selector)]);
      }
    }
    const source = git('rev-parse','HEAD');
    const platform = 'apps/greenput-platform/workspace/apps/platform/';
    const picker = {signature:'control.dual-picker',route:'app.greenput.com/estimates',
      field:ref(platform+'src/routes/estimates/estimates.ts',"type: 'date'"),
      bundle:ref(platform+'vite.config.ts','bnAppearanceSource() + bnPickerSource()'),
      implementation:ref(kit+'picker.js','export const PICKER_CSS'),test:ref('libs/basenative/test/picker-browser.mjs','one BaseNative picker host')};
    return {schema:1,source,references,picker,committedAt:git('show','-s','--format=%cI',source),
      catalog:JSON.parse(read(kit+'framework-factories.generated.json')).map(({slug,variants})=>({slug,variants:variants.length})),
      packages:JSON.parse(read(kit+'framework-release.generated.json')).packages.map(({name,version})=>({name,version})),
      graph:{projects:index.projects.length,dependencies:project.dependsOn.toSorted()},
      summary:summarize({domains,definitions,sheets}),regressions:regressionCorpus(files),
      domains, definitions, sheets, modes:probes, presentation:presentation(files,read)};
  } finally {
    hooks.deregister();
    delete globalThis.__eiTrace;
  }
}

if (import.meta.main) {
  if (git('status','--porcelain','--untracked-files=no','--','apps','libs','services','tools/greenput'))
    throw Error('Commit tracked measurement inputs before stamping an EI source');
  const snapshot = await collect();
  const json = JSON.stringify(snapshot);
  if (Buffer.byteLength(json)>512*1024) throw Error('Review EI snapshot size');
  process.stdout.write(JSON.stringify({digest:hash(json),snapshot})+'\n');
}
