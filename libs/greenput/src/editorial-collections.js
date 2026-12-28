// Narrow shared editorial collections extracted from the authored publishing
// workspace. A reviewed revision supplies the records; routes and capabilities
// come from the trusted tenant registry, never from an article or query.
import { esc } from '@duganlabs/basenative/escape';
import { tenantExperience } from './experiences.js';
import { validDate, timingFields } from './event-calendar.js';
import { EVENT_LIMITS, eventDetails, eventCollectionManifest } from './visitnorthwood-events.js';

export const ARTICLE_LIMITS = Object.freeze({ slug: 72, title: 120, author: 80, category: 60, summary: 260, body: 6000 });
export const COLLECTION_ARTICLE_LIMITS = Object.freeze({
  ...ARTICLE_LIMITS, collection: 16, ...EVENT_LIMITS, citation: 260, release: 16, listing: 8, authorSlug: 72, categorySlug: 72, searchTitle: 120, searchDescription: 260,
});

const collections = [
  { value: 'event', capability: 'events', label: 'Event', title: 'Events', path: '/events', dated: true, place: true },
  { value: 'business', capability: 'directory', label: 'Business listing', title: 'Directory', path: '/directory', place: true },
  { value: 'timeline', capability: 'archives', label: 'Timeline entry', title: 'Timeline', path: '/timeline', dated: true },
  { value: 'project', capability: 'portfolio', label: 'Project', title: 'Projects', path: '/projects', dated: true },
].map(Object.freeze);
const articlePath = /^\/articles\/[a-z0-9]+(?:-[a-z0-9]+)*$/;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const line = (value, limit) => typeof value === 'string' && value.length <= limit && value.trim() &&
  !/[<>\x00-\x1f\uFFFE\uFFFF]/.test(value);
const text = value => typeof value === 'string' ? value.trim() : '';

const groups = { author:'authors', category:'categories' };
const invalidText = /[<>\x00-\x09\x0b\x0c\x0e-\x1f\uFFFE\uFFFF]/;
const validCitation = value => line(value, COLLECTION_ARTICLE_LIMITS.citation);
export const AUTHOR_BIO_LIMIT = 1600;

// Textareas count one character per newline. Native form submissions use
// CRLF, so measure the editing value without changing any saved text.
const textareaLength = value => value.replace(/\r\n/g, '\n').length;

export function profileFrom(kind, fields) {
  if (!Object.hasOwn(groups, kind) || !line(fields?.slug, ARTICLE_LIMITS.slug) || !slugPattern.test(fields.slug)
    || !line(fields.title, ARTICLE_LIMITS[kind]) || !line(fields.summary, ARTICLE_LIMITS.summary)) return null;
  const record = { slug: fields.slug, title: fields.title.trim(), summary: fields.summary.trim() };
  const { biography = '', source = '', citation = '' } = fields;
  if (![biography, source, citation].every(value => typeof value === 'string')) return null;
  if (!biography.trim() && !source.trim() && !citation.trim()) return record;
  if (kind !== 'author' || !biography.trim() || textareaLength(biography) > AUTHOR_BIO_LIMIT ||
      invalidText.test(biography) || (citation.trim() && !validCitation(citation))) return null;
  const url = sourceUrl(source.trim());
  if (!url) return null;
  return { ...record, biography: biography.trim(), source: url, ...(citation.trim() ? { citation: citation.trim() } : {}) };
}

// Index the original rows before filtering invalid profiles. A second row
// claiming the same URL makes the credit ambiguous, even if one is invalid.
function profileLookup(manifest) {
  return Object.entries(groups).map(([kind, group]) => {
    const rows = manifest.editorial?.[group];
    const choices = new Map();
    if (Array.isArray(rows)) for (const row of rows) {
      const slug = row?.slug;
      choices.set(slug, choices.has(slug) ? null : profileFrom(kind, row));
    }
    return { kind, group, choices };
  });
}

export function articleProfiles(manifest) {
  return Object.fromEntries(profileLookup(manifest).map(({ group, choices }) =>
    [group, [...choices.values()].filter(Boolean)]));
}

function resolvedCredits(page, lookup) {
  return page.sections.every(section => section.type !== 'article' || lookup.every(({ kind, choices }) => {
    const slug = section.props?.[kind + 'Slug'];
    return slug === undefined || Boolean(choices.get(slug));
  }));
}

