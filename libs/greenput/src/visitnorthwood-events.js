// Narrow VisitNorthwood event collection, derived from immutable reviewed
// article data. It neither invents a local zone nor writes at midnight.
import { eventDay, timingIssue, timingFields } from './event-calendar.js';
import { tenantExperience } from './experiences.js';

export const EVENT_LIMITS = Object.freeze({
  subjectDate: 10, place: 120, source: 512, endDate: 10,
  startTime: 5, endTime: 5, timeZone: 64,
});

const plain = (value, limit) => typeof value === 'string' && value.trim() &&
  value.length <= limit && !/[<>\x00-\x1f\uFFFE\uFFFF]/.test(value);

export function eventDetails(fields) {
  const data = {};
  for (const [key, limit] of Object.entries(EVENT_LIMITS)) {
    if (fields[key] === undefined || fields[key] === '') continue;
    if (!plain(fields[key], limit)) return null;
    data[key] = fields[key].trim();
  }
  if (!data.subjectDate || !data.place || !data.source ||
      timingIssue({ ...data, collection: 'event' })) return null;
  try {
    const source = new URL(data.source);
    if (source.protocol !== 'https:' || source.username || source.password || source.search || source.hash)
      return null;
  } catch { return null; }
  return { collection: 'event', ...data };
}

// Do not expose manually authored, held, malformed or unsupported records
// as event rows. The publication editor separately checks the full revision.
export function visitNorthwoodEvent(page) {
  if (!page || !/^\/articles\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(page.path) ||
      page.template !== 'LandingPage' || page.meta?.noindex || page.meta?.editorialHold ||
      page.sections?.length !== 1 || page.sections[0]?.type !== 'article') return null;
  const props = page.sections[0].props;
  if (props?.collection !== 'event' || !plain(props.title, 120) ||
      !plain(props.author, 80) || !plain(props.category, 60) || !plain(props.summary, 260) ||
      !Array.isArray(props.paragraphs) || !props.paragraphs.length ||
      props.paragraphs.some(text => !plain(text, 6000))) return null;
  const details = eventDetails(props);
  if (!details || Object.keys(props).some(key => ![
      'title','author','category','summary','paragraphs','collection', ...Object.keys(EVENT_LIMITS),
    ].includes(key))) return null;
  if (Object.keys(EVENT_LIMITS).some(key => Object.hasOwn(props, key) && details[key] !== props[key])) return null;
  return { href: page.path, title: props.title, summary: props.summary, ...details };
}

export function eventCollectionManifest(manifest, { registry, now = Date.now(), preview = false, records } = {}) {
  const tenant = tenantExperience('visitnorthwood', registry);
  if (manifest?.siteId !== 'visitnorthwood' || !tenant || tenant.domain !== 'visitnorthwood.com' ||
      !tenant.capabilities.includes('editorial') || !tenant.capabilities.includes('events') ||
      manifest.pages.some(page => page.path === '/events')) return null;
  const events = records ?? manifest.pages.map(visitNorthwoodEvent).filter(Boolean);
  if (!events.length) return null;
  const zone = tenant.eventTimeZone ?? 'UTC';
  const description = events.some(item => item.timeZone)
    ? 'Timed events follow the zone shown. Dates without times use ' + zone + '. Check the source for updates.'
    : 'Dates are grouped by day in ' + zone + '. Check the source for local times and updates.';
  const days = new Map(), upcoming = [], past = [];
  const lastDay = item => item.endDate || item.subjectDate;
  for (const item of events) {
    const local = item.timeZone || zone;
    if (!days.has(local)) days.set(local, eventDay(local, now));
    (lastDay(item) < days.get(local) ? past : upcoming).push(item);
  }
  const byTitle = (a, b) => a.title.localeCompare(b.title, 'en') || a.href.localeCompare(b.href, 'en');
  upcoming.sort((a, b) => a.subjectDate.localeCompare(b.subjectDate) ||
    (a.startTime || '').localeCompare(b.startTime || '') || byTitle(a,b));
  past.sort((a, b) => lastDay(b).localeCompare(lastDay(a)) ||
    b.subjectDate.localeCompare(a.subjectDate) || byTitle(a,b));
  const sections = [];
  for (const [id, heading, items] of [['upcoming', 'Today and upcoming', upcoming], ['past', 'Past events', past]]) {
    if (!items.length) continue;
    sections.push({ id, type: 'article-list', props: {
      ...(sections.length ? {} : { pageTitle: 'Events', description }),
      grouped: true, heading, items: items.map(({ href, title, summary, subjectDate, place, ...rest }) => ({
        href: (preview ? '/preview' : '') + href, title, summary, subjectDate, place,
        ...Object.fromEntries(timingFields.filter(key => Object.hasOwn(rest, key)).map(key => [key, rest[key]])),
      })),
    } });
  }
  return { ...manifest, pages: [...manifest.pages, {
    path: '/events', template: 'LandingPage', meta: { title: 'Events', description }, sections,
  }] };
}
