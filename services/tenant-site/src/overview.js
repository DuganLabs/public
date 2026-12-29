import { bnButton, bnGroupedList, bnStatGrid, html, htmlHeaders, validateSiteManifest } from '@duganlabs/basenative';
import { bnWorkspaceDirectory, bnWorkspaceSection, evidencePage } from '@duganlabs/basenative/evidence';
import { readBoundedText } from '@duganlabs/greenput/tenant-request';
import { articleAvailability, isEditorialSite } from '@duganlabs/greenput/editorial-collections';
import { OWNER_MOUNTS } from './private-hosts.js';
import { releasePolicy } from './publication-access.js';

// The owner has already been verified against this tenant.
// The existing full lead report also returns contacts, other sources and
// suppression data. Never fetch it as a fallback for missing counts.
async function confirmedLeads(binding, siteId) {
  const response = await binding.fetch(
    'https://leads.internal/lead-summary?source=' + encodeURIComponent(siteId),
    { redirect: 'error' },
  );
  if (response.status !== 200) return null;
  const data = JSON.parse(await readBoundedText(response, 512));
  if (
    !data ||
    data.source !== siteId ||
    Object.keys(data).length !== 4 ||
    ![data.total, data.last1, data.last7].every((value) => Number.isSafeInteger(value) && value >= 0) ||
    data.last1 > data.last7 ||
    data.last7 > data.total
  )
    return null;
  return data;
}

// Read the configured pointers for this exact apex, never draft content.
// Promotion and launch are separate operations, and neither proves deployment.
async function publicationState(db, tenant) {
  const row = await db.prepare(`SELECT t.coming_soon, t.site_generation, t.marketing_version, t.draft_version, t.signup_version,
      a.version AS active, d.version AS draft, m.version AS published
    FROM tenants t JOIN tenant_hostnames h ON h.tenant_id=t.id AND h.role='public_apex'
    JOIN tenant_site_configs a ON a.tenant_id=t.id AND a.status='published'
    LEFT JOIN tenant_site_configs d ON d.tenant_id=t.id AND d.version=t.draft_version
    LEFT JOIN tenant_site_configs m ON m.tenant_id=t.id AND m.version=t.marketing_version
      AND m.published_at IS NOT NULL AND m.status IN ('published','archived')
    WHERE t.slug=? AND h.hostname=?
      AND 1=(SELECT COUNT(*) FROM tenant_site_configs c WHERE c.tenant_id=t.id AND c.status='published')`).bind(tenant.siteId, tenant.domain).first();
  if (!row || row.draft !== row.draft_version || row.published !== row.marketing_version) return null;
  const initial = row.coming_soon === 1 && row.signup_version === null && row.draft === null && row.published === null;
  if (!initial && (!Number.isSafeInteger(row.signup_version)
      || row.signup_version === row.draft || row.signup_version === row.published
      || (row.coming_soon === 1 ? row.active !== row.signup_version
          : row.coming_soon !== 0 || row.active !== row.published))) return null;
  return { comingSoon: !!row.coming_soon, generation:row.site_generation, published: row.published, draft: row.draft };
}

// Verify the immutable release independently of the draft, cached entry and
// lead aggregate. Check the exact release again after the asynchronous digest.
const activePublication=`FROM tenants t JOIN tenant_hostnames h ON h.tenant_id=t.id AND h.role='public_apex'
  JOIN tenant_site_configs c ON c.tenant_id=t.id AND c.version=t.marketing_version
  WHERE t.id=? AND t.slug=? AND h.hostname=? AND h.ssl_status='active'
  AND t.coming_soon=0 AND c.version<>t.signup_version AND c.status='published' AND c.published_at IS NOT NULL`;
async function verifiedArticleAvailability(db,tenant,entry,state){
  if(!Number.isSafeInteger(entry?.tenantId)||entry.config?.version!==state.published||!Number.isSafeInteger(state.generation))return null;
  const sql=`SELECT t.site_generation,c.version,c.manifest_json,c.manifest_sha256 ${activePublication}`;
  const read=()=>db.prepare(sql).bind(entry.tenantId,tenant.siteId,tenant.domain).first();
  const row=await read();
  if(!row||row.site_generation!==state.generation||row.version!==state.published)return null;
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(row.manifest_json))),n=>n.toString(16).padStart(2,'0')).join('');
  if(digest!==row.manifest_sha256)return null;
  const manifest=JSON.parse(row.manifest_json);
  if(manifest.siteId!==tenant.siteId||JSON.stringify(manifest)!==JSON.stringify(entry.config.manifest)||!validateSiteManifest(manifest).valid)return null;
  const final=await read();
  if(!final||final.site_generation!==row.site_generation||final.version!==row.version||final.manifest_sha256!==digest||final.manifest_json!==row.manifest_json)return null;
  return articleAvailability(manifest,{now:Date.now()});
}
function articleSection(tenant,state,counts,editor,enabled){
  const manage=bnButton({href:editor+'/articles',label:'Manage articles',variant:'ghost'});
  if(state.comingSoon||!enabled)return bnWorkspaceSection('Article availability',html`<p>Articles stay offline until publication and launch are enabled.</p>${manage}`);
  if(!counts)return bnWorkspaceSection('Article availability',html`<p>Article counts are unavailable. Reload to check the published revision.</p>${bnButton({href:'/overview',label:'Retry article counts',variant:'ghost'})}${manage}`);
  const quantity=n=>n+(n===1?' article':' articles');
  const rows=[{title:'Readable now',detail:quantity(counts.listed+counts.direct)},
    {title:'Listed now',detail:quantity(counts.listed)}, {title:'Direct link only now',detail:quantity(counts.direct)},
    {title:'Scheduled',detail:quantity(counts.scheduled)},
    ...(counts.next===null?[]:[{title:'Next scheduled release',detail:new Date(counts.next).toISOString().slice(0,16).replace('T',' ')+' UTC'}]),
    {title:'On hold',detail:quantity(counts.held)}, {title:'Withheld from discovery or reading',detail:quantity(counts.withheld)}];
  return bnWorkspaceSection('Article availability',html`<p>Counts use the current marketing release. Saving a private draft does not withdraw or publish articles.</p>${bnGroupedList({ariaLabel:'Article availability',items:rows})}${manage}`);
}

