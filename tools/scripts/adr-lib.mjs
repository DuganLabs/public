// Shared ADR helpers for `pnpm adr:new` and `pnpm repo-index`.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const TEMPLATE_FILE = '0000-template.md';

export function kebabCase(title) {
  const slug = String(title)
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  if (!slug) throw new Error('title produced an empty slug');
  return slug;
}

export function todayDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function padNumber(n) {
  return String(n).padStart(4, '0');
}

export function normalizeStatus(raw) {
  const s = String(raw || '')
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .trim();
  const lower = s.toLowerCase();
  if (lower.startsWith('proposed')) return 'Proposed';
  if (lower.includes('partly superseded')) return 'Partly superseded';
  if (lower.startsWith('superseded')) return 'Superseded';
  if (lower.startsWith('accepted')) return 'Accepted';
  if (lower.startsWith('deprecated')) return 'Deprecated';
  if (lower.startsWith('rejected')) return 'Rejected';
  return s.split(/[;(]/)[0].trim() || 'Unknown';
}

function parseDate(text, statusRaw) {
  const field = text.match(/^- Date:\s*(.+)$/m);
  if (field) {
    const iso = field[1].trim().match(/(\d{4}-\d{2}-\d{2})/);
    if (iso) return iso[1];
    const pretty = Date.parse(field[1].trim());
    if (!Number.isNaN(pretty)) {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Los_Angeles',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(pretty));
    }
  }
  const fromStatus = String(statusRaw || '').match(
    /\(([A-Za-z]+ \d{1,2}, \d{4}|\d{4}-\d{2}-\d{2})\)/,
  );
  if (fromStatus) {
    const iso = fromStatus[1].match(/(\d{4}-\d{2}-\d{2})/);
    if (iso) return iso[1];
    const pretty = Date.parse(fromStatus[1]);
    if (!Number.isNaN(pretty)) {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(pretty));
    }
  }
  return '';
}

export function parseAdr(text, filename) {
  const match = String(filename).match(/^(\d{4})-(.+)\.md$/);
  if (!match) return null;
  const heading = text.match(/^#\s+(.+)$/m);
  let title = (heading ? heading[1] : match[2]).trim();
  title = title.replace(/^ADR\s+\d+\s*[—–:-]\s*/i, '').trim();
  const statusRaw = (text.match(/^- Status:\s*(.+)$/m) || [])[1] || '';
  return {
    number: match[1],
    slug: match[2],
    file: filename,
    title,
    status: normalizeStatus(statusRaw),
    date: parseDate(text, statusRaw),
  };
}

export function listAdrs(root) {
  const dir = join(root, 'docs', 'adr');
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.md') && f !== TEMPLATE_FILE && f !== 'README.md')
    .sort();
  const adrs = [];
  for (const file of files) {
    const parsed = parseAdr(readFileSync(join(dir, file), 'utf8'), file);
    if (parsed) adrs.push(parsed);
  }
  return adrs;
}

export function nextNumber(adrs) {
  const max = adrs.reduce((n, a) => Math.max(n, Number(a.number) || 0), 0);
  return max + 1;
}

export function renderReadme(adrs) {
  const rows = adrs
    .map(
      (a) =>
        `| [${a.number}](${a.file}) | ${a.title} | ${a.status} | ${a.date || '—'} |`,
    )
    .join('\n');
  return `# Architecture decision records

Decisions that shape this monorepo are recorded here in [MADR](https://adr.github.io/madr/) style.

- Start a new record with \`pnpm adr:new "Title"\`. It takes the next number, copies \`0000-template.md\`, fills the date, and refreshes this index.
- A pull request that makes an architectural decision must add or update an ADR (or mark the PR-template checkbox N/A).
- Status values: Proposed, Accepted, Partly superseded, Superseded, Deprecated, Rejected.
- Do not put secrets, token values, or personal data in an ADR.

| Number | Title | Status | Date |
|---:|---|---|---|
${rows}
`;
}
