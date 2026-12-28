import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { refusal } from '../src/fsm.js';
import {
  DEFAULT_MODEL,
  validateLocalModel,
  sanitizeAgentEnv,
  classifyChangedFiles,
  evaluateCheckRuns,
  runLoop,
} from '../../../tools/pm/loop.mjs';

const REPO_ROOT = process.cwd();

/** Start a local HTTP mock Ollama server returning scripted responses per role/app. */
async function startMockOllama(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      const parsed = body ? JSON.parse(body) : {};
      requests.push({ method: req.method, url: req.url, body: parsed });
      const content = handler(parsed, requests.length - 1);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        model: parsed.model,
        message: { role: 'assistant', content: typeof content === 'string' ? content : JSON.stringify(content) },
        done: true,
      }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    host: 'http://127.0.0.1:' + port,
    requests,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/** Create a minimal, real git repo fixture with a bare origin, two PM apps (alpha, beta), and copied libs/pm + tools/pm. */
function makeGitFixture() {
  const base = mkdtempSync(join(tmpdir(), 'pm-loop-'));
  const origin = join(base, 'origin.git');
  const work = join(base, 'work');
  const bin = join(base, 'bin');
  mkdirSync(origin, { recursive: true });
  mkdirSync(work, { recursive: true });
  mkdirSync(bin, { recursive: true });

  execFileSync('git', ['init', '--bare', '-b', 'main', origin], { stdio: 'ignore' });
  execFileSync('git', ['init', '-b', 'main', work], { stdio: 'ignore' });
  execFileSync('git', ['config', 'user.name', 'Warren Dugan'], { cwd: work });
  execFileSync('git', ['config', 'user.email', '23459839+warrendugan@users.noreply.github.com'], { cwd: work });
  execFileSync('git', ['remote', 'add', 'origin', origin], { cwd: work });

  cpSync(join(REPO_ROOT, 'libs/pm/src'), join(work, 'libs/pm/src'), { recursive: true });
  cpSync(join(REPO_ROOT, 'libs/pm/agents'), join(work, 'libs/pm/agents'), { recursive: true });
  cpSync(join(REPO_ROOT, 'tools/pm'), join(work, 'tools/pm'), { recursive: true });
  mkdirSync(join(work, 'tools/repo-index'), { recursive: true });
  cpSync(join(REPO_ROOT, 'tools/repo-index/policy.mjs'), join(work, 'tools/repo-index/policy.mjs'));

  writeFileSync(join(work, '.gitignore'), 'BOARD.md\napps/*/pm/BOARD.md\napps/*/pm/pm.generated.js\npm/epics.generated.mjs\n');

  mkdirSync(join(work, 'pm'), { recursive: true });
  writeFileSync(join(work, 'pm/EPICS.md'), '# Epics\n\n## Epics\n\n- [accepted] E1 — Foundation\n  - apps: all\n');

  const seedApp = (app, cards) => {
    const dir = join(work, 'apps', app, 'pm');
    mkdirSync(join(dir, 'cards'), { recursive: true });
    mkdirSync(join(dir, 'briefs'), { recursive: true });
    writeFileSync(join(dir, 'product.md'), [
      '# ' + app + ' — Product',
      '',
      '## Vision',
      '',
      app + ' test product.',
      '',
      '## Roadmap',
      '',
      '- [accepted] R1 — Core',
      '',
    ].join('\n'));
    writeFileSync(join(dir, 'briefs/F1-core.md'), [
      '# F1 — Core brief',
      '',
      '- status: accepted',
      '- owner: tpm',
      '- tier: 1',
      '- worker: SEM +0',
      '- roadmap: R1',
      '- epic: E1',
      '- prs: ',
      '',
      '## Problem',
      '',
      'Problem text.',
      '',
      '## Users',
      '',
      'Users text.',
      '',
      '## Outcome',
      '',
      'Outcome text.',
      '',
      '## Scope',
      '',
      'In: core.',
      '',
      '## Acceptance criteria',
      '',
      '- [ ] Works end to end.',
      '',
      '## Metrics',
      '',
      'none',
      '',
      '## Links',
      '',
      '- tools/pm/loop.mjs',
      '',
    ].join('\n'));
    for (const [id, content] of Object.entries(cards)) {
      writeFileSync(join(dir, 'cards', id + '.md'), content);
    }
  };

  seedApp('alpha', {
    T1: ['# T1 — Ready task', '', '- status: accepted', '- brief: F1', '- epic: E1', '- roadmap: R1', '- size: S', '- priority: P1', ''].join('\n'),
    T2: ['# T2 — Paid vendor task', '', '- status: proposed', '- brief: F1', '- epic: E1', '- roadmap: R1', '- spend: yes', '- size: S', ''].join('\n'),
    T3: ['# T3 — Review task without PR', '', '- status: review', '- brief: F1', '- epic: E1', '- roadmap: R1', '- size: S', ''].join('\n'),
  });

  seedApp('beta', {
    T1: ['# T1 — Beta ready task', '', '- status: accepted', '- brief: F1', '- epic: E1', '- roadmap: R1', '- size: S', ''].join('\n'),
  });

  execFileSync('git', ['add', '-A'], { cwd: work });
  execFileSync('git', ['commit', '-m', 'init fixture'], { cwd: work, stdio: 'ignore' });
  execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: work, stdio: 'ignore' });

  return { base, origin, work, bin, cleanup: () => rmSync(base, { recursive: true, force: true }) };
}