function publishingSection(tenant, { comingSoon, published, draft }, editor, householdReady) {
  const separate = draft && draft !== published;
  const household = tenant.capabilities.includes('household');
  const title = comingSoon ? 'Coming soon' : household ? 'Household sign-in' : 'Marketing site';
  const publicMode = comingSoon
    ? !household || householdReady ? 'The signup page stays in place until launch.' : 'Launch is on hold until household sign-in is enabled.'
    : household ? 'The public page directs household members to sign in.' : '';
  let draftStatus = editor ? 'Save a draft to get started.' : 'No draft has been saved.';
  if (draft && !published) draftStatus = 'Your draft is private. Publish a revision before launch.';
  else if (separate) draftStatus = 'Review the changes in your draft before replacing the marketing release.';
  else if (draft) draftStatus = 'The draft matches the release.';
  const revision = version => version ? 'Revision ' + version : 'None';
  return bnWorkspaceSection(title, html`
    <p>${[publicMode, draftStatus].filter(Boolean).join(' ')}</p>
    ${bnStatGrid({ ariaLabel: 'Publishing status', attrs: { 'data-layout': 'inline' }, stats: [
      { label: 'Marketing release', value: revision(published) },
      { label: 'Saved draft', value: revision(draft) },
    ] })}
    <div class="workspace-actions">
      ${editor ? bnButton({ label: separate ? 'Review draft' : 'Open publishing', href: editor }) : ''}
      ${bnButton({ label: 'View site', variant: 'ghost', href: 'https://' + tenant.domain + '/' })}
    </div>`);
}

// Called only after the primary owner and active apex have been verified.
export async function tenantOverview(tenant, env, { links, brand, nonce, head, entry, editorFor }) {
  const state = await publicationState(env.DB, tenant);
  const extra = {
    'cache-control': 'private, no-store, no-transform', 'x-robots-tag': 'noindex, nofollow, noarchive',
    'referrer-policy': 'no-referrer',
  };
  const headers = htmlHeaders(nonce, { extra, allowFonts: true });
  if (!state) return new Response(null, { status: 503, headers });
  if (head) return new Response(null, { headers });
  const mount = OWNER_MOUNTS[tenant.siteId] ?? '';
  const workspace = 'https://private.' + tenant.domain + mount;
  const editor = await editorFor?.(tenant);
  const householdReady = env.HOUSEHOLD_APP_ENABLED === 'true';
  const tools = links.filter(({ href }) => href !== '/overview');
  const stats = await confirmedLeads(env.LEADS, tenant.siteId).catch(() => null);
  const count = (key) => (stats ? String(stats[key]) : 'Unknown');
  const registration = {
    open: 'Open registration',
    'invite-only': 'By invitation',
    'owner-only': 'Owner only',
  };
  const sidebar = [
    ...(tools.length ? [bnWorkspaceDirectory({
      title: 'Site tools', description: 'Other workspaces for ' + tenant.domain + '.',
      items: tools.map(({ label, href }) => ({ title: label, href })),
    })] : []),
    bnWorkspaceDirectory({
      title: 'Registration',
      description: 'A confirmed signup does not create an account or authorize contact for another purpose.',
      items: [{ title: 'Access policy', detail: registration[tenant.registration] }],
    }),
  ];
  const leadsPanel = bnWorkspaceSection('Confirmed leads', html`
    ${bnStatGrid({ ariaLabel: 'Confirmed leads by signup date', attrs: { 'data-layout': 'inline' }, stats: [
      { label: 'Last 24 hours', value: count('last1') },
      { label: 'Last 7 days', value: count('last7') },
      { label: 'All time', value: count('total') },
    ] })}
    ${stats ? html`<p>Counts use the signup date. Withdrawn leads no longer count.</p>`
      : html`<p>Lead counts are unavailable.</p>
        ${bnButton({ href: '/overview', label: 'Retry lead counts', variant: 'ghost' })}`}`);
  const editorial = editor && isEditorialSite(tenant.siteId);
  const launchEnabled = releasePolicy(env, tenant.siteId).launch;
  const counts = editorial && !state.comingSoon && launchEnabled ? await verifiedArticleAvailability(env.DB,tenant,entry,state).catch(()=>null) : null;
  const body = evidencePage(brand, {
    nonce, path: '/overview', title: 'Site overview', context: 'Administration · ' + tenant.domain,
    links: [{ href: '/', label: 'Administration' }, { href: workspace + '/leads', label: 'Leads' }],
    content: [publishingSection(tenant, state, editor, householdReady), leadsPanel, ...(editorial?[articleSection(tenant,state,counts,editor,launchEnabled)]:[])],
    sidebar,
  });
  return new Response(body, { headers });
}
