// Curated owner reports and related changes. A second patch alone is never a
// recurrence, and a merge never proves what a phone received.
const gp = 'apps/greenput-platform/workspace/';
const routes = gp+'apps/platform/src/routes/';
const docs = 'apps/basenative-framework/workspace/tests/e2e/';
const release = 'tools/deploy/test/';
const versions = {
  741:'1a7b8de3', 822:'0357fa00', 827:'2abfbbf0', 832:'4e58d052', 833:'d68c25ca',
  834:'90aa3e55', 835:'73d0d3e0', 836:'bf2d089d', 838:'606e4e4f', 839:'313df03e',
  840:'4821c11c', 843:'d545c422', 844:'dd6752f8', 845:'92631f3f',
  846:'91a050c1', 847:'0ba36e43', 849:'461fbe34',
  865:'63546098', 866:'8b8417bf', 869:'4f28b46c',
};

const evidence = [
  ['evidence.revision-scope','duganlabs','/pm/ei','Delivery history',
    'Select a held source, then open Delivery after a newer verified deployment','Another revision’s deployment appears in the selected history',
    'Reproduced in isolated D1','Delivery discarded the selected revision',
    [865],'Keep the source through navigation. A held attempt must never inherit another deployment.','tools/experience/history.test.mjs'],
  ['evidence.mounted-path','t4bs','/pm/ei','Mounted game routes',
    'Compare the game preview composition with its registered mount','Local document IDs obscure the mounted route and serving target',
    'Reproduced against the retained graph','Graph used local router paths instead of mapped addresses',
    [865],'Match every game composition and first edge to its external route.','tools/experience/portfolio.test.mjs'],
  ['layout.responsive-records','basenative','/compare · /components/datagrid','Responsive tables',
    'At 336 px inspect Bundle size, then tab through the lead grid in both reading orders',
    'Long comparison rows, wrapped headings and repeated lead labels obscure values',
    'Docs origin verified in Chromium at six widths in both themes · signed-in device retest pending',
    'Comparison omitted orientation. Grid retained desktop headings. Long package identifiers overran compact cells.',
    [849,866,869],'Check all six tables, the HMR identifier, visible keyboard focus, selection and sort. See T971024.',docs+'adaptive.spec.js'],
  ['control.dual-picker','greenput','/settings · /customers · /estimates','Picker',
    'iOS tap after a return visit','Two surfaces compete for one selection',
    'Repeated report · physical retest pending','Suspected contributor only · old immutable URLs',
    [832,844,846],'One interactive trigger and one submitted value after an upgrade','libs/basenative/test/picker-browser.mjs'],
  ['control.temporal-overflow','basenative','/components','Temporal field',
    'Narrow card with localized date or time hints','Values escape the field',
    'Source updated','Layout containment addressed · locale coverage incomplete',
    [845],'Check native bounds with long localized hints',docs+'adaptive.spec.js'],
  ['layout.chrome-wrap','basenative','/docs · private owner hub','Header and footer',
    'Narrow viewport and long account label','Actions wrap or leave the visible row',
    'Private variant reported · verify again','Separate private grid constraint',
    [840,845,847],'Check action row and safe insets on both host types','services/tenant-site/test/owner-mount-browser.mjs'],
  ['layout.sticky-clip','basenative','/components · /docs · /compare','Pinned search',
    'Scroll through the sticky threshold','Border clipped against the inset',
    'Source updated','Pinned geometry addressed',
    [838,845],'Compare field edges before and after pinning',docs+'design-system.spec.js'],
  ['token.brand-cycle','basenative','/','Brand typography',
    'Load the framework home in either theme','Intended font fails to resolve',
    'Related changes · verification pending','Reported cycle · exact chain unverified',
    [834,838],'Resolve custom properties and compare computed font',docs+'design-system.spec.js'],
  ['state.settings-reset','greenput','/settings','Team selection',
    'Reload or navigate back','Selection lost',
    'Source updated','URL state addressed',
    [827],'Reload a deep link and check the selected tab',routes+'settings/settings.spec.ts'],
  ['layout.lead-order','greenput','/leads · /opportunities','View toolbar',
    'Switch between empty and populated views','Actions change position',
    'Source updated','View structure addressed',
    [827,836],'Compare control order across board and list states',gp+'e2e/src/opportunities.spec.ts'],
  ['state.chat-refresh','greenput','/chat/:id','Message delivery',
    'Refresh during optimistic send','Message disappears',
    'Sent later observed · receiver unverified','Persistence and retry path addressed',
    [822],'Reconcile sender and independent receiver after retry',gp+'apps/api/src/durable-objects/chat-room.spec.ts'],
  ['layout.chat-keyboard','greenput','/chat/:id','Transcript',
    'Open software keyboard on mobile','Transcript loses usable height',
    'Source updated','Viewport layout addressed',
    [839],'Preserve scroll position and composer visibility',routes+'chat/chat.spec.ts'],
  ['language.invite-state','greenput','/settings','Team invitation',
    'Review an outstanding invite','Status and available actions unclear',
    'Source updated','State labels addressed',
    [832,839],'Compare actions across invitation and passkey states',routes+'settings/settings.spec.ts'],
  ['data.service-display','greenput','/services · /contact','Service chooser',
    'Render a tenant with limited published services','Raw identifiers or duplicate unsupported offerings',
    'Source updated','Competing service sources addressed',
    [835],'Compare intake and storefront against the published catalog',gp+'apps/tenant-site/src/index.spec.ts'],
  ['access.publish-link','duganlabs','/pm · /owner','Publishing',
    'Open owner tools from a private mount','Configuration or release path missing',
    'Reported gap · related work','End-to-end linkage unknown',
    [741,843],'Follow the authorized revision from editor to public route','services/tenant-site/test/scoped-publication.test.mjs'],
  ['delivery.held','duganlabs','main','Promotion',
    'Checks succeed with intervening changes or held game inputs','Release may remain held',
    'Related changes · inspect each target','Multiple eligibility gates',
    [833,843],'Require verified serving identity and successful postchecks',release+'auto-release.test.mjs'],
  ['delivery.repeat','duganlabs','main','Build selection',
    'Multiple builds for one revision','Repeated work',
    'Reported · count distinct runs','Cause unknown · distinguish reruns and separate workflows',
    [],'Group run identities by workflow and revision',release+'release-queues.test.mjs'],
];

