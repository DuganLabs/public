// Narrow shared editorial collections extracted from the authored publishing
// workspace. A reviewed revision supplies the records; routes and capabilities
// come from the trusted tenant registry, never from an article or query.
import { esc } from '@duganlabs/basenative/escape';
import { tenantExperience } from './experiences.js';
import { validDate, timingFields } from './event-calendar.js';
import { EVENT_LIMITS, eventDetails, eventCollectionManifest } from './visitnorthwood-events.js';

export const ARTICLE_LIMITS = Object.freeze({ slug: 72, title: 120, author: 80, category: 60, summary: 260, body: 6000 });
export const COLLECTION_ARTICLE_LIMITS = Object.freeze({
  ...ARTICLE_LIMITS, collection: 16, ...EVENT_LIMITS, citation: 260, release: 16, listing: 8,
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
      title, description: summary, ...(fields.listing === 'unlisted' ? { noindex: true } : {}),
      ...(release ? { releaseAt: release + ':00Z' } : {}),
    },
    sections: [{ id: 'article', type: 'article', props: {
      title, author, category, summary, source: '', paragraphs: body.split(/\n+/).filter(Boolean), ...details,
    } }],
  };
}

export function articleHeld(page) {
  return page?.meta?.editorialHold !== undefined && page.meta.editorialHold !== false;
}

// Rebuild the original record, excluding only the explicit hold decision,
// rather than trusting a shape that can introduce extra controls or routes.
export function editorialRecord(page, siteId, { now = Date.now(), preview = false, listed = false, inspect = false } = {}) {
  if (!page || !articlePath.test(page.path) || page.sections?.length !== 1 ||
      page.sections[0]?.type !== 'article') return null;
  const props = page.sections[0].props, meta = page.meta;
  if (!props || !Array.isArray(props.paragraphs) || !meta ||
      (Object.hasOwn(meta, 'editorialHold') && typeof meta.editorialHold !== 'boolean') ||
      (Object.hasOwn(meta, 'releaseAt') && typeof meta.releaseAt !== 'string')) return null;
  const rebuilt = makeEditorialArticle({
    ...props, slug: page.path.slice('/articles/'.length), body: props.paragraphs.join('\n'),
    ...(meta.noindex ? { listing: 'unlisted' } : {}),
    ...(meta.releaseAt ? { release: meta.releaseAt.slice(0,16) } : {}),
  }, siteId);
  if (!rebuilt) return null;
  if (Object.hasOwn(meta, 'editorialHold')) rebuilt.meta.editorialHold = meta.editorialHold;
  if (JSON.stringify(rebuilt) !== JSON.stringify(page)) return null;
  if (!inspect && (listed && (articleHeld(page) || meta.noindex) ||
      !preview && (articleHeld(page) || meta.releaseAt && Date.parse(meta.releaseAt) > now))) return null;
  return { ...props, href: page.path, releaseAt: meta.releaseAt, unlisted: !!meta.noindex };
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

export function collectionManifest(manifest, path, { registry, now = Date.now(), preview = false } = {}) {
  if (!manifest || !isEditorialSite(manifest.siteId) || manifest.pages.some(page => page.path === path)) return null;
  const siteId = manifest.siteId;
  const candidates = manifest.pages.map(page => editorialRecord(page, siteId, { now, preview, listed: true })).filter(Boolean);
  if (!candidates.length) return null;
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
    records.sort((a,b) => (b.releaseAt ?? '').localeCompare(a.releaseAt ?? '') || byTitle(a,b));
    description = 'Read the latest published articles.';
    heading = 'Articles';
  }
  const items = records.map(record => summaryItem(record, preview));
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

export function editorialFeed(manifest, origin, { registry, now = Date.now() } = {}) {
  if (!isEditorialSite(manifest?.siteId)) return null;
  const articles = manifest.pages.map(page => editorialRecord(page, manifest.siteId, { now, listed: true })).filter(Boolean);
  if (!articles.length) return null;
  const prefix = '<?xml version="1.0" encoding="UTF-8"?>\n';
  const href = path => esc(origin + path);
  const collectionPaths = ['/articles', ...articleCollections(manifest.siteId, registry).map(c => c.path)]
    .filter(path => collectionManifest(manifest, path, { registry, now }));
  const paths = ['/', ...collectionPaths, ...articles.map(article => article.href)];
  const notice = article => {
    let detail = article.subjectDate ?? article.place ?? '';
    if (article.startTime) {
      detail += ' ' + article.startTime;
      if (article.endTime) detail += ' to ' + (article.endDate && article.endDate !== article.subjectDate ? article.endDate + ' ' : '') + article.endTime;
      detail += ' (' + article.timeZone + ')';
    }
    if (article.endDate && article.endDate !== article.subjectDate && !article.endTime) detail += ' through ' + article.endDate;
    if (article.collection === 'event') detail += ' · ' + article.place;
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
