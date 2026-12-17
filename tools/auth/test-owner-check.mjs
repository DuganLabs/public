// Read-only test owner (svc-test-owner) check: signs in to a private.<domain> owner area with a CDP virtual
// WebAuthn authenticator and loads pages (GET only; never submits). Secrets come only from the environment,
// injected by `doppler run -p duganlabs -c <cfg> --`; nothing secret is printed or written except --enroll's
// key file (TEST_OWNER_KEY_OUT, mode 600), which tools/auth/test-owner.md says to load into Doppler and delete.
// Env: TEST_OWNER_EMAILS, TEST_OWNER_CREDENTIALS (JSON {rpId: {id: base64url, key: base64 PKCS#8}}), OWNER_SETUP_TOKEN (--enroll only).
import { chromium } from 'playwright';
import fs from 'fs/promises';

const args = process.argv.slice(2);
const enroll = args.includes('--enroll');
const baseIdx = args.indexOf('--base');
const base = baseIdx !== -1 ? args[baseIdx + 1] : null;
const paths = baseIdx !== -1 ? args.slice(baseIdx + 2).filter(a => !a.startsWith('--')) : [];

if (!base) {
  console.error('Missing --base origin');
  process.exit(1);
}

const EMAIL = process.env.TEST_OWNER_EMAILS?.split(',')[0];
let CREDS = {};
try { CREDS = JSON.parse(process.env.TEST_OWNER_CREDENTIALS || '{}'); } catch { console.error('TEST_OWNER_CREDENTIALS is not JSON'); process.exit(2); }
const SETUP_TOKEN = process.env.OWNER_SETUP_TOKEN;
const KEY_OUT = process.env.TEST_OWNER_KEY_OUT;

const urlObj = new URL(base);
// Same rule as relyingPartyId(): the registrable domain on private.<domain>, the full host on a staging workers.dev Worker.
const rpId = urlObj.hostname.startsWith('private.') ? urlObj.hostname.slice('private.'.length) : urlObj.hostname;
if (!EMAIL) { console.error('TEST_OWNER_EMAILS is not set'); process.exit(2); }

function b64urlToB64(b64url) {
  return b64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(b64url.length + (4 - b64url.length % 4) % 4, '=');
}

function b64ToB64url(b64) {
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function run() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);

  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true
    }
  });

  try {
    if (enroll) {
      await page.goto(`${base}/owner-setup`);
      await page.fill('#enroll-email', EMAIL);
      await page.fill('#setup-token', SETUP_TOKEN);
      await page.click('#enroll-btn');
      await page.waitForURL(url => url.pathname !== '/owner-setup', { timeout: 20000 });

      const credentials = await cdp.send('WebAuthn.getCredentials', { authenticatorId });
      const cred = credentials.credentials[0];
      const idB64url = b64ToB64url(Buffer.from(cred.credentialId, 'base64').toString('base64'));

      if (!KEY_OUT) { console.error('Set TEST_OWNER_KEY_OUT for --enroll'); process.exit(2); }
      await fs.writeFile(KEY_OUT, JSON.stringify({ rpId, id: idB64url, key: cred.privateKey }), { mode: 0o600 });
      console.log(`ENROLLED rpId=${rpId}`);
      process.exit(0);
    } else {
      const mine = CREDS[rpId];
      if (!mine?.id || !mine?.key) { console.error(`No test-owner credential for ${rpId}`); process.exit(2); }
      const credIdB64 = b64urlToB64(mine.id);
      await cdp.send('WebAuthn.addCredential', {
        authenticatorId,
        credential: {
          credentialId: credIdB64,
          isResidentCredential: false,
          rpId,
          privateKey: mine.key,
          signCount: Math.floor(Date.now() / 1000)
        }
      });

      await page.goto(`${base}/login`);
      await page.click('#passkey-btn');

      try {
        // The shared login may sit under a mount (/owner/login on PendingBusiness and T4BS, brief F5).
        await page.waitForFunction(() => !window.location.pathname.endsWith('/login'), { timeout: 20000 });
      } catch (e) {
        const statusText = await page.textContent('#status').catch(() => '');
        console.error(`LOGIN FAILED ${statusText}`);
        process.exit(1);
      }
    }

    let allSuccess = true;
    for (const p of paths) {
      const res = await page.goto(`${base}${p}`, { waitUntil: 'domcontentloaded' });
      const finalPath = new URL(page.url()).pathname;
      const signedIn = !finalPath.endsWith('/login');

      const h1s = await page.locator('h1').allTextContents().then(t => t.slice(0, 3));
      const h2s = await page.locator('h2').allTextContents().then(t => t.slice(0, 8).map(s => s.trim()));
      const cards = await page.locator('article, .card, li.card, [data-card]').count();
      const forms = await page.locator('form').count();

      const fields = [];
      if (forms > 0) {
        const fieldNames = await page.evaluate(() => {
          const names = [];
          document.querySelectorAll('form input, form select, form textarea').forEach(el => {
            if (el.type !== 'hidden' && el.name) names.push(el.name);
          });
          return names;
        });
        fields.push(...fieldNames);
      }

      const data = {
        path: p,
        status: res.status(),
        finalPath,
        title: await page.title(),
        h1: h1s,
        h2: h2s,
        cards,
        forms,
        fields,
        signedIn
      };

      console.log(JSON.stringify(data));
      if (res.status() !== 200 || !signedIn) allSuccess = false;
    }

    if (!allSuccess) process.exit(1);

  } finally {
    await browser.close();
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