export function validArticleCredits(manifest) {
  const lookup = profileLookup(manifest);
  // A hold must still be able to withdraw a broken entry.
  return manifest.pages.every(page => articleHeld(page) || resolvedCredits(page, lookup));
}

export function articleCollections(siteId, registry) {
  const tenant = tenantExperience(siteId, registry);
  return tenant?.capabilities.includes('editorial')
    ? collections.filter(c => tenant.capabilities.includes(c.capability)) : [];
}

export function isEditorialSite(siteId) {
  return tenantExperience(siteId)?.capabilities.includes('editorial') === true;
}

function sourceUrl(value) {
  if (!line(value, EVENT_LIMITS.source) || !/^https:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || /[?#]/.test(url.href) || url.href.length > EVENT_LIMITS.source) return null;
    return value;
  } catch { return null; }
}

// The older VisitNorthwood event editor omitted the collection control.
// A missing control on an existing edit is preserved by the publisher; an
// explicit blank switches to a regular notice only after dates/location clear.
export function collectionDetails(fields, siteId) {
  const collection = fields.collection === undefined && siteId === 'visitnorthwood' && fields.subjectDate
    ? 'event' : text(fields.collection);
  const config = articleCollections(siteId).find(item => item.value === collection);
  if (collection && !config) return null;
  const source = text(fields.source);
  const citation = text(fields.citation);
  if ((collection || siteId === 'warrenmd' || citation) && !source) return null;
  if (source && !sourceUrl(source)) return null;
  if (citation && !line(citation, COLLECTION_ARTICLE_LIMITS.citation)) return null;
  if (collection === 'event') {
    const details = eventDetails({ ...fields, source: sourceUrl(source) });
    return details ? { ...details, ...(citation ? { citation } : {}) } : null;
  }
  if (timingFields.some(key => text(fields[key]))) return null;
  const subjectDate = text(fields.subjectDate), place = text(fields.place);
  if (config?.dated ? !validDate(subjectDate, false) : subjectDate) return null;
  if (config?.place ? !line(place, EVENT_LIMITS.place) : place) return null;
  return {
    ...(collection ? { collection } : {}), ...(subjectDate ? { subjectDate } : {}),
    ...(place ? { place } : {}), ...(source ? { source: sourceUrl(source) } : {}),
    ...(citation ? { citation } : {}),
  };
}

export function makeEditorialArticle(fields, siteId) {
  if (!isEditorialSite(siteId)) return null;
  const data = {};
  for (const [key, limit] of Object.entries(ARTICLE_LIMITS)) {
    const value = typeof fields[key] === 'string' ? fields[key].replace(/\r\n/g, '\n').trim() : '';
    if (!value || value.length > limit || /[<>\x00-\x09\x0b-\x1f\uFFFE\uFFFF]/.test(value) ||
      (key !== 'body' && value.includes('\n'))) return null;
    data[key] = value;
  }
  for (const [key, limit] of [['searchTitle', ARTICLE_LIMITS.title], ['searchDescription', ARTICLE_LIMITS.summary]]) {
    const value = fields[key];
    if (value !== undefined && value !== '' && !line(value, limit)) return null;
  }
  const references = {};
  for (const kind of Object.keys(groups)) {
    const key = kind + 'Slug';
    if (!fields[key]) continue;
    if (!line(fields[key], ARTICLE_LIMITS.slug) || !slugPattern.test(fields[key])) return null;
    references[key] = fields[key];
  }
  const details = collectionDetails(fields, siteId);
  if (!details || !slugPattern.test(data.slug)) return null;
  if (fields.listing !== undefined && !['listed', 'unlisted'].includes(fields.listing)) return null;
  const release = text(fields.release);
  if (release) {
    if (!/^(?!0000)\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(release)) return null;
    const date = new Date(release + ':00Z');
    if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0,16) !== release) return null;
  }
  const { slug, title, author, category, summary, body } = data;
  // Keep the earlier plain/event article shape byte-compatible. Metadata holds
  // the separately reviewed indexability and UTC release decision.
  return {
    path: '/articles/' + slug, template: 'LandingPage', meta: {
      title: fields.searchTitle?.trim() || title, description: fields.searchDescription?.trim() || summary, ...(fields.listing === 'unlisted' ? { noindex: true } : {}),
      ...(release ? { releaseAt: release + ':00Z' } : {}),
    },
    sections: [{ id: 'article', type: 'article', props: {
      title, author, category, ...references, summary, source: '', paragraphs: body.split(/\n+/).filter(Boolean), ...details,
    } }],
  };
}

