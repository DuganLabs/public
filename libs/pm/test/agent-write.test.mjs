// duganlabs T64 / brief F36: agent.mjs --write must never empty or shorten a brief or card file.
// Each test runs the real CLI on a fixture copy of the repo's PM files (apps/*/pm, pm/, tools/pm, libs/pm).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, readdirSync, rmSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = fileURLToPath(new URL('../../..', import.meta.url));
const F4 = 'apps/duganlabs/pm/briefs/F4-serve-pm-on-the-other-10-domain-apps.md';
const CARD = 'apps/duganlabs/pm/cards/T64.md';

function fixture() {
  const cwd = mkdtempSync(join(tmpdir(), 'agent-write-'));
  for (const d of ['tools/pm', 'libs/pm', 'pm']) cpSync(join(repo, d), join(cwd, d), { recursive: true });
  for (const app of readdirSync(join(repo, 'apps'))) {
    const src = join(repo, 'apps', app, 'pm');
    if (existsSync(join(src, 'product.md'))) cpSync(src, join(cwd, 'apps', app, 'pm'), { recursive: true });
  }
  writeFileSync(join(cwd, 'package.json'), '{"type":"module"}\n');
  return cwd;
}

function snapshot(cwd) {
  const out = new Map();
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/[\\/]pm[\\/](cards|briefs)[\\/].+\.md$/.test(p) || p.endsWith('product.md')) out.set(p.slice(cwd.length + 1).split('\\').join('/'), readFileSync(p));
    }
  };
  walk(join(cwd, 'apps'));
  return out;
}

function changedKeys(before, after) {
  return [...after.keys()].filter((k) => !before.get(k)?.equals(after.get(k))).sort();
}

function agent(cwd, reply, ...args) {
  writeFileSync(join(cwd, 'reply.json'), JSON.stringify(reply));
  return spawnSync(process.execPath, [join(cwd, 'tools/pm/agent.mjs'), 'duganlabs', 'propose', '--role', 'sem', '--reply', 'reply.json', '--write', ...args], { cwd, encoding: 'utf8' });
}

const moveCard = [{ op: 'move', id: 'T64', to: 'in_progress', note: 'T64 test' }];
// The card under test must start in Ready whatever the live board says today.
function readyCard(cwd) {
  const f = join(cwd, CARD);
  writeFileSync(f, readFileSync(f, 'utf8').replace(/^- status: .*$/m, '- status: accepted'));
}
const moveF4 = [{ op: 'move', id: 'F4', to: 'in_progress', note: 'T64 test' }];

