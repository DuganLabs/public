// duganlabs T18 / brief F16: render a normalized usage report as JSON or Markdown.
// Every rendered string passes through redact(), so credentials, tokens and emails never reach output.
import { redact, redactDeep } from './redact.js';

const NL = String.fromCharCode(10);
const BT = String.fromCharCode(96);
const cell = (v) => (v === null || v === undefined ? '—' : String(v)).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
const fmt = (v) => (typeof v === 'number' ? String(Math.round(v * 1e6) / 1e6) : cell(v));

export function renderJson(report, envVars = {}) {
  return JSON.stringify(redactDeep(report, envVars), null, 2) + NL;
}

export function renderMarkdown(report, envVars = {}) {
  const r = redactDeep(report, envVars);
  const lines = [];
  lines.push('# Usage meters (duganlabs F16)', '');
  lines.push('Generated: ' + r.generatedAt + ' · read-only · zero-spend · schema ' + BT + r.schema + BT, '');
  lines.push('Measured: ' + r.summary.measured + ' · unknown: ' + r.summary.unknown, '');
  lines.push('| Meter | Status | Value | Unit | Period / captured | Reason |', '|---|---|---|---|---|---|');
  for (const m of r.meters) {
    const when = [m.period, m.capturedAt].filter(Boolean).join(' / ') || null;
    const reason = m.status === 'unknown' ? m.reason + (m.detail ? ' (' + m.detail + ')' : '') : null;
    lines.push('| ' + [m.label, m.status, m.status === 'measured' ? fmt(m.value) : 'unknown', m.unit, when, reason].map(cell).join(' | ') + ' |');
  }
  const details = [];
  for (const m of r.meters) {
    const extra = Object.entries(m.metrics ?? {});
    if (m.status === 'measured' && extra.length) details.push('- ' + m.label + ': ' + extra.map(([k, v]) => k + '=' + fmt(v)).join(', '));
  }
  if (details.length) lines.push('', '## Details', '', ...details);
  lines.push('', '## Per-agent attribution', '');
  lines.push('| Agent | Meter | Status | Value | Unit | Reason |', '|---|---|---|---|---|---|');
  for (const a of r.attribution) {
    lines.push('| ' + [a.agent ?? '—', a.meter, a.status, a.status === 'measured' ? fmt(a.value) : 'unknown', a.unit, a.reason].map(cell).join(' | ') + ' |');
  }
  lines.push('', '_Unknown means the meter is not connected or could not be read; no value is estimated._', '');
  return redact(lines.join(NL), envVars);
}