export function articleHeld(page) {
  return page?.meta?.editorialHold !== undefined && page.meta.editorialHold !== false;
}

// Rebuild the original record, excluding only the explicit hold decision,
// rather than trusting a shape that can introduce extra controls or routes.
export function editorialRecord(page, siteId, { now = Date.now(), preview = false, listed = false, inspect = false, manifest } = {}) {
  if (!page || !articlePath.test(page.path) || page.sections?.length !== 1 ||
      page.sections[0]?.type !== 'article') return null;
  const props = page.sections[0].props, meta = page.meta;
  if (!props || !Array.isArray(props.paragraphs) || !meta ||
      (Object.hasOwn(meta, 'editorialHold') && typeof meta.editorialHold !== 'boolean') ||
      (Object.hasOwn(meta, 'releaseAt') && typeof meta.releaseAt !== 'string')) return null;
  const rebuilt = makeEditorialArticle({
    ...props, slug: page.path.slice('/articles/'.length), body: props.paragraphs.join('\n'),
    searchTitle: meta.title !== props.title ? meta.title : '', searchDescription: meta.description !== props.summary ? meta.description : '',
    ...(meta.noindex ? { listing: 'unlisted' } : {}),
    ...(meta.releaseAt ? { release: meta.releaseAt.slice(0,16) } : {}),
  }, siteId);
  if (!rebuilt) return null;
  if (Object.hasOwn(meta, 'editorialHold')) rebuilt.meta.editorialHold = meta.editorialHold;
  if (JSON.stringify(rebuilt) !== JSON.stringify(page)) return null;
  if (!inspect && (listed && (articleHeld(page) || meta.noindex) ||
      !preview && (articleHeld(page) || meta.releaseAt && Date.parse(meta.releaseAt) > now))) return null;
  const record = { ...props, href: page.path, releaseAt: meta.releaseAt, unlisted: !!meta.noindex };
  if (manifest) {
    const lookup = profileLookup(manifest);
    if (!resolvedCredits(page, lookup)) return null;
    for (const {kind,choices} of lookup) {
      const profile = choices.get(props[kind+'Slug']);
      if (profile) record[kind] = profile.title;
    }
  }
  return record;
}

function summaryItem(record, preview) {
  const { title, summary, href, category, subjectDate, place } = record;
  return { title, summary, href: (preview ? '/preview' : '') + href, category,
    ...(subjectDate ? { subjectDate } : {}), ...(place ? { place } : {}),
    ...Object.fromEntries(timingFields.filter(key => Object.hasOwn(record,key)).map(key => [key, record[key]])),
  };
}

const byTitle = (a,b) => a.title.localeCompare(b.title, 'en') || a.href.localeCompare(b.href, 'en');
const byDate = (a,b) => a.subjectDate.localeCompare(b.subjectDate) || byTitle(a,b);

export function profilePaths(manifest, { now = Date.now(), preview = false } = {}) {
  if (manifest.pages.find(page => page.path === '/')?.meta?.noindex && !preview) return [];
  const records = manifest.pages.map(page => editorialRecord(page, manifest.siteId, { now, preview, listed:true, manifest })).filter(Boolean);
  return profileLookup(manifest).flatMap(({kind,group,choices}) => [...choices.values()].filter(profile => profile &&
    records.some(record => record[kind+'Slug'] === profile.slug) && !manifest.pages.some(page => page.path === '/' + group + '/' + profile.slug))
    .map(profile => '/' + group + '/' + profile.slug));
}

export function articleView(manifest,path,{now=Date.now(),preview=false}={}) {
  const page = manifest.pages.find(item => item.path === path);
  const record = editorialRecord(page,manifest.siteId,{now,preview,manifest});
  if (!record) return null;
  const paths = profilePaths(manifest,{now,preview});
  const props = { ...page.sections[0].props, author:record.author, category:record.category };
  for (const [kind,group] of Object.entries(groups)) {
    const href = '/' + group + '/' + props[kind+'Slug'];
    if (!record.unlisted && paths.includes(href)) props[kind+'Href'] = (preview?'/preview':'') + href;
  }
  const blocked = !preview && !!manifest.pages.find(item=>item.path==='/')?.meta?.noindex;
  return {...manifest,pages:manifest.pages.map(item => item===page?{...item,meta:{...page.meta,...(blocked?{noindex:true}:{})},sections:[{...page.sections[0],props}]}:item)};
}

