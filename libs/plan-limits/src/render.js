// Deterministic Markdown renderer for the plan-limits registry (duganlabs/T14, F12).
export const OUTPUT_PATH = 'apps/duganlabs/pm/usage/plan-limits.md';
export const SOURCE_PATH = 'libs/plan-limits/data/plan-limits.json';
const COLUMNS = [
  ['Service', 'service'],
  ['Plan', 'plan'],
  ['Limit', 'limit'],
  ['Current Usage', 'current_usage'],
  ['Source', 'source'],
  ['Verified Date', 'verified_date'],
  ['Notes', 'notes'],
];
const VALUE_FIELDS = ['plan', 'limit', 'current_usage'];

const cell = (v) => String(v ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim() || '—';
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function sortedEntries(reg) {
  return [...reg.entries].sort((a, b) => cmp(a.id, b.id));
}

export function counts(reg) {
  let unknown = 0;
  let verified = 0;
  for (const e of reg.entries) for (const f of VALUE_FIELDS) (String(e[f]).trim().toLowerCase() === 'unknown' ? unknown++ : verified++);
  return { services: reg.entries.length, cells: unknown + verified, verified, unknown };
}

export function renderMarkdown(reg) {
  const rows = sortedEntries(reg);
  const c = counts(reg);
  const lines = [
    '# Subscription and plan limits',
    '',
    `> Generated from \`${SOURCE_PATH}\` by \`node libs/plan-limits/src/cli.js render --write\`. Do not edit by hand.`,
    '> Cells marked `unknown` were not verified from a cited source. Update the registry in a PR; never invent replacement numbers.',
    '',
    `- Services: ${c.services}`,
    `- Plan / limit / current-usage cells: ${c.cells} (${c.verified} verified, ${c.unknown} unknown)`,
    '',
    '| ' + COLUMNS.map(([h]) => h).join(' | ') + ' |',
    '| ' + COLUMNS.map(() => '---').join(' | ') + ' |',
  ];
  for (const e of rows) {
    lines.push('| ' + COLUMNS.map(([, k]) => cell(k === 'notes' ? [e.notes, e.stop_rule ? 'Stop rule: ' + e.stop_rule : ''].filter(Boolean).join(' ') : e[k])).join(' | ') + ' |');
  }
  return lines.join('\n') + '\n';
}
