// duganlabs T15 / brief F13: read-only local-model memory & 16-task eval snapshot collector.
// Parses read-only stdout from `ollama ps`, `ollama list`, `nvidia-smi`, and OS RAM probes.
// Offline or unmeasured hosts always emit explicit status: 'unknown'; never fabricates numbers
// and never runs mutating Ollama commands (run, pull, stop, rm, create, cp, push).
import { redact, redactDeep } from './redact.js';

const NL = String.fromCharCode(10);
const BT = String.fromCharCode(96);

export const LOCAL_MODEL_SCHEMA = 'duganlabs.local-model-snapshot/v1';
export const LOCAL_EVAL_SCHEMA = 'duganlabs.local-model-eval/v1';

const MUTATING_OLLAMA_RE = /\bollama\s+(?:run|pull|stop|rm|create|cp|push|serve)\b/i;

export const READ_ONLY_COMMANDS = Object.freeze({
  ollamaPs: 'ollama ps',
  ollamaList: 'ollama list',
  nvidiaSmi: 'nvidia-smi --query-gpu=name,memory.used,memory.total --format=csv,noheader,nounits',
  osMemory: {
    windows: 'Get-CimInstance Win32_OperatingSystem | Select-Object TotalVisibleMemorySize,FreePhysicalMemory',
    darwin: 'vm_stat',
    linux: 'free -b',
  },
});

export const RECORDED_EVAL_SUMMARY = Object.freeze({
  schema: LOCAL_EVAL_SCHEMA,
  taskCount: 16,
  status: 'unknown',
  recordedAt: null,
  note: 'Unmeasured in this environment; schema only. No scores are fabricated.',
  models: Object.freeze([
    Object.freeze({
      model: 'gemma4:12b',
      status: 'unknown',
      totalTasks: 16,
      passCount: null,
      passRate: null,
      medianLatencyMs: null,
      peakVramMb: null,
      peakRamMb: null,
      reason: 'unmeasured',
    }),
    Object.freeze({
      model: 'qwen3-coder:30b',
      status: 'unknown',
      totalTasks: 16,
      passCount: null,
      passRate: null,
      medianLatencyMs: null,
      peakVramMb: null,
      peakRamMb: null,
      reason: 'unmeasured',
    }),
  ]),
});

const SIZE_UNITS = {
  B: 1,
  KB: 1000,
  MB: 1000 ** 2,
  GB: 1000 ** 3,
  TB: 1000 ** 4,
  KIB: 1024,
  MIB: 1024 ** 2,
  GIB: 1024 ** 3,
  TIB: 1024 ** 4,
};

function parseSizeBytes(raw) {
  if (typeof raw !== 'string') return null;
  const m = raw.trim().match(/^([0-9]+(?:\.[0-9]+)?)\s*([A-Za-z]+)$/);
  if (!m) return null;
  const num = Number(m[1]);
  const mult = SIZE_UNITS[m[2].toUpperCase()];
  if (!Number.isFinite(num) || !mult) return null;
  return Math.round(num * mult);
}

function splitTableRow(line, headerOffsets) {
  if (headerOffsets && headerOffsets.length > 0) {
    const cols = [];
    for (let i = 0; i < headerOffsets.length; i += 1) {
      const start = headerOffsets[i].start;
      const end = i + 1 < headerOffsets.length ? headerOffsets[i + 1].start : line.length;
      cols.push({
        key: headerOffsets[i].key,
        value: line.slice(start, end).trim(),
      });
    }
    return cols;
  }
  return line.trim().split(/\s{2,}/).map((value, idx) => ({ key: String(idx), value: value.trim() }));
}

function parseHeaderOffsets(headerLine) {
  const re = /[A-Z][A-Z0-9_]*/g;
  const offsets = [];
  let match;
  while ((match = re.exec(headerLine)) !== null) {
    offsets.push({ key: match[0], start: match.index });
  }
  return offsets;
}

function nonEmptyLines(output) {
  if (typeof output !== 'string') return [];
  return output.split(/\r?\n/).filter((line) => line.trim().length > 0);
}

/**
 * Parse stdout of `ollama ps` into [{ name, id, sizeBytes, sizeRaw, processor, until }].
 * Handles empty or header-only output cleanly.
 */