export function collectionManifest(manifest, path, { registry, now = Date.now(), preview = false } = {}) {
  if (!manifest || !isEditorialSite(manifest.siteId) || manifest.pages.some(page => page.path === path) || (!preview && manifest.pages.find(page=>page.path==='/')?.meta?.noindex)) return null;
  const siteId = manifest.siteId;
  const candidates = manifest.pages.map(page => editorialRecord(page, siteId, { now, preview, listed: true, manifest })).filter(Boolean);
  if (!candidates.length) return null;
  const profilePath = /^\/(authors|categories)\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(path);
  if (profilePath) {
    if (!profilePaths(manifest,{now,preview}).includes(path)) return null;
    const {kind,choices} = profileLookup(manifest).find(item => item.group === profilePath[1]);
    const profile = choices.get(profilePath[2]);
    const records = candidates.filter(record => record[kind+'Slug'] === profile.slug);
    const items = records.map(record => summaryItem(record,preview));
    const sections = [{id:'profile',type:'article-list',props:{pageTitle:profile.title, description:profile.summary,
      heading: kind==='author'?'Linked work':'Articles',grouped:true,items,
      ...(profile.biography?{authorBio:{paragraphs:profile.biography.split(/[\r\n]+/).filter(Boolean),source:profile.source,citation:profile.citation,sourcePreview:preview}}:{})}}];
    return {...manifest,pages:[...manifest.pages,{path,template:'LandingPage',meta:{title:profile.title,description:profile.summary},sections}]};
  }
  if (path === '/events') return eventCollectionManifest(manifest, { registry, now, preview,
    records: candidates.filter(record => record.collection === 'event') });
  const config = articleCollections(siteId, registry).find(item => item.path === path);
  if (path !== '/articles' && !config) return null;
  const records = config ? candidates.filter(record => record.collection === config.value) : candidates;
  if (!records.length) return null;
  let title = config?.title ?? 'Articles', description, heading;
  if (config?.value === 'business') {
    records.sort(byTitle);
    description = 'These editorial listings do not indicate a verified business claim or membership.';
    heading = 'Businesses';
  } else if (config?.value === 'timeline') {
    records.sort(byDate);
    description = 'Explore records in date order. Each entry links to its source.';
    heading = 'Historical records';
  } else if (config?.value === 'project') {
    records.sort((a,b) => byDate(b,a));
    description = 'Browse projects by date, starting with the most recent.';
    heading = 'Selected work';
  } else {
    // Preserve the immutable editorial entry order, latest additions first.
    // Editing or canceling an older record never claims a newer publication.
    records.reverse();
    description = 'Read the latest published articles.';
    heading = 'Articles';
  }
  const items = records.map(record => ({...summaryItem(record, preview), ...(path==='/articles' && siteId==='boxsized'?{detail:'By '+record.author}:{})}));
  if (config?.value === 'business') {
    // Repeated identical branches remain distinct destinations without
    // inventing a location or changing the displayed published labels.
    const key = item => JSON.stringify([item.title, item.category, item.place, item.summary]
      .map(value => String(value).normalize().trim().replace(/\s+/g,' ').toLowerCase()));
    const counts = new Map();
    for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
    for (const item of items) if (counts.get(key(item)) > 1) item.detail = item.place + ' · ' + item.href;
  }
  return { ...manifest, pages: [...manifest.pages, {
    path, template: 'LandingPage', meta: { title, description },
    sections: [{ id: config?.value === 'business' ? 'listings' : 'records', type: 'article-list',
      props: { pageTitle: title, description, heading, grouped: true, items } }],
  }] };
}

