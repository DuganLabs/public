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

/** A fake page and a browser that enforces one pending WebAuthn request. */
async function harness(t, { beforeGet = false, modal = 'ok', ignoreAbort = false } = {}) {
  const log = [];
  let pending = null;
  let optionsCalls = 0;
  const options = Promise.withResolvers();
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
        setImmediate(() => {
          if (modal === 'dismiss') return settle(reject)(new DOMException('dismissed', 'NotAllowedError'));
          const b = new Uint8Array([1, 2, 3]).buffer;
          settle(resolve)({ id: 'cred', response: { clientDataJSON: b, authenticatorData: b, signature: b } });
        });
      });
    },
  };
  const fetch = async (url) => {
    if (url.endsWith('/login/options')) {
      optionsCalls += 1;
      if (beforeGet && optionsCalls === 1) await options.promise;
      return { ok: true, json: async () => ({ ok: true, challenge: 'AAAA', rpId: 't4bs.com', allowCredentials: [] }) };
    }
    if (url.endsWith('/login/verify')) return { ok: true, json: async () => ({ ok: true, redirect: '/owner' }) };
    throw new Error('unexpected ' + url);
  };
  const PublicKeyCredential = { isConditionalMediationAvailable: async () => true };
  const window = { PublicKeyCredential, matchMedia: () => ({ matches: true }) };
  const run = new Function('window', 'document', 'navigator', 'location', 'fetch', 'PublicKeyCredential', 'matchMedia', clientScript());
  run(window, document, { credentials }, location, fetch, PublicKeyCredential, window.matchMedia);
  // Choose the race boundary explicitly: options still in flight or autofill already pending.
  await t.waitFor(() => beforeGet ? assert.equal(optionsCalls, 1) : assert.deepEqual(log, ['get conditional']));
  return {
    log, st, location, label,
    click: () => { submit({ preventDefault() {} }); options.resolve(); },
  };
}

test('a click while autofill is waiting signs in (the conditional request is aborted first)', async (t) => {
  const h = await harness(t);
  assert.deepEqual(h.log, ['get conditional']);
  h.click();
  await t.waitFor(() => assert.equal(h.location.assigned, '/owner'));
  assert.equal(h.st.textContent.includes('didn’t complete'), false, h.st.textContent);
  assert.deepEqual(h.log, ['get conditional', 'get optional']);
});

test('a click before autofill has asked never lets autofill start a second request', async (t) => {
  const h = await harness(t, { beforeGet: true });
  h.click();
  await t.waitFor(() => assert.equal(h.location.assigned, '/owner'));
  assert.deepEqual(h.log, ['get optional']);
});

test('five sign-ins in a row with the click racing autofill all succeed', async (t) => {
  for (let i = 0; i < 5; i++) {
    const beforeGet = i % 2 === 0;
    const h = await harness(t, { beforeGet });
    h.click();
    await t.waitFor(() => assert.equal(h.location.assigned, '/owner', 'run ' + (i + 1) + ': ' + h.st.textContent));
    assert.deepEqual(h.log, beforeGet ? ['get optional'] : ['get conditional', 'get optional']);
  }
});

test('a dismissed prompt says so, resets the button and restarts autofill', async (t) => {
  const h = await harness(t, { modal: 'dismiss' });
  h.click();
  await t.waitFor(() => assert.equal(h.log.length, 3));
  assert.equal(h.st.textContent, 'Passkey prompt was dismissed.');
  assert.equal(h.label.textContent, 'Sign in with passkey');
  assert.equal(h.location.assigned, null);
  assert.deepEqual(h.log, ['get conditional', 'get optional', 'get conditional']);
});

test("a click does not hang when the browser ignores the abort of the autofill request", async (t) => {
  const h = await harness(t, { ignoreAbort: true });
  assert.deepEqual(h.log, ['get conditional']);
  const start = Date.now();
  h.click();
  await t.waitFor(() => assert.equal(h.st.textContent, 'Sign-in didn’t complete. Try again.'), { timeout: 3500 });
  assert.ok(Date.now() - start < 3500);
  // The wait ended: the click went ahead (here the stuck autofill request refuses the modal
  // get, so the page reports it and the button is usable again), instead of hanging forever.
  assert.ok(h.log.includes('get optional'), h.log.join(','));
  assert.equal(h.st.textContent, 'Sign-in didn’t complete. Try again.');
  assert.equal(h.label.textContent, 'Sign in with passkey');
});
