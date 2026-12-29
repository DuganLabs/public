// The existing private reader resources are the only eligible hosted targets.
export const rightsScope = 'synthetic-account-rights-proof';
export const rightsWorkflow = 'gp-reader-proof-workflow';
export const fixtureStores = Object.freeze({
  account: Object.freeze({ name: 'gp-reader-proof-account-db', id: '7e38ee32-ee6f-4fd0-8a5b-f86b63498f51',
    schema: '55d9a5e0334ed3b2f38f0367085c3019625921d6780009c7c22b1ece21d3282a', ledger: 'schema_migrations' }),
  leads: Object.freeze({ name: 'gp-reader-proof-leads-db', id: 'ec263418-9a6e-4ba9-b1b4-ed15f1ccba67',
    schema: 'c694d8e55e17b7829a88cab42cc4fabf22e692374752ed27573a9df49893eab5', ledger: 'd1_migrations' }),
});
export const sqlFiles = Object.freeze([
  { part: 'leads', file: 'leads-rights.sql', source: 'services/leads/rehearsal/001-reviewed-dsar-erasure.sql',
    sha256: '992426d16bffaa8bedbcdfe2a011ea9ec88c66978e36c49eb9dd7a152b4ef465' },
  { part: 'account', file: 'account-export.sql', source: 'services/tenant-site/rehearsal/001-account-export-snapshots.sql',
    sha256: '11036389eab4e87dc69606d69d3a8018a31e300ad8e722d77f3d50002035f376' },
  { part: 'account', file: 'account-erasure.sql', source: 'services/tenant-site/rehearsal/002-account-erasure.sql',
    sha256: '9e705f0d4edb75abe18b4797f8d3755e0ede2653938a61e7db9df997016630b1' },
]);

const schemaQuery = "SELECT name,type,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf%' ORDER BY name,type";
async function digest(value) {
  const sha = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(sha), byte => byte.toString(16).padStart(2, '0')).join('');
}

export const schemaFingerprint = rows => digest(rows.map(({ name, type, sql }) => [name, type, sql?.replace(/\s+/g, ' ').trim()]));
export const ledgerFingerprint = rows => digest(rows.map(row => row.name));

export function readFixtureCatalog(db, part) {
  return db.batch([db.prepare(schemaQuery), db.prepare(`SELECT name FROM ${fixtureStores[part].ledger} ORDER BY name`)]);
}

export async function assertFixtureSchema(db, part, baseline, phase = 'after') {
  const [catalog, ledger] = await readFixtureCatalog(db, part);
  if (await schemaFingerprint(catalog.results) !== baseline[part][phase] || await ledgerFingerprint(ledger.results) !== baseline[part].ledger) {
    throw new Error('Unexpected synthetic fixture schema or migration ledger');
  }
}

export const priorReaders = Object.freeze([
  'reader-proof-lost-52448414731', 'reader-proof-lost-52449945522', 'reader-proof-revoked-52449945522',
]);
const priorEmails = priorReaders.map(id => `${id}@example.com`);
const mutable = {
  account: ['consumer_accounts', 'consumer_data_requests', 'consumer_data_subject_links', 'consumer_data_request_events'],
  leads: ['leads', 'dsar_requests', 'consent_events', 'consent_texts', 'consent_ledger', 'consent_ledger_contacts',
    'compliance_audit_log', 'mail_counters', 'internal_dnc'],
};

export async function tableCounts(db, tables) {
  if (!tables.length || tables.some(name => !/^[a-z][a-z0-9_]*$/.test(name))) throw new Error('Unexpected fixture table');
  const statements = [];
  for (let start = 0; start < tables.length; start += 16) {
    const group = tables.slice(start, start + 16).map(name => `'${name}',(SELECT count(*) FROM ${name})`);
    statements.push(db.prepare(`SELECT json_object(${group.join(',')}) AS counts`));
  }
  const groups = await db.batch(statements);
  const counts = Object.assign({}, ...groups.map(group => JSON.parse(group.results[0].counts)));
  if (Object.keys(counts).length !== tables.length || tables.some(name => !Number.isSafeInteger(counts[name]))) {
    throw new Error('Unexpected fixture row counts');
  }
  return counts;
}

export async function assertHistoricalRows(db, part, expected) {
  const stable = Object.keys(expected.counts).filter(name => !mutable[part].includes(name));
  const counts = await tableCounts(db, stable);
  if (stable.some(name => counts[name] !== expected.counts[name])) throw new Error('Unexpected synthetic fixture rows');
  const historical = part === 'account'
    ? await db.prepare('SELECT id,email FROM consumer_accounts ORDER BY id').all()
    : await db.prepare('SELECT email,source FROM leads ORDER BY email,source').all();
  const observed = part === 'account' ? historical.results.map(row => [row.id, row.email]) : historical.results.map(row => [row.email, row.source]);
  const expectedRows = part === 'account' ? priorReaders.map((id, i) => [id, priorEmails[i]])
    : priorEmails.flatMap(email => ['boxsized', 'visitnorthwood'].map(source => [email, source]));
  if (JSON.stringify(observed) !== JSON.stringify(expectedRows)) throw new Error('Unexpected prior reader fixture identity set');
  const requestTable = part === 'account' ? 'consumer_data_requests' : 'dsar_requests';
  const requests = await db.prepare(`SELECT count(*) AS n FROM ${requestTable} WHERE request_type='access'`).first();
  const total = (await tableCounts(db, [requestTable]))[requestTable];
  if (requests?.n !== priorReaders.length || total !== priorReaders.length) throw new Error('Unexpected prior reader requests');
}
