import { html } from './escape.js';
import { bnAccordion } from './accordion.js';
import { bnWorkspaceSection } from './workspace-section.js';
import { bnAlert, bnButton, bnField, bnGroupedList } from './components.js';
import { ownerPage } from './render.js';

export { bnWorkspaceSection } from './workspace-section.js';

const hidden = (name, value) => bnField({ type: 'hidden', name, value });

// Keep all changes accessible, including groups after the first eight.
function bnRevisionVisibility({ visibility, version }, published, comingSoon) {
  if (!visibility) return bnWorkspaceSection('Article visibility', html`<p>The two revisions could not be compared. Check article holds and release dates before restoring.</p>`);
  const { changes, gained, lost } = visibility;
  const groups = [];
  for (let start = 0; start < changes.length; start += 8) {
    const label = 'Changes ' + (start + 1) + '-' + Math.min(start + 8, changes.length) + ' of ' + changes.length;
    const list = bnGroupedList({ ariaLabel: label, items: changes.slice(start,start+8).map(row => ({
      title: row.title + ' - ' + row.path,
      detail: html`<strong>Before - ${row.before}</strong>${row.beforeDetail ? html`<br>${row.beforeDetail}` : ''}<br><strong>After restore - ${row.after}</strong>${row.afterDetail ? html`<br>${row.afterDetail}` : ''}`,
    })) });
    groups.push(start ? bnAccordion({ summary: label, content: list }) : list);
  }
  return bnWorkspaceSection('Article visibility and details', html`
    <p><strong>${changes.length ? changes.length + ' article visibility, timing or detail changes.' : 'No changes to current visibility or upcoming releases.'}</strong>
    ${gained || lost ? html`<br>Newly readable - ${gained}<br>No longer readable - ${lost}` : ''}</p>
    <p>Comparing revision ${published} with revision ${version} ${comingSoon ? 'as if live now. Visitors still see the coming-soon page.' : 'at the time of this review. Reload before restoring if a release time passes.'} Article text may also change.</p>${groups}`);
}