export function regressionCorpus(files) {
  const signatures = new Set();
  return evidence.map(([id,product,route,component,reproduce,impact,status,cause,prs,prevention,test])=>{
    if (signatures.has(id) || new Set(prs).size!==prs.length) throw Error('Duplicate regression evidence');
    signatures.add(id);
    return {id,product,route,component,reproduce,impact,status,cause,
      changes:prs.map(pr=>({pr,commit:versions[pr]})),prevention,test,testPresent:files.includes(test),
      // Matched the production Pages canonical deployment to the exact
      // reviewed source and the manual promotion's completed serving check.
      serving:id==='layout.responsive-records'?{
        target:'basenative',source:'485c670afe40a40a5ac379f44d6c82c18949a9ea',
        committedAt:'2026-12-31T18:20:45Z',verifiedAt:'2026-12-31T18:31:10.502Z',
        deployment:'10981f01-a516-4803-a9d1-9709ab76f586',promotion:'53016918331',attempt:1,
      }:id==='control.dual-picker'?{
        target:'greenput-app',source:'91a050c1c22544fde096ce87c56314b1f5c67dc8',
        committedAt:'2026-12-31T01:21:03Z',verifiedAt:'2026-12-31T01:26:16.589Z',
        deployment:'933a558d-a65f-412b-8044-1aaef2134e5b',promotion:'52878470153',attempt:1,
      }:null,confirmedReturnAfterFix:null};
  });
}
