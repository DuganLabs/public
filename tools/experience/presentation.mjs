// Physical source lines, counted once even when a renderer serves many tenants.
// Deliberately narrow: a function name or a directory called "ui" isn't LOC.
import { createHash } from 'node:crypto';

const excluded = /(?:^|\/)(?:tests?|__tests__|e2e|fixtures?|vendor|generated|dist|build|coverage|scripts|mocks?|node_modules|storybook|examples(?!\/express\/)|snapshots?)(?:\/|$)|\.(?:test|spec|stories|generated|min|d)\.|(?:^|\/)(?:generated-|test-)|\/bn-components-compat\.css$|\.bundle\./;
const tags = /<\/?(?:html|body|main|head|style|a|article|aside|header|footer|section|nav|figure|form|fieldset|legend|label|input|button|select|option|textarea|details|summary|dialog|h[1-6]|p|div|span|strong|small|table|tr|td|th|ul|ol|li|img|svg|template)\b(?=[\s/>])/i;
const css = /^(?:@(?:layer|media|supports|keyframes|font-face|container)\b|[.#:\[*a-z][^{};]*\{[^{}]*[-\w]+\s*:\s*[^{};]+[;}]|(?:--[\w-]+|(?:background|font|color|line-height|text-align|display|grid|padding|margin|border|width|height|gap|align-items|justify-content|flex|overflow|position|inset|opacity|transform|transition|box-shadow)(?:-[\w-]+)?)\s*:[^{};]+;)/;
const digest = s => createHash('sha256').update(s).digest('hex');
const counters = () => ({ shared: 0, bespoke: 0, unknown: 0, excluded: 0 });

export function presentation(files, read) {
  const totals = counters(), owners = {}, candidates = [], blocks = new Map();
  let excludedFiles = 0, scanned = 0;
  for (const file of new Set(files)) {
    if (!/^(?:apps|libs|services)\//.test(file) || !/\.(?:[cm]?[jt]sx?|css|html|svelte|vue)$/.test(file)) continue;
    if (excluded.test(file)) { excludedFiles++; continue; }
    const text = read(file);
    if (/^\/\/ \.\.\/\.\.\/packages\/|generated (?:file|by)|do not edit|@generated/i.test(text.slice(0, 220))) { excludedFiles++; continue; }
    scanned++;
    const shared = /^(?:libs\/basenative\/src\/|apps\/basenative-framework\/workspace\/packages\/)/.test(file);
    const owner = shared ? 'BaseNative' : /^apps\/([^/]+)\//.exec(file)?.[1].replace(/-(?:platform|framework)$/, '') ?? file.split('/')[1];
    const counts = owners[owner] ??= counters();
    const sheet = file.endsWith('.css');
    let inTemplate = false;
    let first, loc = 0, comment = false, run = [];
    function flush() {
      if (run.length >= 4) {
        const hash = digest(run.map(r => r.value).join('\n'));
        const matches = blocks.get(hash) ?? [];
        matches.push({ ref: file + '#L' + run[0].line, lines: run.length });
        blocks.set(hash, matches);
      }
      run = [];
    }
    for (const [n, raw] of text.split('\n').entries()) {
      const value = raw.trim();
      if (value.startsWith('/*')) comment = true;
      const skip = comment || !value || value.startsWith('//') || value.startsWith('<!--');
      if (value.includes('*/')) comment = false;
      const explicit = !skip && (sheet || tags.test(value) || (inTemplate && css.test(value)));
      if (!skip && (value.match(/(?<!\\)\x60/g)?.length ?? 0) % 2) inTemplate = !inTemplate;
      const kind = explicit ? (shared ? 'shared' : 'bespoke')
        : !skip && /(?:className|data-bn|html\s*\x60|createElement\(|\.style\.|innerHTML|var\(--|<\w+[\s/>])/.test(value)
          ? 'unknown' : 'excluded';
      totals[kind]++;
      counts[kind]++;
      if (!explicit) { flush(); continue; }
      first ??= n + 1;
      loc++;
      run.push({ value, line: n + 1 });
    }
    flush();
    if (!shared && loc) candidates.push({ owner, ref: file + '#L' + first, loc });
  }
  const duplicates = [...blocks.values()].filter(rows => new Set(rows.map(r => r.ref.split('#')[0])).size > 1)
    .sort((a,b) => b[0].lines * (b.length-1) - a[0].lines * (a.length-1));
  return { totals, owners, scanned, excludedFiles, duplicateGroups: duplicates.length,
    duplicates: duplicates.slice(0, 8).map(group => group.slice(0, 4)),
    candidates: candidates.sort((a,b) => b.loc - a.loc).slice(0, 12) };
}