export function parseOllamaPs(output) {
  const lines = nonEmptyLines(output);
  if (lines.length === 0) return [];

  let headerOffsets = null;
  let dataLines = lines;
  if (/^\s*NAME\s+ID\s+SIZE\b/i.test(lines[0])) {
    headerOffsets = parseHeaderOffsets(lines[0]);
    dataLines = lines.slice(1);
  }
  if (dataLines.length === 0) return [];

  const rows = [];
  for (const line of dataLines) {
    const cols = splitTableRow(line, headerOffsets);
    const byKey = {};
    for (const c of cols) byKey[c.key.toUpperCase()] = c.value;

    const name = headerOffsets ? (byKey.NAME ?? '') : (cols[0]?.value ?? '');
    if (!name) continue;
    const id = headerOffsets ? (byKey.ID ?? '') : (cols[1]?.value ?? '');
    const sizeRaw = headerOffsets ? (byKey.SIZE ?? '') : (cols[2]?.value ?? '');
    const processor = headerOffsets ? (byKey.PROCESSOR ?? '') : (cols[3]?.value ?? '');
    const until = headerOffsets
      ? (byKey.UNTIL ?? byKey.CONTEXT ?? '')
      : (cols[4]?.value ?? '');

    rows.push({
      name,
      id,
      sizeBytes: parseSizeBytes(sizeRaw),
      sizeRaw,
      processor,
      until,
    });
  }
  return rows;
}

/**
 * Parse stdout of `ollama list` into [{ name, id, sizeBytes, sizeRaw, modified }].
 * Handles empty or header-only output cleanly.
 */
export function parseOllamaList(output) {
  const lines = nonEmptyLines(output);
  if (lines.length === 0) return [];

  let headerOffsets = null;
  let dataLines = lines;
  if (/^\s*NAME\s+ID\s+SIZE\b/i.test(lines[0])) {
    headerOffsets = parseHeaderOffsets(lines[0]);
    dataLines = lines.slice(1);
  }
  if (dataLines.length === 0) return [];

  const rows = [];
  for (const line of dataLines) {
    const cols = splitTableRow(line, headerOffsets);
    const byKey = {};
    for (const c of cols) byKey[c.key.toUpperCase()] = c.value;

    const name = headerOffsets ? (byKey.NAME ?? '') : (cols[0]?.value ?? '');
    if (!name) continue;
    const id = headerOffsets ? (byKey.ID ?? '') : (cols[1]?.value ?? '');
    const sizeRaw = headerOffsets ? (byKey.SIZE ?? '') : (cols[2]?.value ?? '');
    const modified = headerOffsets ? (byKey.MODIFIED ?? '') : (cols[3]?.value ?? '');

    rows.push({
      name,
      id,
      sizeBytes: parseSizeBytes(sizeRaw),
      sizeRaw,
      modified,
    });
  }
  return rows;
}

