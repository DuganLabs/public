// T22: the sender wiring is declared as code, mail settings come only from Doppler through the deploy, and every public site runs double opt-in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appDir } from '../../../tools/deploy/app-dir.mjs';

const root = new URL('../../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8').replace(/\r\n/g, '\n');

test('dl-greenput declares the EMAIL send_email binding in production only, restricted to notify.greenput.com', () => {
  const [prod, staging = ''] = read('apps/greenput/wrangler.toml').split(/^\[env\.staging\]/m);
  const m = prod.match(/\[\[send_email\]\]\nname = "EMAIL"\nallowed_sender_addresses = \[([^\]]*)\]/);
  assert.ok(m, 'production needs [[send_email]] name = "EMAIL" with allowed_sender_addresses');
  const addrs = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  assert.ok(addrs.length > 0 && addrs.every((a) => /^[^@\s]+@notify\.greenput\.com$/.test(a)), 'only notify.greenput.com senders');
  assert.ok(!/send_email/.test(staging), 'staging must not be able to send');
});

test('EMAIL_FROM and MAIL_SENDING come from Doppler through the deploy, never from [vars]', () => {
  assert.ok(!/^(EMAIL_FROM|MAIL_SENDING)\s*=/m.test(read('apps/greenput/wrangler.toml')));
  const deploy = JSON.parse(read('apps/greenput/deploy.json'));
  for (const n of ['OWNER_EMAILS', 'OWNER_AUTH_SECRET', 'OWNER_SETUP_TOKEN', 'EMAIL_FROM', 'MAIL_SENDING']) assert.ok(deploy.secrets.includes(n), n);
  const ci = read('.github/workflows/ci.yml');
  for (const n of ['EMAIL_FROM', 'MAIL_SENDING']) assert.equal(ci.split('          ' + n + ': ${{ secrets.' + n + ' }}').length - 1, 1, n + ' is mapped for the production deploy only');
  for (const n of ['MAIL_POSTAL_ADDRESS', 'MAIL_TEST_TOKEN', 'MAIL_TEST_ALLOW']) {
    assert.ok(deploy.secrets.includes(n), n);
    assert.equal(ci.split('          ' + n + ': ${{ secrets.' + n + ' }}').length - 1, 1, n + ' is mapped for the production deploy only');
    assert.ok(JSON.parse(read('tools/secrets/manifest.json')).workers['dl-greenput'].secrets.includes(n), n);
    assert.ok(!JSON.parse(read('tools/secrets/manifest.json')).workers['dl-greenput-staging'].secrets.includes(n), 'staging ' + n);
  }
  const leads = JSON.parse(read('services/leads/deploy.json'));
  for (const n of ['BOOKING_LINK_SECRET', 'MAIL_EVENTS_SECRET']) assert.ok(leads.secrets.includes(n), n);
  const manifest = JSON.parse(read('tools/secrets/manifest.json'));
  for (const n of ['EMAIL_FROM', 'MAIL_SENDING']) { assert.ok(manifest.workers['dl-greenput'].secrets.includes(n), n); assert.ok(!manifest.workers['dl-greenput-staging'].secrets.includes(n), 'staging ' + n); }
  assert.ok(manifest.workers['dl-leads'].secrets.includes('MAIL_EVENTS_SECRET'));
});

const ALL_SITES = ['greenput', 'basenative', 'boxsized', 'duganlabs', 'hipowerinc', 'pendingbusiness', 't4bs', 'theduganhouse', 'visitnorthwood', 'warrendugan', 'warrenmd'];
const LEGACY_WORKERS = {
  greenput: 'apps/greenput',
  basenative: 'apps/basenative/www',
  duganlabs: 'apps/duganlabs/www',
  pendingbusiness: 'apps/pendingbusiness/www',
  t4bs: 'apps/t4bs/www',
  warrendugan: 'apps/warrendugan/www',
  'tenant-site': 'services/tenant-site',
};

test('all 11 public sites send the signup verification email: double opt-in on, EMAIL binding in production only, mail settings from Doppler', () => {
  const manifest = JSON.parse(read('tools/secrets/manifest.json'));
  for (const app of ALL_SITES) {
    assert.equal(JSON.parse(read(appDir(app) + '/content.json')).signup?.doubleOptIn?.enabled, true, app + ' double opt-in');
  }
  for (const [app, dir] of Object.entries(LEGACY_WORKERS)) {
    const toml = read(dir + '/wrangler.toml');
    const [prod, staging = ''] = toml.split(/^\[env\.staging\]/m);
    assert.match(prod, /\[\[send_email\]\]\nname = "EMAIL"\nallowed_sender_addresses = \["hello@notify\.greenput\.com"\]/, app + ' EMAIL binding');
    assert.ok(!/send_email/.test(staging), app + ' staging must not be able to send');
    assert.ok(!/^(EMAIL_FROM|MAIL_SENDING)\s*=/m.test(toml), app + ' no mail [vars]');
    const deploy = JSON.parse(read(dir + '/deploy.json'));
    for (const n of ['OWNER_EMAILS', 'OWNER_AUTH_SECRET', 'OWNER_SETUP_TOKEN', 'EMAIL_FROM', 'MAIL_SENDING']) assert.ok(deploy.secrets.includes(n), app + ' deploy ' + n);
    const worker = toml.match(/^name = "([^"]+)"/m)[1];
    for (const n of ['EMAIL_FROM', 'MAIL_SENDING']) {
      assert.ok(manifest.workers[worker].secrets.includes(n), worker + ' ' + n);
      assert.ok(!manifest.workers[worker + '-staging'].secrets.includes(n), worker + '-staging ' + n);
    }
  }
});
