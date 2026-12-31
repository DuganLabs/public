#!/usr/bin/env node
// Read-only comparison. Never switch branches, write a card, or treat absence as completion.
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { columnOf, parseCard } from '../../libs/pm/src/model.js';
import { readAll } from './lib.mjs';

function git(root, args, input) {
  return execFileSync('git', ['-C', root, ...args], { input, maxBuffer: 64 << 20 });
}

// Read every card in two Git calls, including multi-line UTF-8 bodies. Use object
// IDs from the resolved tree so a moving remote-tracking ref cannot mix versions.
function snapshot(root, revision) {
  const paths = git(root, ['ls-tree', '-r', revision, '--', 'apps']).toString().split('\n')
    .map(line => /^\d+ blob ([a-f0-9]+)\tapps\/([^/]+)\/pm\/cards\/([^/]+\.md)$/.exec(line)).filter(Boolean);
  if (!paths.length) throw new Error('No PM cards found in reference tree');
  const data = git(root, ['cat-file', '--batch'], paths.map(([, oid]) => oid + '\n').join(''));
  let offset = 0;
  return new Map(paths.map(([, oid, app, file]) => {
    const end = data.indexOf(10, offset);
    const [id, kind, n] = data.toString('ascii', offset, end).split(' ');
    if (id !== oid || kind !== 'blob' || !/^\d+$/.test(n)) throw new Error('Unreadable card object');
    const body = data.toString('utf8', end + 1, end + 1 + Number(n));
    offset = end + 2 + Number(n);
    const { doc, errors } = parseCard(body, { file, where: app + '/' + file });
    if (errors.length) throw new Error(errors.join('\n'));
    return [app + '/' + doc.id, doc];
  }));
}

function group(card) {
  if (!card) return null;
  const col = columnOf(card.status);
  if (col === 'Blocked') return 'blocked';
  return ['Done','Dropped'].includes(col) ? 'closed' : col === 'Backlog' ? 'backlog' : 'active';
}

export function reconcile(root, ref = 'origin/main') {
  const revision = git(root, ['rev-parse', '--verify', '--end-of-options', ref + '^{commit}']).toString().trim();
  const upstream = snapshot(root, revision);
  const { pms, errors } = readAll(root);
  if (errors.length || !pms.length) throw new Error(errors.join('\n') || 'No local boards found');
  const local = new Map(pms.flatMap(pm => pm.project.backlog.map(c => [pm.app + '/' + c.id, c])));
  const referenceClosed = { done: 0, dropped: 0 };
  const rows = [];
  for (const key of [...new Set([...local.keys(), ...upstream.keys()])].sort()) {
    const here = local.get(key);
    const there = upstream.get(key);
    const bucket = group(here);
    const target = group(there);
    // Count every closed reference card, even when there is no open work to list.
    if (target === 'closed') referenceClosed[there.status]++;
    if ((!here || bucket === 'closed') && (!there || target === 'closed')) continue;
    const pr = /^https:\/\/github\.com\/DuganLabs\/public\/pull\/(\d+)$/.exec(there?.props.pr ?? '');
    rows.push({
      key, bucket, target, local: here?.status ?? null, reference: there?.status ?? null,
      title: (there ?? here).title,
      titleChanged: Boolean(here && there && here.title !== there.title),
      pr: pr ? Number(pr[1]) : null,
    });
  }
  // A prompt for review only. Never change the lifecycle from inferred evidence.
  const review = pms.flatMap(pm => {
    const cards = pm.project.backlog;
    const pending = pm.briefs.filter(b => ['accepted','proposed','idea'].includes(b.status)
      && cards.some(c => c.props.brief === b.id && c.status === 'done'));
    const parked = cards.filter(c => ['accepted','proposed','idea'].includes(c.status)
      && (c.props.pr || c.props.prs || c.props.receipt));
    return [...pending,...parked].map(item => pm.app + '/' + item.id);
  });
  return { revision, review, localCount: local.size, referenceCount: upstream.size, referenceClosed,
    productionEvidence: 'not_assessed', rows };
}

export function summary(report) {
  const { done, dropped } = report.referenceClosed;
  const lines = [
    'Reference ' + report.revision,
    'Working tree ' + report.localCount + ' cards, reference ' + report.referenceCount,
    `Reference board totals — ${done} done, ${dropped} dropped`,
    'Check lifecycle against linked implementation evidence · ' + (report.review.join(', ') || 'none'),
    'Production evidence not assessed. Check the serving revision and verify the change before reporting it live.',
  ];
  for (const bucket of ['active', 'blocked', 'backlog', 'additional']) {
    const rows = report.rows.filter(r => (bucket === 'additional' ? !r.bucket || r.bucket === 'closed' : r.bucket === bucket));
    lines.push('', bucket + ' (' + rows.length + ')');
    for (const r of rows) {
      lines.push([r.key, (r.local ?? 'absent') + ' -> ' + (r.reference ?? 'absent'),
        r.titleChanged && 'title changed', r.pr && 'PR #' + r.pr].filter(Boolean).join('  '));
    }
  }
  lines.push('', 'PR numbers are references. Verify scope and merged evidence before closing any card.');
  return lines.join('\n');
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { ref: { type: 'string' }, json: { type: 'boolean' } } });
  const report = reconcile(process.cwd(), values.ref);
  console.log(values.json ? JSON.stringify(report, null, 2) : summary(report));
}
