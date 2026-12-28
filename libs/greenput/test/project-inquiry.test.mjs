import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEditorialArticle } from '../src/editorial-collections.js';
import { PROJECT_INQUIRY, publicProject } from '../src/project-inquiry.js';

const project = { slug:'sample', title:'Sample project', author:'Sample author', category:'Examples',
  summary:'Local example.', body:'Synthetic text only.', source:'https://example.org/sample',
  collection:'project', subjectDate:'2025-01-01' };
const article = fields => makeEditorialArticle({ ...project, ...fields }, 'warrendugan');
const home = { path:'/', meta:{} };
const manifest = (...pages) => ({ siteId:'warrendugan', pages:[home,...pages] });
const now = Date.parse('2026-01-01T12:00Z');
const select = value => publicProject(value, 'sample', { now });

test('project inquiry follows the listed current collection and restores the original title after rollback', () => {
  const original = manifest(article({}));
  assert.deepEqual(select(original), {slug:'sample',title:'Sample project'});
  assert.deepEqual(select(manifest(article({ title:'Updated project' }))), {slug:'sample',title:'Updated project'});
  assert.equal(select(manifest(article({ collection:'', subjectDate:'' }))), null);
  assert.equal(select(manifest()), null);
  assert.equal(select(manifest(article({ listing:'unlisted' }))), null);
  assert.equal(select(manifest(article({ release:'2096-01-01T12:00' }))), null);
  const held = article({}); held.meta.editorialHold = true;
  assert.equal(select(manifest(held)), null);
  assert.equal(select(manifest(article({}), {path:'/projects'})), null);
  assert.equal(select({...original, pages:[{...home,meta:{noindex:true}},article({})]}), null);
  assert.equal(select({...original, siteId:'boxsized'}), null);
  assert.deepEqual(select(original), {slug:'sample',title:'Sample project'});
  assert.equal(PROJECT_INQUIRY.purpose,'project_inquiry');
});