/** Install a stub gh CLI in fixture.bin that logs calls and serves scripted responses. */
function installStubGh(bin, stateFile, scriptConfig) {
  writeFileSync(stateFile, JSON.stringify({ calls: [], polls: 0, ...scriptConfig }, null, 2));
  const ghPath = join(bin, 'gh');
  const ghScript = [
    '#!/usr/bin/env node',
    "import { readFileSync, writeFileSync } from 'node:fs';",
    'const stateFile = ' + JSON.stringify(stateFile) + ';',
    'const args = process.argv.slice(2);',
    "const state = JSON.parse(readFileSync(stateFile, 'utf8'));",
    'state.calls.push(args);',
    "if (args[0] === 'pr' && args[1] === 'list') {",
    "  const headIdx = args.indexOf('--head');",
    "  const head = headIdx >= 0 ? args[headIdx + 1] : '';",
    '  const open = (state.openPrs || []).filter((p) => p.head === head);',
    '  writeFileSync(stateFile, JSON.stringify(state, null, 2));',
    '  console.log(JSON.stringify(open.map(({ number, url }) => ({ number, url }))));',
    '  process.exit(0);',
    '}',
    "if (args[0] === 'pr' && args[1] === 'create') {",
    "  const headIdx = args.indexOf('--head');",
    "  const head = headIdx >= 0 ? args[headIdx + 1] : '';",
    '  const num = state.nextPrNumber || 100;',
    '  state.nextPrNumber = num + 1;',
    "  const url = 'https://github.com/DuganLabs/public/pull/' + num;",
    '  state.openPrs = [...(state.openPrs || []), { head, number: num, url }];',
    '  writeFileSync(stateFile, JSON.stringify(state, null, 2));',
    '  console.log(url);',
    '  process.exit(0);',
    '}',
    "if (args[0] === 'api' && args[1]?.includes('/check-runs')) {",
    "  const seq = state.checkRunSequence || [[{ name: 'verify', status: 'completed', conclusion: 'success' }]];",
    '  const idx = Math.min(state.polls || 0, seq.length - 1);',
    '  state.polls = (state.polls || 0) + 1;',
    '  writeFileSync(stateFile, JSON.stringify(state, null, 2));',
    '  console.log(JSON.stringify({ check_runs: seq[idx] }));',
    '  process.exit(0);',
    '}',
    "if (args[0] === 'pr' && args[1] === 'merge') {",
    '  state.merges = [...(state.merges || []), args];',
    '  writeFileSync(stateFile, JSON.stringify(state, null, 2));',
    "  console.log('merged');",
    '  process.exit(0);',
    '}',
    'writeFileSync(stateFile, JSON.stringify(state, null, 2));',
    "console.error('unexpected gh args:', args.join(' '));",
    'process.exit(1);',
  ].join('\n');
  writeFileSync(ghPath, ghScript);
  chmodSync(ghPath, 0o755);
}

