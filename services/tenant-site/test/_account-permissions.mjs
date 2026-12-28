import { providerFixture } from './_provider-grants.mjs';
import { consumerId, sql } from '../../../libs/greenput/test/governance-fixture.mjs';

export const origin = 'https://account.greenput.com';
export const page = 'account.greenput.com/';

export async function accountPermissions(t) {
  const context = await providerFixture(t);
  const { env, data } = context;
  env.GREENPUT_OWNER_ID = consumerId;
  env.GREENPUT_PROVIDER_OPERATOR = { ...env.GREENPUT_PROVIDER_OPERATOR, subject: consumerId };
  env.GREENPUT_DSAR_MODE = 'reviewed';
  env.GREENPUT_ACCOUNT_PERMISSIONS_ENABLED = 'true';
  data.db.exec(sql('migrations/054-consumer-requests.sql'));
  data.db.prepare("UPDATE consumer_accounts SET email='owner@example.com' WHERE id=?").run(consumerId);

  // One recent completion, with enough time for a real browser to select it.
  const completedAt = Date.now() - 30000;
  const end = new Date(completedAt).toISOString();
  data.db.prepare("UPDATE jobs SET scheduled_start=?, scheduled_end=?, actual_end=? WHERE id='job'")
    .run(new Date(completedAt - 3600000).toISOString(), end, end);
  data.db.exec("UPDATE consumer_data_policies SET retention_ms=3600000 WHERE id='keep'");
  return { ...context, completedAt };
}