export function bnRevisionEditor({ state, limits, previewHref, previewPath = path => previewHref + path,
  action, token, launchEnabled, approvalRequired, pauseEnabled = true, pagesPath, pages, brandLimits, brandFields, invalidField }) {
  const { generation, draft, published, comingSoon, history = [], older, newer, cursor, review } = state;
  const fields = html`${hidden('generation', generation)}${hidden('token', token)}`;
  const submit = (command, label, description, version) => html`
    <form aria-label="${label}" method="post" action="${action}">${fields}
    ${version ? hidden('version', version) : ''}
    ${bnButton({ type: 'submit', name: 'action', value: command, label, variant: 'ghost',
      attrs: { 'aria-describedby': description } })}</form>`;
  const historyUrl = action + (cursor ? '?history=' + cursor : '');
  if (review) return {
    content: html`${review.visibility !== undefined ? bnRevisionVisibility(review,published,comingSoon) : ''}${bnWorkspaceSection('Home page', html`
      <p>First published on ${review.publishedAt.slice(0, 10)} (UTC).</p>
      <h3>${review.headline}</h3>
      <p>${review.summary}</p>
      <p>Site header · ${review.displayName} · ${review.primary}</p>
      <p>This revision contains ${review.pages} saved ${review.pages === 1 ? 'page' : 'pages'}.</p>
      ${review.information?.length ? bnGroupedList({ ariaLabel: 'Information pages in this revision', items: review.information }) : ''}
      ${review.holds ? html`<p>Articles on hold in this revision - ${review.holds}</p>` : ''}
      ${review.articles ? html`
        <h3>Articles in this revision</h3>
        ${review.articles > review.titles.length ? html`<p>Showing the last ${review.titles.length} of ${review.articles} entries.</p>` : ''}
        ${bnGroupedList({ ariaLabel: 'Saved articles', items: review.titles })}` : ''}
      <div class="workspace-actions">${bnButton({ href: historyUrl + '#history', label: 'Back to revisions', variant: 'ghost' })}</div>`)}`,
    sidebar: !comingSoon && !launchEnabled ? '' : bnWorkspaceSection('Restore this revision', html`
      <p id="restore-help">This replaces revision ${published} across the entire site.
      ${comingSoon ? 'Visitors will still see the coming-soon page.' : 'Visitors will see the restored site immediately.'}
      Your draft stays unchanged.</p>
      ${submit('rollback', 'Restore revision ' + review.version, 'restore-help', review.version)}`),
  };
  const copy = state.invalidDraft
    ? bnWorkspaceSection('Draft unavailable', html`<p>This revision failed its integrity check. Editing, preview and publishing are unavailable until the stored draft has been reviewed.</p>`)
    : bnWorkspaceSection('Home page', html`
    <p id="copy-help">Both fields are required. Use plain text up to ${limits.headline} characters for the headline and ${limits.summary} for the introduction.</p>
    <form aria-label="Edit home page" method="post" action="${action}">
      ${fields}
      ${bnField({ id: 'headline', name: 'headline', label: 'Headline', value: state.headline, required: true,
        maxlength: limits.headline, multiline: true, rows: 2, ariaDescribedBy: 'copy-help' })}
      ${bnField({ id: 'summary', name: 'summary', label: 'Introduction', value: state.summary, required: true,
        maxlength: limits.summary, multiline: true, rows: 4, ariaDescribedBy: 'copy-help' })}
      <p id="save-help">Saving creates a private revision.</p>
      <div class="workspace-actions">
        ${bnButton({ type: 'submit', name: 'action', value: 'save', label: 'Save draft',
          attrs: { 'aria-describedby': 'save-help' } })}
        ${draft ? bnButton({ href: previewPath(''), label: 'Preview revision ' + draft, variant: 'ghost' }) : ''}
      </div>
    </form>`);
  const brand = !brandFields || state.invalidDraft ? '' : bnWorkspaceSection('Site branding', html`
    <p id="brand-help">Customize the marketing header and primary color. Your domain, logo and account name stay the same.</p>
    <form aria-label="Site branding" method="post" action="${action}">
      ${fields}
      ${bnField({ id: 'displayName', name: 'displayName', label: 'Display name', required: true,
        value: brandFields.displayName ?? state.manifest.siteName ?? state.siteId, maxlength: brandLimits.displayName,
        ariaDescribedBy: 'brand-help', ariaInvalid: invalidField === 'displayName' })}
      ${bnField({ id: 'primary', name: 'primary', label: 'Primary color', required: true,
        hint: 'Use a six-digit hex color, including the # sign.', value: brandFields.primary,
        maxlength: brandLimits.primary, pattern: '#[0-9a-fA-F]{6}', spellcheck: false, ariaInvalid: invalidField === 'primary' })}
      ${bnButton({ type: 'submit', name: 'action', value: 'brand', label: 'Save brand' })}
    </form>`);
  const directory = !pages || state.invalidDraft ? '' : bnWorkspaceSection('Information pages', html`
    ${pages.length ? bnGroupedList({ ariaLabel: 'Edit a page', items: pages }) : ''}
    ${bnButton({ href: pagesPath, label: 'New page', variant: 'ghost' })}`);
  const visibility = bnWorkspaceSection('Public site', html`
    <p id="visibility-help">${comingSoon ? 'Visitors see the coming-soon page.' : 'Visitors see revision ' + published + '.'}</p>
    ${comingSoon && state.invalidDraft ? '' : comingSoon && !launchEnabled ? html`<p>Launch is disabled for this site.</p>`
      : !published ? html`<p>Publish a revision to enable launch.</p>` : comingSoon
      ? submit('launch', 'Launch revision ' + published, 'visibility-help')
      : pauseEnabled ? submit('pause', 'Show coming-soon page', 'visibility-help') : ''}`);
  const publishing = bnWorkspaceSection('Publishing', html`
    <p id="publish-help">${published ? 'Published revision ' + published + '.' : 'No published revisions yet.'}
    ${state.invalidDraft ? '' : !draft ? 'Save a draft to get started.' : draft === published ? 'The draft matches this revision.' :
      comingSoon ? 'Publishing keeps the coming-soon page visible.' : 'Publishing updates the public site immediately.'}</p>
    ${!comingSoon && !launchEnabled ? html`<p>Live changes are disabled.${pauseEnabled ? ' You can still pause this site.' : ''}</p>`
      : !state.invalidDraft && draft && draft !== published
        ? approvalRequired && !state.approved
          ? html`<p id="approval-help">Review the draft preview before approving this revision.</p>
            ${submit('approve', 'Approve revision ' + draft, 'approval-help', draft)}`
          : submit('publish', 'Publish revision ' + draft, 'publish-help', draft) : ''}`);
  const earlier = history.filter(row => row.version !== published);
  const revisions = earlier.length ? bnWorkspaceSection('Other published revisions', html`
    <p>Review the home page and publication date before restoring the whole site.</p>
    ${bnGroupedList({ ariaLabel: 'Published revisions', items: earlier.map(row => ({
      title: 'Review revision ' + row.version, detail: row.published_at.slice(0, 10) + ' UTC',
      href: historyUrl + (cursor ? '&' : '?') + 'revision=' + row.version,
    })) })}
    ${older || newer ? html`<nav class="workspace-actions" aria-label="Revision pages">
      ${newer ? bnButton({ href: action + '?history=newer-' + newer + '#history', label: 'Newer revisions', variant: 'ghost' }) : ''}
      ${older ? bnButton({ href: action + '?history=older-' + older + '#history', label: 'Older revisions', variant: 'ghost' }) : ''}
    </nav>` : ''}`, { target: 'history' }) : '';
  return { content: html`${copy}${directory}${brand}${revisions}`, sidebar: html`${visibility}${publishing}` };
}