function stubSerializer(cwd, body) {
  const model = join(cwd, 'libs/pm/src/model.js');
  const src = readFileSync(model, 'utf8');
  assert.match(src, /export function serializeBrief\(b\) \{/);
  writeFileSync(model, src.replace(/export function serializeBrief\(b\) \{/, 'export function serializeBrief(b) { ' + body));
}

test('a normal --write move changes only the moved card and leaves every brief byte-identical', () => {
  const cwd = fixture();
  readyCard(cwd);
  try {
    const before = snapshot(cwd);
    assert.ok(before.has(F4) && before.has(CARD), 'fixture snapshot sees briefs and cards');
    const r = agent(cwd, moveCard);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(changedKeys(before, snapshot(cwd)), [CARD]);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

test('CRLF working copy: --write does not rewrite untouched briefs or cards to LF', () => {
  const cwd = fixture();
  readyCard(cwd);
  try {
    for (const sub of ['briefs', 'cards']) {
      const d = join(cwd, 'apps/duganlabs/pm', sub);
      for (const f of readdirSync(d)) writeFileSync(join(d, f), readFileSync(join(d, f), 'utf8').replace(/\r\n/g, '\n').replace(/\n/g, '\r\n'));
    }
    const before = snapshot(cwd);
    const r = agent(cwd, moveCard);
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(changedKeys(before, snapshot(cwd)), [CARD]);
    assert.ok(readFileSync(join(cwd, CARD), 'utf8').includes('\r\n'), 'moved card keeps CRLF');
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

test('an interrupted write never leaves a brief empty or partial (atomic temp file + rename)', () => {
  const cwd = fixture();
  try {
    const before = readFileSync(join(cwd, F4));
    // Preload: the first write into a briefs/ file gets only its first bytes, then the process dies.
    const preload = join(cwd, 'interrupt.mjs');
    writeFileSync(preload, [
      "import fs from 'node:fs';",
      "import { syncBuiltinESMExports } from 'node:module';",
      "let hit = false;",
      "const die = () => { hit = true; fs.writeSync(2, 'PRELOAD: interrupted a brief write\\n'); process.kill(process.pid, 'SIGKILL'); };",
      "const isBrief = (p) => String(p).split('\\\\').join('/').includes('/briefs/');",
      "const ow = fs.writeFileSync;",
      "fs.writeFileSync = function (p, d, ...a) { if (!hit && isBrief(p)) { ow.call(this, p, String(d).slice(0, 7)); die(); } return ow.call(this, p, d, ...a); };",
      "const oopen = fs.openSync;",
      "const fds = new Map();",
      "fs.openSync = function (p, ...a) { const fd = oopen.call(this, p, ...a); if (isBrief(p)) fds.set(fd, p); return fd; };",
      "const ows = fs.writeSync;",
      "fs.writeSync = function (fd, d, ...a) { if (!hit && fds.has(fd)) { const r = ows.call(this, fd, d, 0, 7); die(); return r; } return ows.call(this, fd, d, ...a); };",
      "syncBuiltinESMExports();",
      "",
    ].join('\n'));
    writeFileSync(join(cwd, 'reply.json'), JSON.stringify(moveF4));
    const r = spawnSync(process.execPath, ['--import', pathToFileURL(preload).href, join(cwd, 'tools/pm/agent.mjs'), 'duganlabs', 'propose', '--role', 'sem', '--reply', 'reply.json', '--write'], { cwd, encoding: 'utf8' });
    assert.match(r.stderr, /PRELOAD: interrupted a brief write/, 'the preload must actually interrupt a brief write: ' + r.stderr);
    const after = readFileSync(join(cwd, F4));
    assert.ok(after.length > 0, 'F4 brief was emptied by the interrupted write');
    assert.ok(after.equals(before), 'F4 brief changed or was truncated by the interrupted write (' + before.length + ' -> ' + after.length + ' bytes)');
    // A killed process cannot clean up; a leftover temp file is inert (not *.md, so readers ignore it).
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

test('refuses to write a brief whose serialized output is empty, names the file, exits non-zero, writes nothing', () => {
  const cwd = fixture();
  readyCard(cwd);
  try {
    stubSerializer(cwd, "if (b.id === 'F4') return '';");
    const before = snapshot(cwd);
    const r = agent(cwd, moveCard);
    assert.notEqual(r.status, 0, 'empty brief output must fail');
    assert.match(r.stderr, /F4-serve-pm-on-the-other-10-domain-apps\.md: refusing to write empty content/);
    assert.deepEqual(changedKeys(before, snapshot(cwd)), [], 'nothing is written when a write is refused');
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

test('refuses to shrink a brief the proposal did not edit; --allow-shrink permits it', () => {
  const cwd = fixture();
  readyCard(cwd);
  try {
    // Trailing blank lines are dropped by serializeBrief, so the untouched F5 would be rewritten shorter.
    const f5name = readdirSync(join(cwd, 'apps/duganlabs/pm/briefs')).find((f) => f.startsWith('F5-'));
    writeFileSync(join(cwd, 'apps/duganlabs/pm/briefs', f5name), readFileSync(join(cwd, 'apps/duganlabs/pm/briefs', f5name), 'utf8') + '\n'.repeat(6));
    const f5 = readdirSync(join(cwd, 'apps/duganlabs/pm/briefs')).find((f) => f.startsWith('F5-'));
    const f5Path = 'apps/duganlabs/pm/briefs/' + f5;
    const before = snapshot(cwd);
    const r = agent(cwd, moveCard);
    assert.notEqual(r.status, 0, 'shrunk brief output must fail');
    assert.ok(r.stderr.includes(f5 + ': refusing to shrink'), r.stderr);
    assert.deepEqual(changedKeys(before, snapshot(cwd)), [], 'nothing is written when a write is refused');
    const ok = agent(cwd, moveCard, '--allow-shrink');
    assert.equal(ok.status, 0, ok.stderr);
    assert.ok(statSync(join(cwd, f5Path)).size < before.get(f5Path).length, 'allow-shrink wrote the shorter brief');
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

test('a brief the proposal intentionally moves may get shorter (in_progress -> review shortens the status line)', () => {
  const cwd = fixture();
  try {
    const f4 = join(cwd, F4);
    writeFileSync(f4, readFileSync(f4, 'utf8').replace('- status: accepted', '- status: in_progress'));
    const before = snapshot(cwd);
    const r = agent(cwd, [{ op: 'move', id: 'F4', to: 'review', note: 'T64 test' }]);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /"to": "review"/);
    const after = snapshot(cwd);
    assert.deepEqual(changedKeys(before, after), [F4]);
    assert.ok(after.get(F4).length <= before.get(F4).length + 200);
    assert.match(after.get(F4).toString(), /- status: review/);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

test('dry run: every brief and card in the repo round-trips byte for byte', async () => {
  const { readApp, pmApps } = await import('../../../tools/pm/lib.mjs');
  const { serializeBrief, serializeCard } = await import('../src/model.js');
  let n = 0;
  for (const app of pmApps(repo)) {
    const pm = readApp(app, { root: repo });
    for (const b of pm.briefs) { n++; assert.equal(serializeBrief(b), readFileSync(join(repo, 'apps', app, 'pm/briefs', b.file), 'utf8'), app + '/' + b.file); }
    for (const c of pm.project.backlog) {
      const f = join(repo, 'apps', app, 'pm/cards', c.id + '.md');
      if (existsSync(f)) { n++; assert.equal(serializeCard(c), readFileSync(f, 'utf8'), app + '/' + c.id); }
    }
  }
  assert.ok(n > 100, 'checked ' + n);
});