function parseFiniteNum(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/%$/, '');
  if (!cleaned || /^\[?N\/A\]?$/i.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parse CSV output of `nvidia-smi --query-gpu=name,memory.used,memory.total --format=csv,noheader,nounits`.
 * Also accepts an optional 4th column for GPU utilization percent.
 */
export function parseNvidiaSmi(output) {
  const lines = nonEmptyLines(output);
  const gpus = [];
  for (const line of lines) {
    const parts = line.split(',').map((p) => p.trim());
    if (parts.length < 3) continue;
    const name = parts[0];
    if (!name || /^name$/i.test(name)) continue;
    const memoryUsedMb = parseFiniteNum(parts[1]);
    const memoryTotalMb = parseFiniteNum(parts[2]);
    if (memoryUsedMb === null || memoryTotalMb === null) continue;
    const memoryFreeMb = Math.max(0, Math.round((memoryTotalMb - memoryUsedMb) * 100) / 100);
    const utilizationPct = parts.length >= 4 ? parseFiniteNum(parts[3]) : null;
    gpus.push({
      name,
      memoryUsedMb,
      memoryTotalMb,
      memoryFreeMb,
      utilizationPct,
    });
  }
  return { gpus };
}

function toMbFromBytes(bytes) {
  return Math.round((bytes / (1024 * 1024)) * 100) / 100;
}

function toMbFromKb(kb) {
  return Math.round((kb / 1024) * 100) / 100;
}

function buildRam(totalMb, availableMb) {
  if (!Number.isFinite(totalMb) || totalMb <= 0) return null;
  const avail = Number.isFinite(availableMb) && availableMb >= 0 ? availableMb : null;
  const used = avail !== null ? Math.max(0, Math.round((totalMb - avail) * 100) / 100) : null;
  return {
    totalMb: Math.round(totalMb * 100) / 100,
    availableMb: avail !== null ? Math.round(avail * 100) / 100 : null,
    usedMb: used,
  };
}

/**
 * Parse read-only OS memory info into `{ totalMb, availableMb, usedMb }` (or null if unavailable).
 * Supports JSON/object `{ totalBytes, availableBytes }`, Linux `free -b`, macOS `vm_stat`,
 * and Windows `Get-CimInstance` (`TotalVisibleMemorySize` / `FreePhysicalMemory` in KB).
 */
export function parseOsMemory(output, platform = 'windows') {
  if (output === null || output === undefined) return null;

  if (typeof output === 'object') {
    const total = parseFiniteNum(output.totalBytes);
    const avail = parseFiniteNum(output.availableBytes);
    if (total !== null) return buildRam(toMbFromBytes(total), avail !== null ? toMbFromBytes(avail) : null);
    return null;
  }

  if (typeof output !== 'string') return null;
  const text = output.trim();
  if (!text) return null;

  // 1. JSON payload { totalBytes, availableBytes }
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text);
      return parseOsMemory(parsed, platform);
    } catch {
      return null;
    }
  }

  const p = String(platform || '').toLowerCase();

  // 2. Linux `free -b`
  const memLine = text.split(/\r?\n/).find((l) => /^\s*Mem:\s+/i.test(l));
  if (memLine && (p === 'linux' || !/TotalVisibleMemorySize/i.test(text))) {
    const cols = memLine.trim().split(/\s+/);
    const totalBytes = parseFiniteNum(cols[1]);
    const usedBytes = parseFiniteNum(cols[2]);
    const freeBytes = parseFiniteNum(cols[3]);
    const availableBytes = cols.length >= 7 ? parseFiniteNum(cols[6]) : freeBytes;
    if (totalBytes !== null) {
      const totalMb = toMbFromBytes(totalBytes);
      const availMb = availableBytes !== null ? toMbFromBytes(availableBytes) : null;
      const usedMb = usedBytes !== null ? toMbFromBytes(usedBytes) : (availMb !== null ? Math.max(0, totalMb - availMb) : null);
      return {
        totalMb,
        availableMb: availMb,
        usedMb: usedMb !== null ? Math.round(usedMb * 100) / 100 : null,
      };
    }
  }

  // 3. Windows `Get-CimInstance` / WMIC (KB)
  const totalKbMatch = text.match(/TotalVisibleMemorySize\s*[:=]\s*([0-9]+)/i);
  const freeKbMatch = text.match(/FreePhysicalMemory\s*[:=]\s*([0-9]+)/i);
  if (totalKbMatch) {
    const totalKb = Number(totalKbMatch[1]);
    const freeKb = freeKbMatch ? Number(freeKbMatch[1]) : null;
    return buildRam(toMbFromKb(totalKb), freeKb !== null ? toMbFromKb(freeKb) : null);
  }

  // 4. macOS `vm_stat`
  const pageSizeMatch = text.match(/page size of\s+([0-9]+)\s+bytes/i);
  if (pageSizeMatch) {
    const pageSize = Number(pageSizeMatch[1]);
    const readPages = (label) => {
      const m = text.match(new RegExp(label + '\\s*:\\s*([0-9]+)\\.?', 'i'));
      return m ? Number(m[1]) : 0;
    };
    const free = readPages('Pages free');
    const active = readPages('Pages active');
    const inactive = readPages('Pages inactive');
    const speculative = readPages('Pages speculative');
    const wired = readPages('Pages wired down');
    const compressed = readPages('Pages occupied by compressor');
    const totalPages = free + active + inactive + speculative + wired + compressed;
    const availPages = free + inactive + speculative;
    if (totalPages > 0) {
      return buildRam(toMbFromBytes(totalPages * pageSize), toMbFromBytes(availPages * pageSize));
    }
  }

  // 5. Generic key-value totalBytes / availableBytes
  const tbMatch = text.match(/totalBytes\s*[:=]\s*([0-9]+)/i);
  const abMatch = text.match(/availableBytes\s*[:=]\s*([0-9]+)/i);
  if (tbMatch) {
    const tb = Number(tbMatch[1]);
    const ab = abMatch ? Number(abMatch[1]) : null;
    return buildRam(toMbFromBytes(tb), ab !== null ? toMbFromBytes(ab) : null);
  }

  return null;
}

function osMemoryCommand(platform) {
  const p = String(platform || 'linux').toLowerCase();
  if (p === 'windows' || p === 'win32') return READ_ONLY_COMMANDS.osMemory.windows;
  if (p === 'darwin' || p === 'macos') return READ_ONLY_COMMANDS.osMemory.darwin;
  return READ_ONLY_COMMANDS.osMemory.linux;
}