test('AC1: validateLocalModel allows ollama:* and refuses openrouter:* or empty', () => {
  assert.match(DEFAULT_MODEL, /^ollama:.+/);
  assert.equal(validateLocalModel('ollama:qwen3:14b'), 'ollama:qwen3:14b');
  assert.equal(validateLocalModel('ollama:gemma4:26b-a4b'), 'ollama:gemma4:26b-a4b');
  assert.throws(() => validateLocalModel('openrouter:deepseek/deepseek-chat'), /local ollama/);
  assert.throws(() => validateLocalModel('none'), /local ollama/);
  assert.throws(() => validateLocalModel('ollama:'), /local ollama/);
});

test('AC1: sanitizeAgentEnv strips OPENROUTER_API_KEY and normalizes OLLAMA_HOST', () => {
  const env = sanitizeAgentEnv({ PATH: '/usr/bin', OPENROUTER_API_KEY: 'sk-secret', OLLAMA_HOST: '127.0.0.1:11434' });
  assert.equal('OPENROUTER_API_KEY' in env, false);
  assert.equal(env.OLLAMA_HOST, 'http://127.0.0.1:11434');
  const env2 = sanitizeAgentEnv({ PATH: '/usr/bin' });
  assert.equal(env2.OLLAMA_HOST, 'http://127.0.0.1:11434');
});

test('AC1 + AC2: dry-run calls status -> tpm -> sem via OLLAMA_HOST, never OpenRouter, and enforces <=10, refusal(), spend:yes, done proof', async () => {
  const fix = makeGitFixture();
  const mock = await startMockOllama((req) => {
    const userMsg = req.messages?.[1]?.content ?? '';
    const isTpm = userMsg.includes('Kinds you may add: roadmap, metric, brief');
    if (isTpm) {
      return [
        { op: 'move', id: 'T2', to: 'accepted', note: 'try spend' },
        ...Array.from({ length: 11 }, (_, i) => ({ op: 'add', kind: 'roadmap', title: 'Item ' + (i + 1) })),
      ];
    }
    return [
      { op: 'move', id: 'T3', to: 'done', note: 'no pr' },
      { op: 'move', id: 'T2', to: 'accepted', note: 'wrong lane' },
      { op: 'move', id: 'T1', to: 'in_progress', note: 'start' },
    ];
  });

  try {
    const res = await runLoop({
      root: fix.work,
      apps: ['alpha'],
      model: 'ollama:qwen3:14b',
      dryRun: true,
      skipRepoIndex: true,
      env: { ...process.env, OLLAMA_HOST: mock.host, OPENROUTER_API_KEY: 'sk-must-not-be-read' },
    });

    assert.equal(res.apps.length, 1);
    const appRes = res.apps[0];
    assert.equal(appRes.app, 'alpha');
    assert.equal(appRes.dryRun, true);
    assert.ok(appRes.status && typeof appRes.status === 'object', 'status ran');
    assert.equal(mock.requests.length, 2);
    assert.equal(mock.requests[0].url, '/api/chat');
    assert.equal(mock.requests[0].body.model, 'qwen3:14b');
    assert.match(mock.requests[0].body.messages[1].content, /Kinds you may add: roadmap, metric, brief/);
    assert.match(mock.requests[1].body.messages[1].content, /Kinds you may add: milestone, task/);

    assert.equal(appRes.tpm.applied.length + appRes.tpm.rejected.length, 10);
    const spendRej = appRes.tpm.rejected.find((r) => r.proposal.id === 'T2');
    assert.ok(spendRej, 'spend: yes move rejected');
    const expectedSpendWhy = refusal({ id: 'T2', status: 'proposed', props: { spend: 'yes' } }, 'accepted', { role: 'tpm' });
    assert.ok(spendRej.why.includes(expectedSpendWhy), 'expected refusal string for spend: yes');

    const doneRej = appRes.sem.rejected.find((r) => r.proposal.id === 'T3');
    assert.ok(doneRej, 'done without pr rejected');
    const expectedDoneWhy = refusal({ id: 'T3', status: 'review', props: {} }, 'done', { role: 'sem' });
    assert.ok(doneRej.why.includes(expectedDoneWhy), 'expected refusal string for done without pr');

    const laneRej = appRes.sem.rejected.find((r) => r.proposal.id === 'T2');
    assert.ok(laneRej, 'sem -> accepted rejected');
    const expectedLaneWhy = refusal({ id: 'T2', status: 'proposed', props: { spend: 'yes' } }, 'accepted', { role: 'sem' });
    assert.ok(laneRej.why.includes(expectedLaneWhy), 'expected refusal string for sem -> accepted');

    const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: fix.work, encoding: 'utf8' }).trim();
    assert.equal(dirty, '');
  } finally {
    await mock.close();
    fix.cleanup();
  }
});

