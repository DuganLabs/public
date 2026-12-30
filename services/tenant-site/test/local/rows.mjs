import { DatabaseSync } from 'node:sqlite';
import { bnWorkspace, htmlHeaders } from '@duganlabs/basenative';
import { bnEnrollmentParts } from '@duganlabs/basenative/enrollment';
import { prepareLeads } from '../../../leads/test/_d1.mjs';

export const rowsPath = '/__local/rows';
const marker = 'local-synthetic-v1';
const labelPattern = /^[a-zA-Z][a-zA-Z0-9 \x2d]{0,39}$/;

export function addRow(db, site, name, email = 'synthetic+' + crypto.randomUUID().slice(0, 12) + '@example.com') {
  return db.prepare(`INSERT INTO leads (source, host, email, name, consent_version, status)
    VALUES (?,?,?,?,?,'confirmed') ON CONFLICT(email,source) DO NOTHING`)
    .run(site.slug, site.domain, email, name, marker);
}

export function openRows(file, sites, command) {
  const db = new DatabaseSync(file);
  try {
    // Retain the OS lock between commits. It goes away even on a killed process.
    db.exec('PRAGMA locking_mode=EXCLUSIVE; BEGIN EXCLUSIVE');
    const fresh = !db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get();
    if (fresh) {
      prepareLeads(db);
      db.exec('PRAGMA application_id=0x47504c31'); // GPL1, local fixtures only
    }
    if (db.prepare('PRAGMA application_id').get().application_id !== 0x47504c31) {
      throw new Error('Unexpected database. Refusing to use this file.');
    }
    if (command === 'reset') db.prepare('DELETE FROM leads WHERE consent_version=?').run(marker);
    if (fresh || command === 'reset' || command === 'seed') {
      for (const site of sites) addRow(db, site, 'Sample ' + site.slug, 'synthetic+' + site.slug + '@example.com');
    }
    db.exec('COMMIT');
    return db;
  } catch (err) {
    db.close();
    if (err.errcode === 5) throw new Error('Tenant replica already running in this worktree. Stop it before seed or reset.');
    throw err;
  }
}

// The product Leads view is read-only. Keep the test controls outside the Worker.
export async function rows(request, db, site, { csrf, cookie, mount }) {
  if (request.method === 'POST') {
    const form = await request.formData();
    if (form.get('csrf') !== csrf) return new Response('Stale form', { status: 403 });
    const id = form.get('id');
    const command = form.get('command');
    const name = String(form.get('name') ?? '').trim();
    if (command !== 'delete' && !labelPattern.test(name)) {
      return new Response('Use a synthetic label of up to 40 letters, digits, spaces or hyphens.', { status: 422 });
    }
    let result;
    if (command === 'create') result = addRow(db, site, name);
    else if (command === 'update') result = db.prepare('UPDATE leads SET name=? WHERE id=? AND source=? AND consent_version=?')
      .run(name, id, site.slug, marker);
    else if (command === 'delete') result = db.prepare('DELETE FROM leads WHERE id=? AND source=? AND consent_version=?')
      .run(id, site.slug, marker);
    else return new Response('Invalid action', { status: 400 });
    if (!result.changes) return new Response('No matching fixture', { status: 404 });
    return new Response(null, { status: 303, headers: { location: rowsPath } });
  }

  const list = db.prepare('SELECT id,email,name FROM leads WHERE source=? AND consent_version=? ORDER BY id DESC')
    .all(site.slug, marker);
  const label = value => ({ name: 'name', type: 'text', label: 'Fixture label', value,
    pattern: labelPattern.source, maxlength: 40 });
  const sections = list.map(({ id, name, email }) => {
    const key = { type: 'hidden', name: 'id', value: String(id) };
    return { title: name, description: email, forms: [
      { action: rowsPath, command: 'update', label: 'Edit ' + name, fields: [key, label(name)], button: 'Save label' },
      { action: rowsPath, command: 'delete', label: 'Delete ' + name, fields: [key], button: 'Delete row', variant: 'destructive' },
    ] };
  });
  const add = { title: 'Create a row', description: 'Use made-up labels only. Each row gets an example.com address.',
    forms: [{ action: rowsPath, command: 'create', label: 'Create row', fields: [label('')], button: 'Create row' }] };
  const nonce = crypto.randomUUID();
  const page = bnWorkspace({
    manifest: site.manifest, nonce, privateApp: true, context: 'Local only · ' + site.domain,
    title: 'Synthetic leads', links: [{ href: mount + '/leads', label: 'View owner leads' }],
    ...bnEnrollmentParts({ csrf, sections: [add, ...sections] }),
  });
  return new Response(page, { headers: { ...htmlHeaders(nonce, { allowFonts: true }), 'set-cookie': cookie } });
}
