// Source-only, pre-cutover mirror. No HTTP mutation route or D1 authority toggle.
// Never pass a hostname/query parameter as the trusted tenant id.
const statuses = new Set(['idea','proposed','accepted','in_progress','blocked','review','done','dropped']);
const sha = /^[0-9a-f]{40}$/;
const hex = /^[0-9a-f]{64}$/;
const appKey = /^[a-z0-9-]+$/;
const taskKey = /^T\d+$/;
const bytes = value => new TextEncoder().encode(value);
const digest = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes(value))),
  b => b.toString(16).padStart(2,'0')).join('');
const positive = value => Number.isSafeInteger(value) && value > 0;
const bounded = (value,n) => typeof value === 'string' && value.length <= n;
const ordered = (a,b) => a < b ? -1 : a > b ? 1 : 0;
const ensure = (condition,message) => { if (!condition) throw new Error(message); };

// Owner/membership is the same verified principal already used by engineeringBoardsFor.
// The tenant binding comes from the authenticated, published D1 config store.
function scope({ tenant, entry, principal, ownerId, boards }) {
  ensure(tenant?.siteId === 'duganlabs' && tenant.domain === 'duganlabs.com'
    && positive(entry?.tenantId) && entry.config?.tenantId === entry.tenantId
    && entry.hostname === tenant.domain && entry.canonicalOrigin === 'https://' + tenant.domain
    && entry.role === 'public_apex' && entry.slug === tenant.siteId
    && entry.config.slug === tenant.siteId && entry.config.status === 'published'
    && entry.config.manifest?.siteId === tenant.siteId, 'PM tenant scope');
  ensure(bounded(ownerId,200) && ownerId && principal?.verified === true && principal.owner === true
    && principal.subject === ownerId && Array.isArray(principal.memberships)
    && principal.memberships.some(m => m.active === true && m.siteId === tenant.siteId && m.role === 'owner'),
    'PM owner required');
  ensure(Array.isArray(boards) && boards.length > 0 && boards.length <= 32, 'PM board scope');
  const apps = boards.map(b => b.app).sort(ordered);
  ensure(apps.includes('duganlabs') && new Set(apps).size === apps.length && apps.every(a => appKey.test(a)),
    'PM board scope');
  return { tenantId: entry.tenantId, apps, actor: ownerId };
}

function normalize(cards) {
  ensure(Array.isArray(cards) && cards.length <= 1000, 'PM task input');
  const seen = new Set();
  return cards.map(card => {
    ensure(typeof card?.id === 'string' && taskKey.test(card.id) && !seen.has(card.id)
      && bounded(card.title,500) && card.title.trim() && statuses.has(card.status)
      && card.props && typeof card.props === 'object' && !Array.isArray(card.props), 'PM task definition');
    seen.add(card.id);
    const entries = Object.entries(card.props).sort(([a],[b]) => ordered(a,b));
    ensure(entries.length <= 100 && entries.every(([k,v]) =>
      /^[a-z][a-z0-9_]*$/.test(k) && bounded(v,32000)), 'PM task properties');
    return { id:card.id,title:card.title,status:card.status,props:Object.fromEntries(entries) };
  }).sort((a,b) => ordered(a.id,b.id));
}
function snapshot(boards,apps) {
  ensure(boards.every(b => b.pm?.app === b.app && Array.isArray(b.pm.project?.backlog)), 'PM source incomplete');
  const data = boards.map(b => ({app:b.app,tasks:normalize(b.pm.project.backlog)}))
    .sort((a,b) => ordered(a.app,b.app));
  ensure(JSON.stringify(data.map(b=>b.app))===JSON.stringify(apps), 'PM board scope mismatch');
  const count=data.reduce((sum,b)=>sum+b.tasks.length,0);
  ensure(count<=1000,'PM snapshot task limit');
  const serialized=JSON.stringify(data);
  ensure(bytes(serialized).length <= 1000000, 'PM snapshot too large');
  return { data, serialized, count };
}
async function current(db,tenantId) {
  const result=await db.prepare(`SELECT a.mode,a.epoch,a.version,a.import_sha,a.import_digest,a.apps_json,
    t.app,t.id,t.version AS task_version,t.definition_json
    FROM pm_authority a LEFT JOIN pm_task t ON t.tenant_id=a.tenant_id
    JOIN tenants owner ON owner.id=a.tenant_id AND owner.slug='duganlabs'
    WHERE a.tenant_id=? ORDER BY t.app,t.id`).bind(tenantId).all();
  ensure(result?.success !== false && !result?.error && Array.isArray(result?.results), 'PM read unavailable');
  const rows=result.results;
  if (!rows.length) return null;
  const a=rows[0];
  ensure(a.mode==='legacy' && a.epoch===1 && positive(a.version) && sha.test(a.import_sha)
    && hex.test(a.import_digest), 'PM mirror authority invalid');
  const apps=JSON.parse(a.apps_json);
  ensure(Array.isArray(apps) && apps.length>0 && apps.every(x=>typeof x==='string' && appKey.test(x))
    && new Set(apps).size===apps.length && apps.every((x,i)=>!i || ordered(apps[i-1],x)<0), 'PM mirror scope invalid');
  const data=apps.map(app=>({app,tasks:[]}));
  const map=new Map(data.map(b=>[b.app,b.tasks]));
  for (const row of rows) {
    if (row.id===null && row.app===null && rows.length===1) continue;
    const card=JSON.parse(row.definition_json);
    ensure(map.has(row.app) && row.id===card.id && row.task_version===a.version, 'PM mirror row invalid');
    map.get(row.app).push(card);
  }
  for (const board of data) board.tasks=normalize(board.tasks);
  ensure(await digest(JSON.stringify(data))===a.import_digest, 'PM mirror digest mismatch');
  return { version:a.version,epoch:a.epoch,sourceSha:a.import_sha,digest:a.import_digest,data };
}

