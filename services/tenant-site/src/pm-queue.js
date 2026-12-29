// Internal only. The caller must already hold the external Git write fence
// and supply the reviewed portfolio at the pinned revision. No provider I/O.
import { parseCard, serializeCard } from '@duganlabs/pm/model';
import { digest, importPmMirror, readPmPortfolio, snapshot } from './pm-mirror.js';

function requireState(ok, message = 'PM queue fenced') {
  if (!ok) throw new Error(message);
}

function checkSha(value) {
  requireState(typeof value === 'string' && /^[0-9a-f]{40}$/.test(value), 'PM revision required');
}

async function verifyFiles(files, apps, expected) {
  requireState(Array.isArray(files), 'PM export required');
  const boards = files.map(({ app, cards }) => {
    const backlog = cards.map(({ file, md }) => {
      const { doc, errors } = parseCard(md, { file });
      requireState(!errors.length && file === doc.id + '.md', 'PM invalid export card');
      return doc;
    });
    return { app, pm: { app, project: { backlog } } };
  });
  requireState(await digest(snapshot(boards, apps).serialized) === expected, 'PM export mismatch');
}

function render(data) {
  return data.map(({ app, tasks }) => ({
    app, cards: tasks.map(task => ({ file: task.id + '.md', md: serializeCard(task) })),
  }));
}

// Handles retain a single observed version. Reopen after any successful write.
// A generation supplied by the caller is mandatory, even for a retry.
export async function openPmQueue(db, context, { enabled, generation } = {}) {
  requireState(enabled === true, 'PM queue disabled');
  const { tenantId, actor, apps, state } = await readPmPortfolio(db, context);
  requireState(Number.isSafeInteger(generation) && generation > 0 && state?.generation === generation);
  const { phase, version, revision, data, digest: hash } = state;
  const source = snapshot(context.boards, apps);
  const git = await digest(source.serialized);
  const pin = `tenant_id=? AND phase=? AND generation=? AND version=? AND revision=?
    AND import_sha=? AND COALESCE(edit_digest,import_digest)=?
    AND tenant_id IN (SELECT id FROM tenants WHERE slug='duganlabs')`;
  const values = [tenantId, phase, generation, version, revision, state.sourceSha, hash];

  async function transition(from, to, sha = state.gitSha, sourceDigest = state.gitDigest) {
    requireState(phase === from);
    const next = await db.prepare(`UPDATE pm_authority SET phase=?,generation=generation+1,git_sha=?,git_digest=?
      WHERE ${pin} AND git_sha IS ? AND git_digest IS ?
      AND NOT EXISTS (SELECT 1 FROM pm_task_event e WHERE e.tenant_id=pm_authority.tenant_id
        AND e.source_sha=? AND (e.new_version<>pm_authority.version OR e.provenance_digest<>?))
      RETURNING generation,phase,version,revision`)
      .bind(to, sha, sourceDigest, ...values, state.gitSha, state.gitDigest, sha, sourceDigest).first();
    requireState(next?.generation === generation + 1 && next.phase === to);
    return next;
  }

  // Revalidate the projection against its immutable source and reject stale
  // handles even on a read-only export. All writes independently CAS the pin.
  async function verifiedExport() {
    const { state: latest, tenantId: boundTenant } = await readPmPortfolio(db, context);
    requireState(boundTenant === tenantId && latest?.generation === generation && latest.phase === phase && latest.version === version
      && latest.revision === revision && latest.digest === hash);
    const evidence = await db.prepare(`SELECT 1 FROM pm_authority WHERE ${pin} AND EXISTS (
      SELECT 1 FROM pm_task_event e WHERE e.tenant_id=pm_authority.tenant_id
        AND e.new_version=pm_authority.version AND e.source_sha=pm_authority.import_sha
        AND e.provenance_digest=pm_authority.import_digest)
      AND (edit_digest IS NULL OR EXISTS (SELECT 1 FROM pm_card_edit c
        WHERE c.tenant_id=pm_authority.tenant_id AND c.version=pm_authority.version
        AND c.revision=pm_authority.revision AND c.digest=pm_authority.edit_digest))`).bind(...values).first();
    requireState(evidence);
    const files = render(latest.data);
    await verifyFiles(files, latest.data.map(b => b.app), hash);
    return { files, digest: hash, revision, version, generation };
  }

  return {
    async freeze(sourceSha) {
      checkSha(sourceSha);
      requireState(sourceSha !== state.sourceSha || hash === git);
      await verifyFiles(render(source.data), apps, git);
      return transition('git', 'frozen', sourceSha, git);
    },

    async importFinal() {
      requireState(phase === 'frozen' && state.gitDigest === git);
      return importPmMirror(db, context, { sourceSha: state.gitSha, expectedVersion: version, generation });
    },

    async activate() {
      requireState(phase === 'frozen' && state.gitSha === state.sourceSha && state.gitDigest === hash
        && state.importDigest === hash && git === hash, 'PM final import required');
      await verifiedExport();
      return transition('frozen', 'd1');
    },

    // One bounded mutation. Only the title changes, leaving lifecycle and
    // task properties under their existing rules. The trigger projects it.
    async rename(app, id, title) {
      requireState(phase === 'd1' && apps.includes(app));
      requireState(typeof title === 'string' && title.length > 0 && title.length <= 500
        && title.trim() === title && !/[\r\n\0]/.test(title), 'PM invalid title');
      const updated = structuredClone(data);
      const card = updated.find(b => b.app === app)?.tasks.find(c => c.id === id);
      requireState(card && card.title !== title, 'PM missing or unchanged card');
      card.title = title;
      const after = await digest(JSON.stringify(updated));
      await verifyFiles(render(updated), apps, after);
      const result = await db.prepare(`INSERT INTO pm_card_edit
        (tenant_id,revision,generation,version,actor,app,id,definition_json,prior_digest,digest)
        SELECT tenant_id,revision+1,generation,version,?,?,?,?,?,? FROM pm_authority
        WHERE ${pin} RETURNING revision,digest`)
        .bind(actor, app, id, JSON.stringify(card), hash, after, ...values).first();
      requireState(result?.revision === revision + 1 && result.digest === after);
      return result;
    },

    beginExport: () => transition('d1', 'export'),

    async exportCards() {
      requireState(phase === 'export');
      return verifiedExport();
    },

    // The restored files AND a separately loaded, reviewed Git portfolio
    // must agree with the most recent committed D1 projection.
    async resumeGit(sourceSha, files) {
      checkSha(sourceSha);
      requireState(phase === 'export' && git === hash, 'PM restored portfolio mismatch');
      await verifiedExport();
      await verifyFiles(files, apps, hash);
      return transition('export', 'git', sourceSha, hash);
    },
  };
}
