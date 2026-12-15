// greenput/T21 (CDO QA): while the signup form is submitting, the submit button
// reads "Subscribing…" and is disabled, and the status text matches. On error the
// original label comes back and the button is re-enabled.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { landing } from '../src/render.js';
import { withBrand } from '../src/brand.js';

const site = withBrand({ name: 'GreenPut', domain: 'greenput.com', source: 'greenput', headline: 'GreenPut', idea: 'x', brand: { primary: '#1d6b4f' } });

function clientScript() {
  const doc = String(landing(site, {}, { nonce: 'n' }));
  const m = doc.match(/<script nonce="n">([\s\S]*?)<\/script>/);
  assert.ok(m, 'landing inlines the signup client script');
  const label = doc.match(/<button class="btn" type="submit">([^<]*)<\/button>/);
  assert.ok(label, 'signup form has a submit button');
  return { src: m[1], label: label[1] };
}

function element(props = {}) {
  const attrs = {};
  const listeners = {};
  return {
    ...props,
    addEventListener(type, fn) { (listeners[type] ??= []).push(fn); },
    async fire(type, ev = {}) { for (const fn of listeners[type] ?? []) await fn(ev); },
    setAttribute(k, v) { attrs[k] = String(v); },
    removeAttribute(k) { delete attrs[k]; },
    getAttribute(k) { return k in attrs ? attrs[k] : null; },
    focus() {},
  };
}

// Runs the real inline client script against a minimal DOM; `respond` decides the fetch outcome.
function harness(respond) {
  const { src, label } = clientScript();
  const status = element({ className: 'status', textContent: '' });
  status.classList = { contains: (c) => String(status.className).split(/\s+/).includes(c) };
  const email = element({ value: 'synthetic+t21@example.com', checkValidity: () => true });
  const consent = element({ checked: true });
  const button = element({ textContent: label, disabled: false });
  const form = element({
    email, consent, elements: {}, dataset: { sitekey: '' }, action: '/api/lead',
    querySelector: (sel) => (sel === 'button[type="submit"]' ? button : null),
  });
  const doc = {
    getElementById: (id) => ({ lead: form, status, 'joined-tpl': { content: { cloneNode: () => ({}) } } })[id] ?? null,
    querySelector: () => ({ focus() {} }),
    createElement: () => element({}),
    head: { append() {} },
  };
  form.replaceWith = () => {};
  let release;
  const gate = new Promise((r) => { release = r; });
  const calls = [];
  const sandbox = {
    document: doc,
    FormData: class { constructor() { this.d = {}; } set(k, v) { this.d[k] = v; } },
    fetch: async (url, init) => { calls.push({ url, init }); await gate; return respond(); },
    setInterval, clearInterval, setTimeout, clearTimeout,
  };
  sandbox.window = sandbox;
  vm.runInNewContext(src, sandbox);
  const submit = () => form.fire('submit', { preventDefault() {} });
  return { status, button, label, submit, release, calls };
}

const tick = () => new Promise((r) => setTimeout(r, 10));
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('T21: submitting shows "Subscribing…" on the disabled button and in the status', async () => {
  const h = harness(() => json(200, { ok: true }));
  const pending = h.submit();
  await tick();
  assert.equal(h.calls.length, 1, 'the signup request is in flight');
  assert.equal(h.button.textContent, 'Subscribing…');
  assert.equal(h.button.disabled, true);
  assert.equal(h.button.getAttribute('aria-busy'), 'true');
  assert.equal(h.status.textContent, 'Subscribing…');
  assert.equal(h.status.getAttribute('role'), 'status');
  h.release();
  await pending;
});

test('T21: a server error restores the original button label and re-enables it', async () => {
  const h = harness(() => json(500, { ok: false, message: 'Something went wrong.' }));
  const pending = h.submit();
  await tick();
  assert.equal(h.button.textContent, 'Subscribing…');
  assert.equal(h.button.disabled, true);
  h.release();
  await pending;
  assert.notEqual(h.label, 'Subscribing…');
  assert.equal(h.button.textContent, h.label);
  assert.equal(h.button.disabled, false);
  assert.equal(h.button.getAttribute('aria-busy'), 'false');
  assert.equal(h.status.textContent, 'Something went wrong.');
  assert.equal(h.status.getAttribute('role'), 'alert');
});

test('T21: a network failure restores the original button label and re-enables it', async () => {
  const h = harness(() => { throw new Error('offline'); });
  const pending = h.submit();
  await tick();
  assert.equal(h.button.textContent, 'Subscribing…');
  h.release();
  await pending;
  assert.equal(h.button.textContent, h.label);
  assert.equal(h.button.disabled, false);
  assert.equal(h.status.getAttribute('role'), 'alert');
});