async function safeRun(runner, host, cmd) {
  if (MUTATING_OLLAMA_RE.test(cmd)) {
    throw new Error('Refusing mutating Ollama command: ' + cmd);
  }
  return await runner(host, cmd);
}

/**
 * Collect a read-only local model snapshot across configured hosts.
 * Never starts, stops, pulls, or unloads any model. Offline/unmeasured hosts emit status: 'unknown'.
 */
export async function collectLocalModelSnapshot(hosts = [], runner) {
  const list = Array.isArray(hosts) ? hosts : [];
  const results = [];

  for (const host of list) {
    const id = host?.id ?? 'unknown-host';
    const label = host?.label ?? id;
    const endpoint = host?.endpoint ?? null;
    const platform = host?.platform ?? 'linux';
    const fixtures = host?.fixtures && typeof host.fixtures === 'object' ? host.fixtures : null;

    if (!fixtures && typeof runner !== 'function') {
      results.push({
        id,
        label,
        endpoint,
        platform,
        status: 'unknown',
        reason: 'no_source',
        loadedModels: [],
        installedModels: [],
        gpu: null,
        ram: null,
      });
      continue;
    }

    let rawPs = null;
    let rawList = null;
    let rawGpu = null;
    let rawRam = null;
    let anyProbeSucceeded = false;
    let lastError = null;

    if (fixtures) {
      if (fixtures.ollamaPs !== undefined) { rawPs = fixtures.ollamaPs; anyProbeSucceeded = true; }
      if (fixtures.ollamaList !== undefined) { rawList = fixtures.ollamaList; anyProbeSucceeded = true; }
      if (fixtures.nvidiaSmi !== undefined) { rawGpu = fixtures.nvidiaSmi; anyProbeSucceeded = true; }
      if (fixtures.osMemory !== undefined) { rawRam = fixtures.osMemory; anyProbeSucceeded = true; }
    } else {
      const probes = [
        ['ps', READ_ONLY_COMMANDS.ollamaPs],
        ['list', READ_ONLY_COMMANDS.ollamaList],
        ['gpu', READ_ONLY_COMMANDS.nvidiaSmi],
        ['ram', osMemoryCommand(platform)],
      ];
      for (const [key, cmd] of probes) {
        try {
          const out = await safeRun(runner, host, cmd);
          if (out !== null && out !== undefined && String(out).trim().length > 0) {
            if (key === 'ps') rawPs = String(out);
            if (key === 'list') rawList = String(out);
            if (key === 'gpu') rawGpu = String(out);
            if (key === 'ram') rawRam = String(out);
            anyProbeSucceeded = true;
          }
        } catch (err) {
          lastError = err instanceof Error ? err.message : 'probe_failed';
        }
      }
    }

    if (!anyProbeSucceeded) {
      results.push({
        id,
        label,
        endpoint,
        platform,
        status: 'unknown',
        reason: lastError ? 'offline_or_unreachable' : 'no_output',
        loadedModels: [],
        installedModels: [],
        gpu: null,
        ram: null,
      });
      continue;
    }

    const loadedModels = rawPs !== null ? parseOllamaPs(rawPs) : [];
    const installedModels = rawList !== null ? parseOllamaList(rawList) : [];
    const gpu = rawGpu !== null ? parseNvidiaSmi(rawGpu) : null;
    const ram = rawRam !== null ? parseOsMemory(rawRam, platform) : null;

    results.push({
      id,
      label,
      endpoint,
      platform,
      status: 'measured',
      reason: null,
      loadedModels,
      installedModels,
      gpu,
      ram,
    });
  }

  const measured = results.filter((h) => h.status === 'measured').length;
  const unknown = results.length - measured;

  return {
    schema: LOCAL_MODEL_SCHEMA,
    readOnly: true,
    zeroSpend: true,
    hosts: results,
    summary: {
      total: results.length,
      measured,
      unknown,
    },
  };
}

const cell = (v) => (v === null || v === undefined || v === '' ? '—' : String(v)).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const fmtMb = (v) => (typeof v === 'number' && Number.isFinite(v) ? `${Math.round(v * 100) / 100} MB` : 'unknown');

/**
 * Render a local model snapshot and 16-task eval summary deterministically as JSON and Markdown.
 * Every rendered string passes through redact()/redactDeep().
 */
