import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bnWorkspaceSection } from '../src/index.js';
import { bnWorkspaceSection as editorSection } from '../src/revision-editor.js';
import { bnWorkspaceSection as catalogSection } from '../src/catalog-workspace.js';

test('catalog and private editor share the exact native heading and opt-in fragment target', () => {
  assert.equal(catalogSection, bnWorkspaceSection);
  assert.equal(editorSection, bnWorkspaceSection);
  assert.equal(String(bnWorkspaceSection('Notes','Text')),
    '<section class="workspace-section"><h2>Notes</h2>Text</section>');
  assert.equal(String(bnWorkspaceSection('Review <work>','Detail & notes',{target:'review'})),
    '<section class="workspace-section"><h2 id="review" tabindex="-1">Review &lt;work&gt;</h2>Detail &amp; notes</section>');
});
