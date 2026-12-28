// Dedicated project inquiry policy. Nothing in a project selects a different
// form destination or grants subscription/marketing consent.
import { ARTICLE_LIMITS, collectionManifest, editorialRecord } from './editorial-collections.js';

export const PROJECT_INQUIRY = Object.freeze({
  purpose: 'project_inquiry', version: 'project-inquiry-v1',
  statement: 'I agree that WarrenDugan may review my question and use my email address only to respond to this project inquiry.',
  questionLimit: 800,
});

// Resolve only published, listed project membership through the same current
// collection and article projection used by the public editorial renderer.
// Callers must independently establish that this is the active release.
export function publicProject(manifest, slug, { now = Date.now() } = {}) {
  if (manifest?.siteId !== 'warrendugan' || typeof slug !== 'string' || slug.length > ARTICLE_LIMITS.slug
      || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  const href = '/articles/' + slug;
  const pages = manifest.pages.filter(page => page.path === href);
  if (pages.length !== 1) return null;
  const record = editorialRecord(pages[0], manifest.siteId, { now, listed: true, manifest });
  if (record?.collection !== 'project') return null;
  const collection = collectionManifest(manifest, '/projects', { now });
  const items = collection?.pages.find(page => page.path === '/projects')?.sections[0]?.props?.items;
  if (!Array.isArray(items) || items.filter(item => item.href === href).length !== 1) return null;
  return { slug, title: record.title };
}
