// The shared login's client script against the browser rule that only one WebAuthn
// get() may be pending (Chrome: OperationError "A request is already pending.").
// t4bs/T7: the login page starts a conditional (autofill) request on load; a click on the
// passkey button then started a second, modal request, which the browser refused, and the
// page said "Sign-in didn't complete. Try again." whenever the click lost that race.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { login } from '../src/render.js';
import { withBrand } from '../src/brand.js';

const C = withBrand(JSON.parse(readFileSync(new URL('../../../services/tenant-site/tenants/t4bs/content.json', import.meta.url), 'utf8')));

function clientScript() {
  const html = login(C, { nonce: 'n', host: 'private.t4bs.com' }).toString();
  const scripts = [...html.matchAll(/<script nonce="n">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const s = scripts.find((x) => x.includes('passkey-login'));
  assert.ok(s, 'login page carries the passkey script');
  return s;
}

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** A fake page and a browser that enforces one pending WebAuthn request. */
function harness({ condOptionsDelay = 0, modalOptionsDelay = 0, modal = 'ok', ignoreAbort = false } = {}) {
  const log = [];
  let pending = null;
  let optionsCalls = 0;
  const label = { textContent: 'Sign in with passkey' };
  const classes = new Set();
  const btn = {
    disabled: false,
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
    querySelector: (sel) => (sel === '.btn-label' ? label : null),
    prepend() {},
  };
  let submit = null;
  const lf = { addEventListener: (ev, fn) => { if (ev === 'submit') submit = fn; }, querySelector: () => btn };
  const st = { className: '', textContent: '', setAttribute() {} };
  const document = {
    getElementById: (id) => ({ 'passkey-login': lf, 'passkey-enroll': null, 'auth-status': st })[id] ?? null,
    createElement: () => ({ className: '', setAttribute() {}, remove() {} }),
  };
  const location = { search: '?next=/owner', assigned: null, assign(u) { this.assigned = u; } };
  const credentials = {
    get(opts) {
      const m = opts.mediation;
      log.push('get ' + m);
      if (pending) return Promise.reject(new DOMException('A request is already pending.', 'OperationError'));
      return new Promise((resolve, reject) => {
        pending = m;
        const settle = (fn) => (v) => { pending = null; fn(v); };
        if (m === 'conditional') {
          if (!ignoreAbort) opts.signal?.addEventListener('abort', () => settle(reject)(new DOMException('aborted', 'AbortError')));
          return; // waits for the user to pick from autofill: never, here
        }
        setTimeout(() => {
          if (modal === 'dismiss') return settle(reject)(new DOMException('dismissed', 'NotAllowedError'));
          const b = new Uint8Array([1, 2, 3]).buffer;
          settle(resolve)({ id: 'cred', response: { clientDataJSON: b, authenticatorData: b, signature: b } });
        }, 5);
      });
    },
  };
  const fetch = async (url) => {
    if (url.endsWith('/login/options')) {
      optionsCalls += 1;
      await tick(optionsCalls === 1 ? condOptionsDelay : modalOptionsDelay);
      return { ok: true, json: async () => ({ ok: true, challenge: 'AAAA', rpId: 't4bs.com', allowCredentials: [] }) };
    }
    if (url.endsWith('/login/verify')) return { ok: true, json: async () => ({ ok: true, redirect: '/owner' }) };
    throw new Error('unexpected ' + url);
  };
  const PublicKeyCredential = { isConditionalMediationAvailable: async () => true };
  const window = { PublicKeyCredential, matchMedia: () => ({ matches: true }) };
  const run = new Function('window', 'document', 'navigator', 'location', 'fetch', 'PublicKeyCredential', 'matchMedia', clientScript());
  run(window, document, { credentials }, location, fetch, PublicKeyCredential, window.matchMedia);
  return {
    log, st, location, label,
    click: () => submit({ preventDefault() {} }),
  };
}

test('a click while autofill is waiting signs in (the conditional request is aborted first)', async () => {
  const h = harness();
  for (let i = 0; i < 200 && !h.log.includes('get conditional'); i++) await tick(5); // autofill request is pending
  assert.deepEqual(h.log, ['get conditional']);
  h.click();
  await tick(40);
  assert.equal(h.st.textContent.includes('didn’t complete'), false, h.st.textContent);
  assert.equal(h.location.assigned, '/owner');
  assert.deepEqual(h.log, ['get conditional', 'get optional']);
});

test('a click before autofill has asked never lets autofill start a second request', async () => {
  const h = harness({ condOptionsDelay: 20 });
  await tick(1);
  h.click();
  await tick(60);
  assert.equal(h.location.assigned, '/owner');
  assert.deepEqual(h.log, ['get optional']);
});

test('five sign-ins in a row with the click racing autofill all succeed', async () => {
  for (let i = 0; i < 5; i++) {
    const h = harness({ condOptionsDelay: i % 2 ? 0 : 3, modalOptionsDelay: i });
    await tick(i);
    h.click();
    await tick(60);
    assert.equal(h.location.assigned, '/owner', 'run ' + (i + 1) + ': ' + h.st.textContent);
  }
});

test('a dismissed prompt says so, resets the button and restarts autofill', async () => {
  const h = harness({ modal: 'dismiss' });
  for (let i = 0; i < 200 && !h.log.includes('get conditional'); i++) await tick(5);
  h.click();
  for (let i = 0; i < 40 && h.log.length < 3; i++) await tick(10);
  assert.equal(h.st.textContent, 'Passkey prompt was dismissed.');
  assert.equal(h.label.textContent, 'Sign in with passkey');
  assert.equal(h.location.assigned, null);
  assert.deepEqual(h.log, ['get conditional', 'get optional', 'get conditional']);
});

test("a click does not hang when the browser ignores the abort of the autofill request", async () => {
  const h = harness({ ignoreAbort: true });
  for (let i = 0; i < 200 && !h.log.includes('get conditional'); i++) await tick(5);
  assert.deepEqual(h.log, ['get conditional']);
  const t = Date.now();
  h.click();
  await tick(2600);
  assert.ok(Date.now() - t < 3500);
  // The wait ended: the click went ahead (here the stuck autofill request refuses the modal
  // get, so the page reports it and the button is usable again), instead of hanging forever.
  assert.ok(h.log.includes('get optional'), h.log.join(','));
  assert.equal(h.st.textContent, 'Sign-in didn’t complete. Try again.');
  assert.equal(h.label.textContent, 'Sign in with passkey');
});