function bnPageEditor({ state, pageFields, pageLimits, action, token, pages, previewPath, invalidField }) {
  const { editing } = pageFields;
  const field = (name, label, options = {}) => bnField({
    id: name, name, label, value: pageFields[name], maxlength: pageLimits[name],
    ...(invalidField === name ? { ariaInvalid: true, ariaDescribedBy: 'revision-error', attrs: { autofocus: true } } : {}),
    ...options,
  });
  return {
    content: bnWorkspaceSection(editing ? 'Edit page' : 'New page', html`
      <form aria-label="Information page" method="post" action="${action}">
        ${hidden('generation', state.generation)}${hidden('token', token)}
        ${editing ? html`${hidden('editing', editing)}${hidden('slug', editing)}<p>Page URL · /pages/${editing}</p>`
          : field('slug', 'URL ending', { required: true, pattern: '[a-z0-9]+(-[a-z0-9]+)*', autocapitalize: 'none', spellcheck: false,
            hint: 'For /pages/about-us, enter about-us. The URL stays fixed.' })}
        ${field('title', 'Page title', { required: true })}
        ${field('summary', 'Introduction', { required: true, multiline: true, rows: 4 })}
        <p>Optionally add up to three highlights. Give each one a heading and a short description.</p>
        ${[1, 2, 3].map(n => html`
          ${field('title' + n, 'Highlight ' + n + ' heading')}
          ${field('body' + n, 'Highlight ' + n + ' description', { multiline: true, rows: 3 })}`)}
        <p>Saving creates a private revision. Publishing includes this page in the revision. Public access requires a separate release.</p>
        <div class="workspace-actions">
          ${bnButton({ type: 'submit', name: 'action', value: 'page', label: 'Save page' })}
          ${editing ? bnButton({ href: previewPath('/pages/' + editing), label: 'Preview saved page', variant: 'ghost' }) : ''}
        </div>
      </form>`),
    sidebar: bnWorkspaceSection('Information pages', html`
      ${pages.length ? bnGroupedList({ ariaLabel: 'Edit a page', items: pages }) : html`<p>Saved pages will appear here.</p>`}
      ${editing ? bnButton({ href: action, label: 'New page', variant: 'ghost' }) : ''}`),
  };
}