// Owner-only aggregate from the same canonical article validation. No titles,
// authors, source URLs, body text or reader information leave this function.
export function articleAvailability(manifest, {now = Date.now()} = {}) {
  if(!isEditorialSite(manifest?.siteId) || !Array.isArray(manifest.pages) || !Number.isFinite(now)) return null;
  const counts={listed:0,direct:0,scheduled:0,held:0,withheld:0,next:null};
  const siteNoindex=Boolean(manifest.pages.find(page=>page.path==='/')?.meta?.noindex);
  const paths=new Set();
  for(const page of manifest.pages) {
    if(!page.path?.startsWith('/articles/') || !page.sections?.some(section=>section.type==='article'))continue;
    // An ambiguous structural record means this release cannot be counted reliably.
    if(paths.has(page.path)||page.sections.length!==1||!articlePath.test(page.path))return null;
    paths.add(page.path);
    const record=editorialRecord(page,manifest.siteId,{inspect:true,manifest,now});
    if(!record){counts.withheld++;continue;}
    if(articleHeld(page)){counts.held++;continue;}
    const release=record.releaseAt&&Date.parse(record.releaseAt);
    if(release>now){counts.scheduled++;counts.next=counts.next===null?release:Math.min(counts.next,release);continue;}
    if(!editorialRecord(page,manifest.siteId,{manifest,now})){counts.withheld++;continue;}
    if(record.unlisted||siteNoindex)counts.direct++;else counts.listed++;
  }
  return counts;
}

// Reader choices are derived from the published homepage and its actual
// reviewed feed. Never synthesize an email relationship from an article.
// Derived exclusively from reviewed public record fields; reused by RSS and reading choices.
export function editorialPublicDetail(article) {
  let detail = article.subjectDate ?? article.place ?? '';
  if (article.startTime) {
    detail += ' ' + article.startTime;
    if (article.endTime) detail += ' to ' + (article.endDate && article.endDate !== article.subjectDate ? article.endDate + ' ' : '') + article.endTime;
    detail += ' (' + article.timeZone + ')';
  }
  if (article.endDate && article.endDate !== article.subjectDate && !article.endTime) detail += ' through ' + article.endDate;
  if (article.collection === 'event') detail += ' · ' + article.place;
  return detail;
}

export function publicationChannels(manifest, origin, {registry,now=Date.now()}={}) {
  if (origin !== 'https://' + manifest?.siteId + '.com' || manifest.pages.some(page=>page.path==='/feed.xml')) return null;
  const home=manifest.pages.find(page=>page.path==='/');
  const feed=editorialFeed(manifest,origin,{registry,now});
  if(!home||!feed)return null;
  const forms=home.sections.filter(section=>section.type==='lead-capture-form');
  const email=forms.length===1 && forms[0].props?.mode==='email-signup' && forms[0].props.doubleOptIn===true;
  const index=collectionManifest(manifest,'/articles',{registry,now});
  const recent=index?.pages.find(page=>page.path==='/articles')?.sections[0]?.props?.items?.slice(0,5)??[];
  return {feed,email,recent};
}

export function editorialFeed(manifest, origin, { registry, now = Date.now() } = {}) {
  if (!isEditorialSite(manifest?.siteId) || manifest.pages.find(page=>page.path==='/')?.meta?.noindex) return null;
  const articles = manifest.pages.map(page => editorialRecord(page, manifest.siteId, { now, listed: true, manifest })).filter(Boolean);
  if (!articles.length) return null;
  const prefix = '<?xml version="1.0" encoding="UTF-8"?>\n';
  const href = path => esc(origin + path);
  const collectionPaths = ['/articles', ...articleCollections(manifest.siteId, registry).map(c => c.path)]
    .filter(path => collectionManifest(manifest, path, { registry, now }));
  const paths = ['/', ...collectionPaths, ...profilePaths(manifest,{now}), ...articles.map(article => article.href)];
  const notice = article => {
    const detail = editorialPublicDetail(article);
    return detail ? detail + ' - ' + article.summary : article.summary;
  };
  return {
    sitemap: prefix + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
      paths.map(path => '<url><loc>' + href(path) + '</loc></url>').join('') + '</urlset>',
    rss: prefix + '<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel>' +
      '<title>' + esc(manifest.siteName) + '</title><link>' + href(collectionPaths.includes('/articles') ? '/articles' : '/') + '</link>' +
      '<description>Published articles and collections</description>' + articles.map(article => {
        const link = href(article.href);
        return '<item><title>' + esc(article.title) + '</title><link>' + link + '</link>' +
          '<guid isPermaLink="true">' + link + '</guid><dc:creator>' + esc(article.author) + '</dc:creator>' +
          '<category>' + esc(article.category) + '</category><description>' + esc(notice(article)) + '</description>' +
          (article.releaseAt ? '<pubDate>' + new Date(article.releaseAt).toUTCString() + '</pubDate>' : '') + '</item>';
      }).join('') + '</channel></rss>',
  };
}