test('AC3 + AC4: unchanged app opens NO PR; changed app opens exactly ONE PR touching only its own PM files, and reuses it on repeat run', async () => {
  const fix = makeGitFixture();
  const stateFile = join(fix.base, 'gh-state.json');
  installStubGh(fix.bin, stateFile, { openPrs: [], nextPrNumber: 42 });

  const mock = await startMockOllama((req) => {
    const userMsg = req.messages?.[1]?.content ?? '';
    const isAlpha = userMsg.includes('App: alpha.');
    const isSem = userMsg.includes('Kinds you may add: milestone, task');
    if (isAlpha && isSem) {
      return [{ op: 'move', id: 'T1', to: 'in_progress', note: 'scheduled pickup' }];
    }
    return [];
  });

  const env = { ...process.env, PATH: fix.bin + ':' + process.env.PATH, OLLAMA_HOST: mock.host, OPENROUTER_API_KEY: 'sk-ignored' };

  try {
    const res1 = await runLoop({
      root: fix.work,
      model: 'ollama:qwen3:14b',
      dryRun: false,
      merge: false,
      repo: 'DuganLabs/public',
      skipRepoIndex: true,
      env,
    });

    const alpha1 = res1.apps.find((a) => a.app === 'alpha');
    const beta1 = res1.apps.find((a) => a.app === 'beta');

    assert.equal(beta1.changed, false);
    assert.equal(beta1.pr, null);

    assert.equal(alpha1.changed, true);
    assert.equal(alpha1.pr.number, 42);
    assert.equal(alpha1.pr.created, true);
    assert.ok(alpha1.files.includes('apps/alpha/pm/cards/T1.md'));
    assert.ok(alpha1.files.every((f) => f.startsWith('apps/alpha/pm/') && !f.endsWith('BOARD.md') && !f.endsWith('pm.generated.js')));

    const diffFiles = execFileSync('git', ['diff', '--name-only', 'main..origin/pm/loop-alpha'], { cwd: fix.work, encoding: 'utf8' }).trim().split('\n');
    assert.ok(diffFiles.includes('apps/alpha/pm/cards/T1.md'));
    assert.ok(diffFiles.every((f) => f.startsWith('apps/alpha/pm/') && !f.endsWith('BOARD.md') && !f.endsWith('pm.generated.js')));
    const refs = execFileSync('git', ['ls-remote', '--heads', 'origin'], { cwd: fix.work, encoding: 'utf8' });
    assert.match(refs, /refs\/heads\/pm\/loop-alpha/);
    assert.doesNotMatch(refs, /refs\/heads\/pm\/loop-beta/);

    const res2 = await runLoop({
      root: fix.work,
      apps: ['alpha'],
      model: 'ollama:qwen3:14b',
      dryRun: false,
      merge: false,
      repo: 'DuganLabs/public',
      skipRepoIndex: true,
      env,
    });
    assert.equal(res2.apps[0].pr.number, 42);
    assert.equal(res2.apps[0].pr.created, false);
    const ghState = JSON.parse(readFileSync(stateFile, 'utf8'));
    const createCalls = ghState.calls.filter((c) => c[0] === 'pr' && c[1] === 'create');
    assert.equal(createCalls.length, 1, 'at most one PR created for alpha');
  } finally {
    await mock.close();
    fix.cleanup();
  }
});