function bnArticleEditor({ state, article, limits, action, previewHref, previewPath = path => previewHref + path,
  token, collectionChoices = [], sourceRequired = false, publicOrigin, savedArticle, invalidField, profileKind, profiles = {}, articlesPath, library }) {
  const { editing, ...values } = article;
  const back=library?.returnList?bnButton({href:library.current,label:'Back to draft list',variant:'ghost'}):'';
  const returnField=library?.returnList?hidden('returnList',library.returnList):'';
  if(library?.status) return {content:bnWorkspaceSection('Draft list unavailable',bnButton({href:library.home,label:'Open latest draft list'})),sidebar:''};
  if(library?.browsing) return {content:bnWorkspaceSection(library.label,html`
    <p>${library.count?library.start+'-'+Math.min(library.count,library.start+7)+' of '+library.count:'No entries'}. Page ${library.number} of ${library.last}.</p>
    ${bnGroupedList({ariaLabel:'Draft entries',items:library.rows})}
    <nav class="workspace-actions" aria-label="Draft pages">${library.previous?bnButton({href:library.previous,label:'Previous page',variant:'ghost'}):''}${library.next?bnButton({href:library.next,label:'Next page',variant:'ghost'}):''}</nav>`,{target:'entries'}),
    sidebar:bnWorkspaceSection('Draft filters',html`${bnGroupedList({ariaLabel:'Filter draft entries',items:library.filters.map(f=>({title:f.label+' ('+f.count+')',href:f.href,detail:f.current?'Current filter':''}))})}${bnButton({href:action,label:'New '+(profileKind??'article'),variant:'ghost'})}`)};
  const entries = state.manifest.pages.filter(page => page.sections[0]?.type === 'article');
  if(profileKind) {
    const group=profileKind==='author'?'authors':'categories';
    const fields=Object.entries(limits);
    return { content:bnWorkspaceSection(editing?'Edit '+profileKind:'New '+profileKind,html`
      <form method="post" action="${action}" aria-label="${profileKind} editor">
      ${hidden('token',token)}${hidden('generation',state.generation)}${returnField}${editing?html`${hidden('editing',editing)}${hidden('slug',editing)}`:''}
      ${fields.map(([name,maxlength])=>name==='slug'&&editing?'':bnField({id:name,name,label:({slug:'URL ending',title:'Name',summary:'Public summary',biography:'Reviewed biography',source:'Source URL',citation:'Source citation'})[name],maxlength,required:['slug','title','summary'].includes(name),value:values[name]??'',multiline:name==='biography',rows:5,type:name==='source'?'url':'text'}))}
      ${bnButton({type:'submit',name:'action',value:profileKind,label:'Save '+profileKind})}
      ${editing?bnButton({href:previewPath('/'+group+'/'+editing),label:'Preview profile',variant:'ghost'}):''}</form>`),
      sidebar:bnWorkspaceSection('Profiles',html`${bnButton({href:articlesPath,label:'Articles',variant:'ghost'})}${back}${library?bnButton({href:library.home,label:'Browse all '+group+' ('+library.total+')',variant:'ghost'}):''}${(library?.entries??profiles[group]??[]).map(item=>bnButton({href:action+'?edit='+item.slug,label:item.title,variant:'ghost'}))}${bnButton({href:action,label:'New '+profileKind,variant:'ghost'})}`) };
  }
  const labels = { slug: 'URL ending', title: 'Title', author: 'Byline', category: 'Category', summary: 'Summary', body: 'Article text',
    collection: 'Collection', subjectDate: 'Source date', place: 'Public venue or service area', source: 'Source URL',
    citation: 'Source citation', release: 'Earliest release in UTC', listing: 'Discovery', authorSlug:'Linked author (optional)', categorySlug:'Linked category (optional)', searchTitle: 'Page title (optional)', searchDescription: 'Search description (optional)',
    endDate: 'End date', startTime: 'Start time', endTime: 'End time', timeZone: 'Time zone for these times' };
  const optional = ['collection','subjectDate','place','source','citation','release','listing','searchTitle','searchDescription','authorSlug','categorySlug','endDate','startTime','endTime','timeZone'];
  const inputType = name => ['collection','listing','authorSlug','categorySlug'].includes(name) ? 'select' : name === 'release' ? 'datetime-local'
    : name === 'endDate' ? 'date' : ['startTime','endTime'].includes(name) ? 'time' : name === 'source' ? 'url' : 'text';
  const options = name => name==='authorSlug'||name==='categorySlug' ? [{value:'',label:'Plain text'},...(profiles[name==='authorSlug'?'authors':'categories']??[]).map(item=>({value:item.slug,label:item.title,secondaryLabel:item.slug,stacked:item.title.length>40}))] : name === 'collection'
    ? [{ value: '', label: 'Regular article' }, ...collectionChoices.map(({ value, label }) => ({ value, label }))]
    : name === 'listing' ? [{ value: 'listed', label: 'Listed', secondaryLabel:'Public article lists' }, { value: 'unlisted', label: 'Direct link only', secondaryLabel:'Exclude from public lists' }] : [];
  const searchFields=['listing','searchTitle','searchDescription'];
  const creditFields=['author','authorSlug','category','categorySlug'];
  const collectionFields=['collection','subjectDate','place','endDate','startTime','endTime','timeZone'];
  const showCollection=name=>name==='collection'?collectionChoices.length>0||values[name]:
    editing||values[name]||collectionChoices.some(c=>name==='subjectDate'?c.dated:name==='place'?c.place:c.value==='event');
  const field = ([name, maxlength]) => name === 'slug' && editing ? '' : bnField({
          id: name, name, label: labels[name], type: inputType(name), maxlength,
          required: (!optional.includes(name) && !(['author','category'].includes(name) && (profiles[name==='author'?'authors':'categories']??[]).length)) || name === 'source' && sourceRequired,
          ...(name===invalidField?{ariaInvalid:true,attrs:{autofocus:true}}:{}),
          ariaDescribedBy:[...(name===invalidField?['revision-error']:[]),...(searchFields.includes(name)?['search-discovery-help']:[])].join(' ') || undefined,
          value: values[name] ?? (name === 'listing' ? 'listed' : ''), options: options(name),
          hint: name === 'slug' ? 'Use lowercase letters, numbers and single hyphens. This URL will stay fixed.'
            : name === 'collection' ? 'Clear incompatible date and venue fields before switching collection.'
            : name === 'subjectDate' ? 'Use YYYY, YYYY-MM or YYYY-MM-DD; an event needs a full date.'
            : name === 'timeZone' ? 'Use the organizer IANA region or UTC. For date-only events leave both times and zone blank.' : undefined,
          multiline: name === 'body' || name === 'summary' || name === 'searchDescription', rows: name === 'body' ? 10 : 3,
        });
  return {
    content: bnWorkspaceSection(editing ? 'Edit article' : 'New article', html`
      <form method="post" action="${action}" aria-label="Article">
        ${hidden('token', token)}${hidden('generation', state.generation)}${returnField}
        ${editing ? html`${hidden('editing', editing)}${hidden('slug', editing)}<p>Article URL · /articles/${editing}</p>` : ''}
        ${Object.entries(limits).filter(([name])=>name==='slug'||name==='title').map(field)}
        <div class="editorial-credits">${['author','category'].map(kind=>html`<div>${[kind,kind+'Slug'].filter(name => Object.hasOwn(limits,name)).map(name=>field([name,limits[name]]))}</div>`)}</div>
        ${Object.entries(limits).filter(([name])=>!['slug','title',...creditFields,...searchFields].includes(name)&&(!collectionFields.includes(name)||showCollection(name))).map(field)}
        <fieldset class="editorial-discovery"><legend>Search and discovery</legend>
          <p id="search-discovery-help">Listed articles appear in public listings after release. Direct link only keeps the released address available without listing it. Leave the title and description empty to use the article title and summary.</p>
          ${searchFields.filter(name=>Object.hasOwn(limits,name)).map(name=>field([name,limits[name]]))}
        </fieldset>

        ${editing && savedArticle?.editing ? html`<section aria-label="Saved page details"><h3>Saved page details</h3><p>${publicOrigin}/articles/${editing}</p><p>${savedArticle.searchTitle || savedArticle.title}</p><p>${savedArticle.searchDescription || savedArticle.summary}</p><p>${savedArticle.listing === 'unlisted' ? 'Unlisted. Direct link only after release.' : 'Listed on publication.'}</p></section>` : ''}
        <p>Saving updates the private draft. Publish the whole revision from Site publishing when ready.</p>
        <div class="workspace-actions">
          ${bnButton({ type: 'submit', name: 'action', value: 'article', label: 'Save article' })}
          ${editing ? bnButton({ href: previewPath('/articles/' + editing), label: 'Preview saved article', variant: 'ghost' }) : ''}
        </div>
      </form>`),
    sidebar: bnWorkspaceSection('Draft articles', html`${bnButton({href:articlesPath+'/authors',label:'Authors',variant:'ghost'})}${bnButton({href:articlesPath+'/categories',label:'Categories',variant:'ghost'})}
      ${back}${library?bnButton({href:library.home,label:'Browse all articles ('+library.total+')',variant:'ghost'}):''}${entries.length ? bnGroupedList({ ariaLabel: 'Edit a draft article', items: entries.slice(-8).reverse().map(page => ({
        title: page.sections[0].props.title, detail: page.path, href: action + '?edit=' + page.path.slice('/articles/'.length),
      })) }) : html`<p>Save an article to see it here.</p>`}
      ${editing ? bnButton({ href: action, label: 'New article', variant: 'ghost' }) : ''}
      ${editing ? html`<form method="post" action="${action}" aria-label="Article visibility">
        ${hidden('token', token)}${hidden('generation', state.generation)}${returnField}${hidden('slug', editing)}
        ${bnButton({ type: 'submit', name: 'action', value: values.held ? 'resume' : 'hold',
          label: values.held ? 'Lift hold' : 'Hold article', variant: 'ghost' })}
      </form>` : ''}
      ${entries.length ? bnButton({ href: previewPath('/articles'), label: 'Preview articles', variant: 'ghost' }) : ''}
      ${collectionChoices.filter(choice => entries.some(page => page.sections[0].props.collection === choice.value)).map(choice =>
        bnButton({ href: previewPath(choice.path), label: choice.value === 'event' ? 'Preview calendar' : 'Preview ' + choice.title, variant: 'ghost' }))}`),
  };
}
export function revisionEditor(c, options) {
  const { state, action, article, notice, error, articlesHref, pageFields, editorPath } = options;
  const title = pageFields ? 'Pages' : article ? 'Articles' : state.review ? 'Review revision ' + state.review.version : 'Site publishing';
  const { content, sidebar } = pageFields ? bnPageEditor(options) : article ? bnArticleEditor(options) : bnRevisionEditor(options);
  return ownerPage(c, { ...options, title, path: action, picker: Boolean(article && !options.profileKind), content: html`
    <div class="owner-heading"><h1>${title}</h1>
      ${options.directoryHref ? bnButton({ href: options.directoryHref, label: 'Back to sites', variant: 'ghost' }) : ''}
      ${pageFields ? bnButton({ href: editorPath, label: 'Site publishing', variant: 'ghost' }) : ''}
      ${articlesHref ? bnButton({ href: articlesHref, label: article ? 'Site publishing' : 'Articles', variant: 'ghost' }) : ''}
    </div>
    ${error ? bnAlert({ id: 'revision-error', message: error, role: 'alert', tone: 'danger' }) : notice ? bnAlert({ message: notice, role: 'status' }) : ''}
    <div class="revision-workspace"><div>${content}</div><div>${sidebar}</div></div>` });
}
