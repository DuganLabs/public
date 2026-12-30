import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import '../../../services/leads/test/_ts.mjs';

const platform = new URL('../../../apps/greenput-platform/workspace/', import.meta.url);
const migration = name => readFileSync(new URL('migrations/' + name + '.sql', platform), 'utf8');

// Resolve only the two workspace aliases used by the real offer/accept code.
async function poolApi() {
  const loader = registerHooks({
    resolve(spec, ctx, next) {
      if (['@greenput/shared/models', '@greenput/shared/consent'].includes(spec)) {
        return { shortCircuit: true, url: new URL('libs/shared/' + spec.split('/').at(-1) + '/src/index.ts', platform).href };
      }
      return next(spec, ctx);
    },
  });
  try { return await import(new URL('apps/api/src/lib/pool.ts', platform)); }
  finally { loader.deregister(); }
}

// Restore the three empty pool tables to their pre-060 shape in the
// in-memory test database, then exercise the additive migration path.
function upgradePool(db) {
  assert.equal(db.location('main'), null);
  db.exec('DROP TABLE lead_transfers; DROP TABLE lead_offers; DROP TABLE consent_records');
  db.exec(migration('036-consent-records'));
  db.exec(migration('037-pool-mechanism'));
  const additions = migration('060-pool-authorization');
  assert.match(additions, /^-- @apply: per-statement/);
  for (const sql of additions.replace(/--.*$/gm, '').split(';')) if (sql.trim()) db.exec(sql);
  db.exec(migration('061-pool-receipt-triggers'));
  assert.equal(db.prepare(`SELECT count(*) AS n FROM sqlite_schema WHERE type='trigger'
    AND name IN ('trg_pool_offer_binding','trg_pool_transfer_receipt')`).get().n, 2);
}

export async function assertPoolRefusals({ account, leads }, consumerId, refuse) {
  const { db, DB } = account;
  upgradePool(db);
  const { offerLead, acceptLeadOffer } = await poolApi();
  const totals = () => [db, leads.db].map(store => store.prepare('SELECT total_changes() AS n').get().n);
  const check = async (stage, expected) => {
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [], stage);
    const counts = ['consent_records', 'lead_offers', 'lead_transfers', 'lead_deliveries']
      .map(table => db.prepare('SELECT count(*) AS n FROM ' + table).get().n);
    assert.deepEqual(counts, expected, stage);
    const before = totals();
    await refuse(stage);
    assert.deepEqual(totals(), before, stage + ' must not change either store');
  };
  const target = db.prepare(`SELECT l.workspace_id, l.customer_id, c.created_by, a.email
    FROM consumer_provider_links l JOIN consumer_accounts a ON a.id=l.consumer_id
    JOIN customers c ON c.id=l.customer_id AND c.workspace_id=l.workspace_id
    WHERE l.consumer_id=?`).get(consumerId);
  const { workspace_id: receiver, customer_id: customer, created_by: user } = target;
  const delivery = leadId => {
    db.prepare(`INSERT INTO opportunities (id,workspace_id,lead_id,customer_id,title,created_by)
      VALUES ('pool-opportunity',?,?,?,'Fixture',?)`).run(receiver, leadId, customer, user);
    db.prepare(`INSERT INTO jobs (id,workspace_id,opportunity_id,customer_id,job_number,title,scheduled_start,scheduled_end,created_by)
      VALUES ('pool-job',?,'pool-opportunity',?,'fixture-job-number','Fixture','2026-10-20T10:00:00Z','2026-10-20T11:00:00Z',?)`)
      .run(receiver, customer, user);
    db.prepare(`INSERT INTO lead_deliveries (id,lead_id,workspace_id,job_id,user_id,slot_start,slot_end)
      SELECT 'delivery', ?, workspace_id, id, created_by, scheduled_start, scheduled_end FROM jobs WHERE id='pool-job'`).run(leadId);
  };

  // Delivery must stop the linked account independently, before any consumer,
  // consent or transfer rows exist. Use only a local fixture for the booking.
  db.prepare(`INSERT INTO leads (id,workspace_id,first_name,last_name,created_by)
    VALUES ('local-lead',?,'Fixture','Lead',?)`).run(receiver, user);
  delivery('local-lead');
  await check('linked delivery', [0, 0, 0, 1]);
  db.exec(`DELETE FROM lead_deliveries WHERE id='delivery';
    DELETE FROM jobs WHERE id='pool-job';
    DELETE FROM opportunities WHERE id='pool-opportunity';
    DELETE FROM leads WHERE id='local-lead'`);

  db.exec("INSERT INTO workspaces (id,name) VALUES ('pool-origin','Fixture origin')");
  db.prepare(`INSERT INTO users (id,workspace_id,first_name,last_name,email,role,password_hash)
    SELECT 'pool-owner','pool-origin','Fixture','Origin',email,'owner','' FROM consumer_accounts WHERE id<>? LIMIT 1`).run(consumerId);
  db.prepare(`INSERT INTO leads (id,workspace_id,first_name,last_name,email,status,service_type,qualified_at,updated_at,created_by)
    VALUES ('pool-lead','pool-origin','Fixture','Lead',?,'qualified','ev-charger-install',
      '2026-10-16T08:00:00Z','2026-10-16T08:00:00Z','pool-owner')`).run(target.email);
  db.prepare(`INSERT INTO consent_records (id,workspace_id,lead_id,consumer_email,fields,allow_network_reroute,source,
    consent_text,granted_at,reroute_verified_at,reroute_expires_at,reroute_lead_version,reroute_wording_version,reroute_to_workspace_id)
    SELECT 'origin-grant',workspace_id,id,email,'["name","email","job_details"]',1,'public_form','Synthetic transfer only',
      updated_at,updated_at,'2026-10-18T08:00:00Z',updated_at,'pool-reroute-v1',? FROM leads WHERE id='pool-lead'`).run(receiver);
  await check('consent before offer', [1, 0, 0, 0]);
  const now = new Date('2026-10-17T08:00:00Z');
  const offer = await offerLead({ DB }, { leadId: 'pool-lead', fromWorkspaceId: 'pool-origin', toWorkspaceId: receiver, now });
  assert.equal(offer.ok, true, offer.reason);
  await check('open offer', [1, 1, 0, 0]);
  const transfer = await acceptLeadOffer({ DB }, { offerId: offer.offerId, toWorkspaceId: receiver, now });
  assert.equal(transfer.ok, true, transfer.reason);
  assert.equal(db.prepare(`SELECT count(*) AS n FROM lead_transfers t JOIN lead_offers o ON o.id=t.offer_id
    JOIN consent_records c ON c.id=t.receiver_consent_id AND c.workspace_id=t.to_workspace_id
    JOIN leads l ON l.id=t.lead_id AND l.workspace_id=t.to_workspace_id
    WHERE t.origin_consent_id='origin-grant' AND o.status='accepted' AND t.to_workspace_id=?`).get(receiver).n, 1);
  await check('accepted transfer', [2, 1, 1, 0]);
  delivery('pool-lead');
  await check('delivery after transfer', [2, 1, 1, 1]);
}