test('AC4 guard: classifyChangedFiles detects cross-app PM edits and ignores generated paths', () => {
  const res = classifyChangedFiles('alpha', [
    'apps/alpha/pm/cards/T1.md',
    'apps/alpha/pm/BOARD.md',
    'apps/beta/pm/cards/T9.md',
    'BOARD.md',
    'repo-index/index.json',
    'repo-index/symbols.tsv',
    'repo-index/README.md',
  ]);
  assert.deepEqual(res.appPmFiles, ['apps/alpha/pm/cards/T1.md']);
  assert.deepEqual(res.otherAppPmFiles, ['apps/beta/pm/cards/T9.md']);
  assert.deepEqual(res.repoIndexFiles, []);
  assert.deepEqual(res.otherFiles, ['repo-index/README.md']);
});

test('AC5: evaluateCheckRuns and --merge leave PR open on red CI and squash-merge only on green CI', async () => {
  assert.equal(evaluateCheckRuns([]).state, 'pending');
  assert.equal(evaluateCheckRuns([{ name: 'verify', status: 'in_progress', conclusion: null }]).state, 'pending');
  assert.equal(evaluateCheckRuns([{ name: 'verify', status: 'completed', conclusion: 'failure' }]).state, 'failed');
  assert.equal(evaluateCheckRuns([
    { name: 'verify', status: 'completed', conclusion: 'success' },
    { name: 'other', status: 'completed', conclusion: 'cancelled' },
  ]).state, 'failed');
  assert.equal(evaluateCheckRuns([
    { name: 'verify', status: 'completed', conclusion: 'success' },
    { name: 'other', status: 'completed', conclusion: 'skipped' },
  ]).state, 'green');

  const fixFail = makeGitFixture();
  const stateFail = join(fixFail.base, 'gh-fail.json');
  installStubGh(fixFail.bin, stateFail, {
    openPrs: [],
    nextPrNumber: 55,
    checkRunSequence: [[{ name: 'verify', status: 'completed', conclusion: 'failure' }]],
  });
  const mock = await startMockOllama((req) => {
    const userMsg = req.messages?.[1]?.content ?? '';
    return userMsg.includes('Kinds you may add: milestone, task')
      ? [{ op: 'move', id: 'T1', to: 'in_progress', note: 'go' }]
      : [];
  });

  try {
    const rFail = await runLoop({
      root: fixFail.work,
      apps: ['alpha'],
      model: 'ollama:qwen3:14b',
      dryRun: false,
      merge: true,
      repo: 'DuganLabs/public',
      ciPollMs: 5,
      ciTimeoutMs: 500,
      skipRepoIndex: true,
      env: { ...process.env, PATH: fixFail.bin + ':' + process.env.PATH, OLLAMA_HOST: mock.host },
    });
    assert.equal(rFail.apps[0].ci, 'failed');
    assert.equal(rFail.apps[0].merged, false);
    const failState = JSON.parse(readFileSync(stateFail, 'utf8'));
    assert.equal((failState.merges || []).length, 0, 'must NOT merge when CI fails');

    const fixPass = makeGitFixture();
    const statePass = join(fixPass.base, 'gh-pass.json');
    installStubGh(fixPass.bin, statePass, {
      openPrs: [],
      nextPrNumber: 56,
      checkRunSequence: [
        [{ name: 'verify', status: 'in_progress', conclusion: null }],
        [{ name: 'verify', status: 'completed', conclusion: 'success' }],
      ],
    });
    try {
      const rPass = await runLoop({
        root: fixPass.work,
        apps: ['alpha'],
        model: 'ollama:qwen3:14b',
        dryRun: false,
        merge: true,
        repo: 'DuganLabs/public',
        ciPollMs: 5,
        ciTimeoutMs: 2000,
        skipRepoIndex: true,
        env: { ...process.env, PATH: fixPass.bin + ':' + process.env.PATH, OLLAMA_HOST: mock.host },
      });
      assert.equal(rPass.apps[0].ci, 'green');
      assert.equal(rPass.apps[0].merged, true);
      const passState = JSON.parse(readFileSync(statePass, 'utf8'));
      assert.equal(passState.merges.length, 1);
      assert.ok(passState.merges[0].includes('--squash'));
      assert.ok(passState.merges[0].includes('--match-head-commit'));
      assert.ok(passState.merges[0].includes('--delete-branch'));
    } finally {
      fixPass.cleanup();
    }
  } finally {
    await mock.close();
    fixFail.cleanup();
  }
});