export function renderLocalModelReport(snapshot, evalSummary = RECORDED_EVAL_SUMMARY, envVars = {}) {
  const payload = redactDeep({
    schema: snapshot?.schema ?? LOCAL_MODEL_SCHEMA,
    readOnly: true,
    zeroSpend: true,
    summary: snapshot?.summary ?? { total: 0, measured: 0, unknown: 0 },
    hosts: Array.isArray(snapshot?.hosts) ? snapshot.hosts : [],
    eval: evalSummary ?? RECORDED_EVAL_SUMMARY,
  }, envVars);

  const json = JSON.stringify(payload, null, 2) + NL;

  const lines = [];
  lines.push('# Local model memory snapshot (duganlabs T15)', '');
  lines.push(
    `Hosts: ${payload.summary.total} · measured: ${payload.summary.measured} · unknown: ${payload.summary.unknown} · read-only · zero-spend · schema ${BT}${payload.schema}${BT}`,
    ''
  );
  lines.push('| Host | Endpoint | Status | Loaded | Installed | GPU VRAM | OS RAM | Reason |');
  lines.push('|---|---|---|---|---|---|---|---|');

  for (const h of payload.hosts) {
    const gpuSummary = h.gpu && Array.isArray(h.gpu.gpus) && h.gpu.gpus.length > 0
      ? h.gpu.gpus.map((g) => `${g.name}: ${g.memoryUsedMb}/${g.memoryTotalMb} MB`).join('; ')
      : 'unknown';
    const ramSummary = h.ram && h.ram.totalMb !== null
      ? `${h.ram.usedMb !== null ? h.ram.usedMb : 'unknown'}/${h.ram.totalMb} MB`
      : 'unknown';
    const loadedCount = h.status === 'measured' ? String((h.loadedModels ?? []).length) : 'unknown';
    const installedCount = h.status === 'measured' ? String((h.installedModels ?? []).length) : 'unknown';
    lines.push('| ' + [
      h.label ?? h.id,
      h.endpoint ?? '—',
      h.status,
      loadedCount,
      installedCount,
      h.status === 'measured' ? gpuSummary : 'unknown',
      h.status === 'measured' ? ramSummary : 'unknown',
      h.status === 'unknown' ? (h.reason ?? 'unknown') : '—',
    ].map(cell).join(' | ') + ' |');
  }

  const loadedRows = [];
  for (const h of payload.hosts) {
    if (h.status !== 'measured') continue;
    for (const m of h.loadedModels ?? []) {
      loadedRows.push(`| ${[h.label ?? h.id, m.name, m.id, m.sizeRaw || '—', m.processor || '—', m.until || '—'].map(cell).join(' | ')} |`);
    }
  }
  if (loadedRows.length > 0) {
    lines.push('', '## Loaded models', '');
    lines.push('| Host | Model | ID | Size | Processor | Until |');
    lines.push('|---|---|---|---|---|---|');
    lines.push(...loadedRows);
  }

  const ev = payload.eval ?? RECORDED_EVAL_SUMMARY;
  lines.push('', `## 16-task eval summary (${ev.taskCount ?? 16} tasks)`, '');
  lines.push(`Status: ${cell(ev.status ?? 'unknown')}${ev.note ? ' · ' + cell(ev.note) : ''}`, '');
  lines.push('| Model | Status | Pass | Rate | Median Latency | Peak VRAM | Peak RAM | Reason |');
  lines.push('|---|---|---|---|---|---|---|---|');
  for (const m of ev.models ?? []) {
    const pass = m.status === 'measured' && m.passCount !== null ? `${m.passCount}/${m.totalTasks ?? 16}` : 'unknown';
    const rate = m.status === 'measured' && m.passRate !== null ? `${m.passRate}%` : 'unknown';
    const lat = m.status === 'measured' && m.medianLatencyMs !== null ? `${m.medianLatencyMs} ms` : 'unknown';
    const vram = m.status === 'measured' && m.peakVramMb !== null ? fmtMb(m.peakVramMb) : 'unknown';
    const ram = m.status === 'measured' && m.peakRamMb !== null ? fmtMb(m.peakRamMb) : 'unknown';
    lines.push('| ' + [
      m.model,
      m.status ?? 'unknown',
      pass,
      rate,
      lat,
      vram,
      ram,
      m.status === 'unknown' ? (m.reason ?? 'unmeasured') : '—',
    ].map(cell).join(' | ') + ' |');
  }

  lines.push('', '_Unknown means the host or metric is offline or unmeasured; no value is fabricated._', '');
  const markdown = redact(lines.join(NL), envVars);

  return { json, markdown };
}
