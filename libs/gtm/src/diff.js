// duganlabs T22 / brief F20: deterministic structural diff of two GTM API v2 container version
// payloads (baseline vs candidate). Compares tags, triggers and variables by name and reports
// added / removed / changed entities, consent settings and fingerprints. Pure and offline: no
// network, no GTM API calls, no clock.
import { canonicalJson } from './generate.js';

const NL = String.fromCharCode(10);
const KINDS = Object.freeze([
  ['tag', 'tags'],
  ['trigger', 'triggers'],
  ['variable', 'variables'],
]);
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const strip = (e) => {
  const { fingerprint: _f, ...rest } = e ?? {};
  return rest;
};

function indexByName(list) {
  const m = new Map();
  for (const e of Array.isArray(list) ? list : []) if (e && typeof e.name === 'string') m.set(e.name, e);
  return m;
}

function consentOf(tag) {
  const cs = tag?.consentSettings;
  if (!cs) return 'none';
  if (cs.consentStatus === 'notNeeded') return 'notNeeded';
  const list = (cs.consentType?.list ?? []).map((c) => c.value).sort(byName);
  return cs.consentStatus + ':' + list.join(',');
}

/** Diff one entity kind. Returns { added, removed, changed, unchanged } sorted by name. */
function diffKind(before, after) {
  const b = indexByName(before);
  const a = indexByName(after);
  const added = [];
  const removed = [];
  const changed = [];
  let unchanged = 0;
  for (const name of [...new Set([...b.keys(), ...a.keys()])].sort(byName)) {
    if (!b.has(name)) added.push({ name, after: a.get(name) });
    else if (!a.has(name)) removed.push({ name, before: b.get(name) });
    else {
      const x = b.get(name);
      const y = a.get(name);
      if (canonicalJson(strip(x)) === canonicalJson(strip(y))) unchanged++;
      else changed.push({ name, before: x, after: y, fields: changedFields(x, y) });
    }
  }
  return { added, removed, changed, unchanged };
}

/** Top-level fields (except fingerprint) whose canonical JSON differs, sorted. */
function changedFields(x, y) {
  const keys = [...new Set([...Object.keys(x ?? {}), ...Object.keys(y ?? {})])].filter((k) => k !== 'fingerprint').sort(byName);
  return keys.filter((k) => canonicalJson(x?.[k] ?? null) !== canonicalJson(y?.[k] ?? null));
}

/**
 * Structural diff of two payloads. Either side may be null (no baseline / removed container).
 * Returns a plain object that is stable for the same inputs.
 */
export function diffContainers(before, after) {
  const kinds = {};
  for (const [kind] of KINDS) kinds[kind] = diffKind(before?.containerVersion?.[kind], after?.containerVersion?.[kind]);
  const consent = [];
  const bt = indexByName(before?.containerVersion?.tag);
  const at = indexByName(after?.containerVersion?.tag);
  for (const name of [...at.keys()].sort(byName)) {
    if (!bt.has(name)) continue;
    const c0 = consentOf(bt.get(name));
    const c1 = consentOf(at.get(name));
    if (c0 !== c1) consent.push({ name, before: c0, after: c1 });
  }
  const fpBefore = before?.containerVersion?.fingerprint ?? null;
  const fpAfter = after?.containerVersion?.fingerprint ?? null;
  const counts = { added: 0, removed: 0, changed: 0 };
  for (const [kind] of KINDS) for (const k of Object.keys(counts)) counts[k] += kinds[kind][k].length;
  return {
    app: after?.app ?? before?.app ?? null,
    environment: after?.environment ?? before?.environment ?? null,
    fingerprint: { before: fpBefore, after: fpAfter },
    kinds,
    consent,
    counts,
    identical: fpBefore === fpAfter && counts.added + counts.removed + counts.changed === 0,
  };
}

const oneLine = (v) => canonicalJson(v).trim().split(NL).map((s) => s.trim()).join(' ');

/** Human- and PR-friendly rendering (Markdown) of one diff, deterministic. */
export function formatDiff(d) {
  const out = [];
  out.push('### ' + d.app + ' / ' + d.environment);
  out.push('');
  out.push('- container fingerprint: ' + (d.fingerprint.before ?? '(none)') + ' -> ' + (d.fingerprint.after ?? '(none)'));
  if (d.identical) {
    out.push('- no changes');
    out.push('');
    return out.join(NL);
  }
  out.push('- summary: ' + d.counts.added + ' added, ' + d.counts.removed + ' removed, ' + d.counts.changed + ' changed');
  for (const [kind, label] of KINDS) {
    const k = d.kinds[kind];
    if (!k.added.length && !k.removed.length && !k.changed.length) continue;
    out.push('');
    out.push('#### ' + label);
    for (const e of k.added) out.push('- + added ' + kind + ' "' + e.name + '" (fingerprint ' + (e.after?.fingerprint ?? '?') + ')');
    for (const e of k.removed) out.push('- - removed ' + kind + ' "' + e.name + '" (fingerprint ' + (e.before?.fingerprint ?? '?') + ')');
    for (const e of k.changed) {
      out.push('- ~ changed ' + kind + ' "' + e.name + '": ' + e.fields.join(', ') + ' (fingerprint ' + (e.before?.fingerprint ?? '?') + ' -> ' + (e.after?.fingerprint ?? '?') + ')');
      for (const f of e.fields) {
        out.push('  - ' + f + ': ' + oneLine(e.before?.[f] ?? null));
        out.push('  - ' + f + ': ' + oneLine(e.after?.[f] ?? null) + '  (after)');
      }
    }
  }
  if (d.consent.length) {
    out.push('');
    out.push('#### consent settings');
    for (const c of d.consent) out.push('- ~ "' + c.name + '": ' + c.before + ' -> ' + c.after);
  }
  out.push('');
  return out.join(NL);
}
