import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, readdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseCard, serializeCard } from '../src/model.js';
import { seedProduct, seedCards } from '../../../tools/pm/seed.mjs';

const repo = fileURLToPath(new URL('../../..', import.meta.url));
const newApp = join(repo, 'tools/scripts/new-app.mjs');
const sync = join(repo, 'tools/pm/sync.mjs');

function tempRepo() {
  const cwd = mkdtempSync(join(tmpdir(), 'new-app-pm-'));
  return cwd;
}

function run(script, args, cwd) {
  return spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
}

test('seedProduct vision is todo without a headline, and joins headline and idea when present', () => {
  const todo = seedProduct({ name: 'example.com', domain: 'example.com', source: 'example', status: 'coming-soon', todo: true });
  assert.match(todo, /## Vision\n\ntodo\n/);
  assert.doesNotMatch(todo.split('## Personas')[0], /coming soon|in development/i);
  const joined = seedProduct({
    name: 'Sample',
    domain: 'sample.com',
    source: 'sample',
    headline: 'Sample is coming soon',
    idea: 'sample.com is currently in development.',
  });
  assert.match(joined, /## Vision\n\nSample is coming soon\. sample\.com is currently in development\.\n/);
  const dotted = seedProduct({ name: 'Sample', domain: 'sample.com', headline: 'Hello.', idea: 'A thing.' });
  assert.match(dotted, /## Vision\n\nHello\. A thing\.\n/);
});

test('new-app example.com seeds product.md, cards/ and briefs/, and sync includes the app', () => {
  const cwd = tempRepo();
  try {
    const first = run(newApp, ['example.com'], cwd);
    assert.equal(first.status, 0, first.stderr || first.stdout);
    const pm = join(cwd, 'apps/example/pm');
    const contentPath = join(cwd, 'apps/example/content.json');
    const productPath = join(pm, 'product.md');
    const cardsDir = join(pm, 'cards');
    assert.equal(existsSync(join(pm, 'project.md')), false);
    assert.deepEqual(readdirSync(join(pm, 'briefs')), ['.gitkeep']);
    assert.equal(readFileSync(join(pm, 'briefs/.gitkeep'), 'utf8'), '');

    const content = JSON.parse(readFileSync(contentPath, 'utf8'));
    assert.equal(content.status, 'coming-soon');
    assert.equal(content.todo, true);
    assert.equal(content.headline, undefined);
    assert.equal(content.idea, undefined);
    assert.equal(readFileSync(productPath, 'utf8'), seedProduct(content));
    assert.match(readFileSync(productPath, 'utf8'), /## Vision\n\ntodo\n/);

    assert.deepEqual(readdirSync(cardsDir).sort(), ['T1.md', 'T2.md']);
    const byId = {};
    for (const c of seedCards('example')) {
      const text = readFileSync(join(cardsDir, `${c.id}.md`), 'utf8');
      const parsed = parseCard(text, { file: `${c.id}.md` });
      assert.deepEqual(parsed.errors, []);
      assert.equal(serializeCard(parsed.doc), text);
      assert.equal(text, serializeCard(c));
      byId[c.id] = parsed.doc;
    }
    assert.equal(byId.T1.status, 'accepted');
    assert.equal(byId.T1.title, 'Serve /pm from the example Worker (pmUpstream behind createPrivateGate)');
    assert.equal(byId.T1.props.epic, 'E1');
    assert.equal(byId.T1.props.roadmap, 'R2');
    assert.equal(byId.T1.props.size, 'S');
    assert.equal(byId.T2.status, 'proposed');
    assert.equal(byId.T2.title, 'First TPM pass: briefs from content.json and the README/PRD');
    assert.equal(byId.T2.props.epic, 'E1');
    assert.equal(byId.T2.props.roadmap, 'R2');
    assert.equal(byId.T2.props.size, 'S');
    const boardPath = join(cardsDir, 'T2.md');

    const productBefore = readFileSync(productPath, 'utf8');
    const boardBefore = readFileSync(boardPath, 'utf8');
    const contentBefore = readFileSync(contentPath, 'utf8');
    const changedProduct = productBefore.replace('todo', 'CHANGED VISION');
    const changedBoard = boardBefore.replace('size: S', 'size: L');
    const changedContent = contentBefore.replace('"todo": true', '"todo": false');
    writeFileSync(productPath, changedProduct);
    writeFileSync(boardPath, changedBoard);
    writeFileSync(contentPath, changedContent);
    writeFileSync(join(pm, 'briefs/keep-me.md'), 'leave this brief\n');
    const again = run(newApp, ['example.com'], cwd);
    assert.equal(again.status, 0, again.stderr || again.stdout);
    assert.match(again.stdout.replaceAll('\\', '/'), /keep\s+apps\/example\/pm\//);
    assert.equal(readFileSync(productPath, 'utf8'), changedProduct);
    assert.equal(readFileSync(boardPath, 'utf8'), changedBoard);
    assert.equal(readFileSync(contentPath, 'utf8'), changedContent);
    assert.equal(readFileSync(join(pm, 'briefs/keep-me.md'), 'utf8'), 'leave this brief\n');
    assert.equal(readFileSync(join(pm, 'briefs/.gitkeep'), 'utf8'), '');

    writeFileSync(productPath, productBefore);
    writeFileSync(boardPath, boardBefore);
    writeFileSync(contentPath, contentBefore);
    unlinkSync(join(pm, 'briefs/keep-me.md'));
    mkdirSync(join(cwd, 'pm'), { recursive: true });
    writeFileSync(join(cwd, 'pm/EPICS.md'), [
      '# Epics',
      '',
      '## Epics',
      '',
      '- [accepted] E1 — Product board and feature briefs on every app',
      '  - apps: all',
      '',
    ].join('\n'));
    mkdirSync(join(cwd, 'tools/repo-index'), { recursive: true });
    writeFileSync(join(cwd, 'tools/repo-index/build.mjs'), 'process.exit(0);\n');
    const synced = run(sync, [], cwd);
    assert.equal(synced.status, 0, `${synced.stderr}\n${synced.stdout}`);
    const rootBoard = readFileSync(join(cwd, 'BOARD.md'), 'utf8');
    assert.match(rootBoard, /\| example \|/);
    assert.match(rootBoard, /example\/T1 — Serve \/pm from the example Worker \(pmUpstream behind createPrivateGate\) \(epic E1\)/);
    assert.match(readFileSync(join(pm, 'pm.generated.js'), 'utf8'), /"app": "example"/);
    assert.match(readFileSync(join(pm, 'BOARD.md'), 'utf8'), /## Ready\n\n- T1 — Serve \/pm from the example Worker/, 'the generated board view');
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test('new-app keeps an existing content.json and seeds its headline and idea as the vision', () => {
  const cwd = tempRepo();
  try {
    const dir = join(cwd, 'apps/sample');
    mkdirSync(dir, { recursive: true });
    const content = {
      name: 'Sample',
      domain: 'sample.com',
      source: 'sample',
      status: 'coming-soon',
      headline: 'Sample is coming soon',
      idea: 'sample.com is currently in development.',
      theme: { accent: '#1d1d1f' },
    };
    const raw = JSON.stringify(content, null, 2) + '\n';
    writeFileSync(join(dir, 'content.json'), raw);
    const r = run(newApp, ['sample.com'], cwd);
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.match(r.stdout.replaceAll('\\', '/'), /keep\s+apps\/sample\/content\.json/);
    assert.equal(readFileSync(join(dir, 'content.json'), 'utf8'), raw);
    assert.equal(readFileSync(join(dir, 'pm/product.md'), 'utf8'), seedProduct(content));
    assert.equal(existsSync(join(dir, 'pm/project.md')), false);
    assert.equal(existsSync(join(dir, 'pm/briefs/.gitkeep')), true);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
