// duganlabs T15 / brief F13: fixture-backed tests for the read-only local-model memory & eval collector.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LOCAL_MODEL_SCHEMA,
  RECORDED_EVAL_SUMMARY,
  parseOllamaPs,
  parseOllamaList,
  parseNvidiaSmi,
  parseOsMemory,
  collectLocalModelSnapshot,
  renderLocalModelReport,
} from '../src/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX = join(HERE, 'fixtures');
const readFix = (name) => readFileSync(join(FIX, name), 'utf8');

const PS_FIX = readFix('local-models-ollama-ps.txt');
const LIST_FIX = readFix('local-models-ollama-list.txt');
const SMI_FIX = readFix('local-models-nvidia-smi.csv');

test('parseOllamaPs parses fixture rows and handles empty/header-only output', () => {
  const rows = parseOllamaPs(PS_FIX);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    name: 'gemma4:12b',
    id: 'a1b2c3d4e5f6',
    sizeBytes: 8400000000,
    sizeRaw: '8.4 GB',
    processor: '100% GPU',
    until: '4 minutes from now',
  });
  assert.equal(rows[1].name, 'qwen3-coder:30b');
  assert.equal(rows[1].sizeBytes, 19000000000);
  assert.equal(rows[1].processor, '60%/40% CPU/GPU');
  assert.equal(rows[1].until, 'Forever');

  assert.deepEqual(parseOllamaPs(''), []);
  assert.deepEqual(parseOllamaPs('   \n  '), []);
  assert.deepEqual(parseOllamaPs('NAME   ID   SIZE   PROCESSOR   UNTIL\n'), []);
});

test('parseOllamaList parses fixture rows and handles empty/header-only output', () => {
  const rows = parseOllamaList(LIST_FIX);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    name: 'gemma4:12b',
    id: 'a1b2c3d4e5f6',
    sizeBytes: 7200000000,
    sizeRaw: '7.2 GB',
    modified: '2 days ago',
  });
  assert.equal(rows[1].name, 'qwen3-coder:30b');
  assert.equal(rows[1].sizeBytes, 18500000000);
  assert.equal(rows[1].modified, '5 days ago');

  assert.deepEqual(parseOllamaList(''), []);
  assert.deepEqual(parseOllamaList('NAME   ID   SIZE   MODIFIED\n'), []);
});

test('parseNvidiaSmi parses CSV fixture with optional utilization and handles empty cleanly', () => {
  const res = parseNvidiaSmi(SMI_FIX);
  assert.equal(res.gpus.length, 1);
  assert.deepEqual(res.gpus[0], {
    name: 'NVIDIA GeForce RTX 5070',
    memoryUsedMb: 8420,
    memoryTotalMb: 12227,
    memoryFreeMb: 3807,
    utilizationPct: 42,
  });

  const threeCol = parseNvidiaSmi('NVIDIA RTX 4090, 1024, 24576');
  assert.equal(threeCol.gpus[0].utilizationPct, null);
  assert.equal(threeCol.gpus[0].memoryFreeMb, 23552);

  assert.deepEqual(parseNvidiaSmi(''), { gpus: [] });
  assert.deepEqual(parseNvidiaSmi(null), { gpus: [] });
});

test('parseOsMemory supports Windows, Linux, macOS, JSON, and empty inputs', () => {
  // Windows Get-CimInstance output (KB)
  const winOut = 'TotalVisibleMemorySize : 67108864\r\nFreePhysicalMemory     : 33554432\r\n';
  assert.deepEqual(parseOsMemory(winOut, 'windows'), {
    totalMb: 65536,
    availableMb: 32768,
    usedMb: 32768,
  });

  // Linux free -b
  const linuxOut = [
    '               total        used        free      shared  buff/cache   available',
    'Mem:     34359738368 10737418240 12884901888   536870912 10737418240 23622320128',
    'Swap:              0           0           0',
  ].join('\n');
  assert.deepEqual(parseOsMemory(linuxOut, 'linux'), {
    totalMb: 32768,
    availableMb: 22528,
    usedMb: 10240,
  });

  // JSON string
  const jsonStr = JSON.stringify({ totalBytes: 17179869184, availableBytes: 8589934592 });
  assert.deepEqual(parseOsMemory(jsonStr), {
    totalMb: 16384,
    availableMb: 8192,
    usedMb: 8192,
  });

  // macOS vm_stat
  const macOut = [
    'Mach Virtual Memory Statistics: (page size of 16384 bytes)',
    'Pages free:                               1000.',
    'Pages active:                             2000.',
    'Pages inactive:                           1000.',
    'Pages speculative:                         0.',
    'Pages wired down:                         1000.',
    'Pages occupied by compressor:             1000.',
  ].join('\n');
  const macRam = parseOsMemory(macOut, 'darwin');
  assert.equal(macRam.totalMb, 93.75);
  assert.equal(macRam.availableMb, 31.25);
  assert.equal(macRam.usedMb, 62.5);

  // Empty / invalid
  assert.equal(parseOsMemory(''), null);
  assert.equal(parseOsMemory(null), null);
  assert.equal(parseOsMemory('not valid json {'), null);
});