// Internal import only. A trusted caller must pin the exact reviewed Git SHA
// and expected prior mirror version. Git remains the sole mutable PM system.
export async function importPmMirror(db,context,{sourceSha,expectedVersion}) {
  const {tenantId,apps,actor}=scope(context);
  ensure(typeof sourceSha==='string' && sha.test(sourceSha) && Number.isSafeInteger(expectedVersion)
    && expectedVersion>=0 && expectedVersion<Number.MAX_SAFE_INTEGER,'PM provenance required');
  const s=snapshot(context.boards,apps);
  const hash=await digest(s.serialized);
  const before=await current(db,tenantId);
  // Idempotent retry is allowed only for the *current* matching exact import.
  if (before?.sourceSha===sourceSha) {
    ensure(before.digest===hash,'PM same revision conflict');
    return {version:before.version,digest:hash,noOp:true,count:s.count};
  }
  ensure((before?.version??0)===expectedVersion,'PM stale import');
  const eventId=await digest(JSON.stringify([sourceSha,hash]));
  const result=await db.prepare(`INSERT INTO pm_task_event(tenant_id,event_id,epoch,expected_version,new_version,actor,event_type,source_sha,provenance_digest,snapshot_json)
    VALUES(?,?,1,?,?,?,'import',?,?,?)`).bind(tenantId,eventId,expectedVersion,expectedVersion+1,actor,sourceSha,hash,s.serialized).run();
  // D1 can include trigger writes in changes. Verify the exact projection below.
  ensure(result?.success!==false && !result?.error && positive(result?.meta?.changes),'PM import unavailable');
  const after=await current(db,tenantId);
  ensure(after?.version===expectedVersion+1 && after.digest===hash && after.sourceSha===sourceSha,'PM import verification mismatch');
  return {version:after.version,digest:hash,noOp:false,count:s.count};
}

// Compare only. Existing Git board remains what is rendered. No fallback
// substitutes data from a different tenant or falsely labels stale as current.
export async function comparePmMirror(db,context) {
  const {tenantId,apps}=scope(context);
  const s=snapshot(context.boards,apps);
  const before=await current(db,tenantId);
  if (!before) return {state:'missing'};
  const match=await digest(s.serialized)===before.digest;
  return {state:match?'matching':'stale',sourceSha:before.sourceSha,version:before.version,count:s.count};
}