test('collectLocalModelSnapshot handles mixed fixture, runner, and offline hosts with zero mutations', async () => {
  const cmds = [];
  const runner = async (host, cmd) => {
    cmds.push({ host: host.id, cmd });
    if (host.id === 'mac-mini') throw new Error('ECONNREFUSED');
    if (cmd === 'ollama ps') return PS_FIX;
    if (cmd === 'ollama list') return LIST_FIX;
    if (cmd.startsWith('nvidia-smi')) return SMI_FIX;
    return JSON.stringify({ totalBytes: 68719476736, availableBytes: 34359738368 });
  };

  const snapshot = await collectLocalModelSnapshot([
    {
      id: 'tower-fixture',
      label: 'Tower (fixture)',
      endpoint: 'http://localhost:11434',
      platform: 'windows',
      fixtures: {
        ollamaPs: PS_FIX,
        ollamaList: LIST_FIX,
        nvidiaSmi: SMI_FIX,
        osMemory: 'TotalVisibleMemorySize : 67108864\nFreePhysicalMemory : 33554432',
      },
    },
    {
      id: 'tower-runner',
      label: 'Tower (runner)',
      endpoint: 'http://localhost:11435',
      platform: 'windows',
    },
    {
      id: 'mac-mini',
      label: 'Mac mini',
      endpoint: 'http://mac-mini.local:11434',
      platform: 'darwin',
    },
  ], runner);

  assert.equal(snapshot.schema, LOCAL_MODEL_SCHEMA);
  assert.equal(snapshot.readOnly, true);
  assert.equal(snapshot.zeroSpend, true);
  assert.deepEqual(snapshot.summary, { total: 3, measured: 2, unknown: 1 });

  const fixtureHost = snapshot.hosts.find((h) => h.id === 'tower-fixture');
  assert.equal(fixtureHost.status, 'measured');
  assert.equal(fixtureHost.loadedModels.length, 2);
  assert.equal(fixtureHost.installedModels.length, 2);
  assert.equal(fixtureHost.gpu.gpus[0].memoryUsedMb, 8420);
  assert.equal(fixtureHost.ram.totalMb, 65536);

  const runnerHost = snapshot.hosts.find((h) => h.id === 'tower-runner');
  assert.equal(runnerHost.status, 'measured');
  assert.equal(runnerHost.loadedModels[0].name, 'gemma4:12b');

  const offlineHost = snapshot.hosts.find((h) => h.id === 'mac-mini');
  assert.equal(offlineHost.status, 'unknown');
  assert.equal(offlineHost.reason, 'offline_or_unreachable');
  assert.deepEqual(offlineHost.loadedModels, []);
  assert.deepEqual(offlineHost.installedModels, []);
  assert.equal(offlineHost.gpu, null);
  assert.equal(offlineHost.ram, null);

  // Verify zero mutating ollama commands were ever invoked.
  assert.ok(cmds.length > 0);
  for (const c of cmds) {
    assert.ok(!/\bollama\s+(?:run|pull|stop|rm|create|cp|push|serve)\b/i.test(c.cmd), 'mutating cmd: ' + c.cmd);
  }
});

test('collectLocalModelSnapshot emits explicit unknown when host has no fixtures and no runner', async () => {
  const snapshot = await collectLocalModelSnapshot([
    { id: 'mac-mini', label: 'Mac mini', endpoint: 'http://mac-mini.local:11434', platform: 'darwin' },
  ]);
  assert.deepEqual(snapshot.summary, { total: 1, measured: 0, unknown: 1 });
  assert.equal(snapshot.hosts[0].status, 'unknown');
  assert.equal(snapshot.hosts[0].reason, 'no_source');
});

test('renderLocalModelReport is deterministic, uses LF endings, labels models & unknown, and leaks no secrets/PII', async () => {
  const leakKey = ['sk', 'or', 'v1', 'fakevalue'].join('-');
  const leakEmail = 'owner' + '@' + 'example-secret.test';
  const env = { ['OPENROUTER' + '_API_KEY']: 'fake-value-for-redaction-test' };

  const snapshot = await collectLocalModelSnapshot([
    {
      id: 'tower',
      label: 'Tower ' + leakKey,
      endpoint: 'http://localhost:11434',
      platform: 'windows',
      fixtures: {
        ollamaPs: PS_FIX,
        ollamaList: LIST_FIX,
        nvidiaSmi: SMI_FIX,
        osMemory: 'TotalVisibleMemorySize : 67108864\nFreePhysicalMemory : 33554432',
      },
    },
    {
      id: 'mac-mini',
      label: 'Mac mini ' + leakEmail,
      endpoint: 'http://mac-mini.local:11434',
      platform: 'darwin',
    },
  ]);

  const r1 = renderLocalModelReport(snapshot, RECORDED_EVAL_SUMMARY, env);
  const r2 = renderLocalModelReport(snapshot, RECORDED_EVAL_SUMMARY, env);

  assert.equal(r1.json, r2.json);
  assert.equal(r1.markdown, r2.markdown);
  assert.ok(!r1.json.includes('\r'));
  assert.ok(!r1.markdown.includes('\r'));
  assert.ok(r1.json.endsWith('\n'));
  assert.ok(r1.markdown.endsWith('\n'));

  assert.ok(r1.markdown.includes('gemma4:12b'));
  assert.ok(r1.markdown.includes('qwen3-coder:30b'));
  assert.ok(r1.markdown.includes('unknown'));

  for (const out of [r1.json, r1.markdown]) {
    assert.ok(!out.includes(leakKey));
    assert.ok(!out.includes(leakEmail));
    assert.ok(!out.includes('placeholder-test-credential'));
  }

  const parsed = JSON.parse(r1.json);
  assert.equal(parsed.eval.taskCount, 16);
  assert.equal(parsed.eval.status, 'unknown');
  assert.deepEqual(parsed.eval.models.map((m) => m.model), ['gemma4:12b', 'qwen3-coder:30b']);
});
