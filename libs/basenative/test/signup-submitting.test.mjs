// greenput/T21 (CDO QA): while the signup form is submitting, the submit button
// reads "Requesting…" (greenput/T38: was "Subscribing…") and is disabled, and the status text matches. On error the
// original label comes back and the button is re-enabled.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { landing, leadFormPage } from '../src/render.js';
import { withBrand } from '../src/brand.js';

const site = withBrand({ name: 'GreenPut', domain: 'greenput.com', source: 'greenput', headline: 'GreenPut', idea: 'x', brand: { primary: '#1d6b4f' } });

function clientScript(choices) {
  const doc = choices ? String(leadFormPage({
    ...site, privateForm: true, leadForm: { fields: ['phone'], smsConsent: { requireChoice: true, text: 'Text me.' } },
  }, {}, { nonce: 'n', email: 'owner@example.com' })) : String(landing(site, {}, { nonce: 'n' }));
  const m = doc.match(/<script nonce="n">([\s\S]*?)<\/script>/);
  assert.ok(m, 'landing inlines the signup client script');
  const label = doc.match(/<button class="btn" type="submit"[^>]*>((?:[^<]|<(?!\/button>))*)<\/button>/);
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
function harness(respond, options = {}) {
  const { src, label } = clientScript();
  const status = element({ className: 'status', textContent: '' });
  status.classList = { contains: (c) => String(status.className).split(/\s+/).includes(c) };
  const email = element({ value: 'synthetic+t21@example.com', checkValidity: () => true });
  const consent = element({ checked: true });
  const button = element({ textContent: label, disabled: false });
  const form = element({
    querySelectorAll: () => [], // This challenge fixture has no telephone controls.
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
    fetch: async (url, init) => { calls.push({ url, init }); await gate; return respond(init); },
    AbortController,
    setInterval, clearInterval, setTimeout, clearTimeout,
    ...options,
  };
  sandbox.window = sandbox;
  vm.runInNewContext(src, sandbox);
  const submit = () => form.fire('submit', { preventDefault() {} });
  return { doc, form, status, email, consent, button, label, submit, release, calls };
}

const tick = () => new Promise((r) => setTimeout(r, 10));
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

test('invalid signup reveals a fitting form without pushing the focused field behind the header or keyboard', async () => {
  const viewport = { height: 320 };
  const h = harness(() => assert.fail('validation must stay local'), { visualViewport: viewport, innerHeight: 844 });
  const scrolls = [];
  h.doc.querySelector = () => ({ getBoundingClientRect: () => ({ height: 64 }) });
  h.form.getBoundingClientRect = () => ({ height: 256 });
  h.form.scrollIntoView = options => scrolls.push({ ...options });
  h.email.value = '';
  await h.submit();
  assert.deepEqual(scrolls, [{ block: 'nearest', inline: 'nearest', behavior: 'instant' }]);
  viewport.height--;
  await h.submit();
  assert.equal(scrolls.length, 1);
  assert.equal(h.email.getAttribute('aria-invalid'), 'true');
  assert.equal(h.status.getAttribute('role'), 'alert');
  assert.equal(h.calls.length, 0);
});

for (const stage of ['request', 'response body']) {
  test('a stalled ' + stage + ' releases the form and never resends on its own', async () => {
    const timers = new Map();
    const h = harness(({signal}) => {
      const block = () => new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
      return stage === 'request' ? block() : { ok: true, json: block };
    }, {
      setTimeout(fn, ms) { timers.set(fn, ms); return fn; },
      clearTimeout(fn) { timers.delete(fn); },
    });
    h.release();
    const sent = h.submit();
    await tick();
    assert.equal(h.calls.length, 1);
    assert.equal(h.button.disabled, true);
    assert.deepEqual([...timers.values()], [30000]);
    for (const fire of timers.keys()) fire();
    await sent;
    assert.equal(timers.size, 0);
    assert.equal(h.email.disabled, false);
    assert.equal(h.consent.disabled, false);
    assert.equal(h.button.disabled, false);
    assert.match(h.status.textContent, /could not confirm your request/i);
    assert.doesNotMatch(h.status.textContent, /inbox/);
    assert.equal(h.calls.length, 1);
  });
}

test('T21: submitting shows "Requesting…" on the disabled button and in the status', async () => {
  const h = harness(() => json(200, { ok: true }));
  const pending = h.submit();
  await tick();
  assert.equal(h.calls.length, 1, 'the signup request is in flight');
  assert.equal(h.button.textContent, 'Requesting…');
  assert.equal(h.button.disabled, true);
  assert.equal(h.button.getAttribute('aria-busy'), 'true');
  assert.equal(h.status.textContent, 'Requesting…');
  assert.equal(h.status.getAttribute('role'), 'status');
  h.release();
  await pending;
});

test('T21: a server error restores the original button label and re-enables it', async () => {
  const h = harness(() => json(500, { ok: false, message: 'Something went wrong.' }));
  const pending = h.submit();
  await tick();
  assert.equal(h.button.textContent, 'Requesting…');
  assert.equal(h.button.disabled, true);
  h.release();
  await pending;
  assert.notEqual(h.label, 'Requesting…');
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
  assert.equal(h.button.textContent, 'Requesting…');
  h.release();
  await pending;
  assert.equal(h.button.textContent, h.label);
  assert.equal(h.button.disabled, false);
  assert.equal(h.status.getAttribute('role'), 'alert');
  assert.match(h.status.textContent, /could not confirm.*request/i);
  assert.doesNotMatch(h.status.textContent, /human|JavaScript/);
});

test('a pending contact request has one submit and restores its own controls after a failed send', async () => {
  const h = harness(() => json(503, { ok: false }));
  const first = h.submit();
  const repeat = h.submit();
  await tick();
  try {
    assert.equal(h.calls.length, 1);
    assert.equal(h.email.disabled, true);
    assert.equal(h.consent.disabled, true);
  } finally {
    h.release();
    await Promise.all([first, repeat]);
  }
  assert.equal(h.email.disabled, false);
  assert.equal(h.consent.disabled, false);
  assert.equal(h.button.disabled, false);
});

// Production bug (greenput.com, Dec 14 2026): when Cloudflare Turnstile shows its interactive
// "Verify you are human" check, the form stayed on "Requesting…" with no prompt, and a
// Turnstile expiry or timeout left the button disabled. These tests run the real inline
// client script against a mocked window.turnstile.
const PROMPT = 'Complete the check above to continue.';

function tsHarness({ late = false, choices, ...options } = {}) {
  const { src, label } = clientScript(choices);
  const status = element({ className: 'status', textContent: '' });
  status.classList = { contains: (c) => String(status.className).split(/\s+/).includes(c) };
  const email = element({ value: 'synthetic+turnstile@example.com', checkValidity: () => true });
  const consent = element({ checked: true });
  const button = element({ textContent: label, disabled: false });
  const form = element({
    querySelectorAll: () => [], // This challenge fixture has no telephone controls.
    email, consent, elements: {}, dataset: { sitekey: '1x00000000000000000000AA' }, action: '/api/lead',
    querySelector: (sel) => (sel === 'button[type="submit"]' ? button : null),
  });
  if (choices) {
    form.dataset.smsChoice = '';
    form.elements.sms_consent = choices;
  }
  form.replaceWith = () => {};
  const doc = {
    getElementById: (id) => ({ lead: form, status, 'joined-tpl': { content: { cloneNode: () => ({}) } } })[id] ?? null,
    querySelector: () => ({ focus() {} }),
    createElement: () => element({}),
    // Turnstile's api.js calls the onload callback once it has loaded.
    head: { append() { if (!late) setTimeout(() => sandbox.window.__ts(), 0); } },
  };
  const calls = [];
  const mock = { opts: null, response: '', resets: 0 };
  const turnstile = {
    render(sel, opts) { mock.opts = opts; return 'w1'; },
    getResponse() { return mock.response; },
    reset() { mock.resets++; mock.response = ''; },
  };
  const sandbox = {
    document: doc, turnstile, AbortController,
    FormData: class { constructor() { this.d = {}; } set(k, v) { this.d[k] = v; } get(k) { return this.d[k]; } },
    fetch: async (url, init) => { calls.push({ url, token: init?.body?.get?.('cf-turnstile-response') }); return json(200, { ok: true }); },
    setInterval, clearInterval, setTimeout, clearTimeout,
    ...options,
  };
  sandbox.window = sandbox;
  vm.runInNewContext(src, sandbox);
  const submit = () => form.fire('submit', { preventDefault() {} });
  const focus = () => form.fire('focusin');
  const cb = (name) => { assert.equal(typeof mock.opts?.[name], 'function', 'turnstile is rendered with ' + name); mock.opts[name](); };
  return { status, email, consent, button, label, submit, focus, cb, mock, calls, loaded: () => sandbox.window.__ts() };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

test('late widget load after the deadline waits for a new user submit', async () => {
  let timeout;
  const h = tsHarness({ late: true, setTimeout(fn) { timeout = fn; return fn; }, clearTimeout() {} });
  const pending = h.submit();
  await flush();
  timeout();
  await pending;
  assert.equal(h.button.disabled, false);
  assert.match(h.status.textContent, /confirm you are human/);
  h.loaded();
  h.mock.response = 'local';
  await flush();
  assert.equal(h.calls.length, 0);
  await h.submit();
  assert.equal(h.calls.length, 1);
});

function requestHarness(choices, options = {}) {
  return tsHarness({ choices, ...options, FormData: class extends FormData {
    constructor(form) {
      super();
      if (form.consent.checked) this.set('consent', 'yes');
      for (const option of choices) if (option.checked) this.append('sms_consent', option.value);
    }
  } });
}

for (const failure of ['render', 'read and reset']) {
  test('private request recovers after the widget throws during ' + failure, { timeout: 3000 }, async () => {
    let broken = true, renders = 0, reads = 0;
    const h = requestHarness([element({ value: 'yes' }), element({ value: 'no', checked: true })], {
      turnstile: {
        render() {
          renders++;
          if (broken && failure === 'render') throw Error('widget unavailable');
          return 0;
        },
        getResponse() {
          reads++;
          if (broken) throw Error('widget unavailable');
          return 'fresh';
        },
        reset() { throw Error('widget unavailable'); },
      },
    });
    await h.submit();
    assert.equal(h.button.disabled, false);
    assert.equal(h.button.getAttribute('aria-busy'), 'false');
    assert.match(h.status.textContent, /confirm you are human/);
    assert.equal(h.calls.length, 0);
    broken = false;
    await h.submit();
    assert.equal(renders, 2);
    assert.equal(reads, failure === 'render' ? 1 : 2);
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].token, 'fresh');
  });
}

for (const outcome of ['server error', 'timeout']) {
  test('private request announces each phase, blocks duplicates and recovers after ' + outcome, { timeout: 5000 }, async () => {
    const choices = [element({ value: 'yes', checked: false }), element({ value: 'no', checked: true })];
    const timers = new Map();
    const fire = (ms) => {
      const timer = [...timers].find(([, delay]) => delay === ms)?.[0];
      assert.ok(timer, 'expected a pending timer for ' + ms);
      timers.delete(timer);
      timer();
    };
    const started = Promise.withResolvers();
    const reply = Promise.withResolvers();
    const motion = outcome === 'server error';
    let count = 0, spins = 0;
    const h = requestHarness(choices, {
      setTimeout(fn, ms) { timers.set(fn, ms); return fn; },
      clearTimeout(fn) { timers.delete(fn); },
      matchMedia: (q) => ({ matches: motion && q === '(prefers-reduced-motion: no-preference)' }),
      fetch(url, { method, signal, body }) {
        count++;
        started.resolve({ method, body });
        if (count > 1) return json(200, { ok: true });
        signal.addEventListener('abort', () => reply.reject(new Error('aborted')));
        return reply.promise;
      },
    });
    h.button.prepend = (spinner) => {
      assert.equal(spinner.className, 'spin');
      assert.equal(spinner.getAttribute('aria-hidden'), 'true');
      spins++;
    };
    const pending = h.submit();
    assert.equal(h.button.textContent, 'Verifying…');
    assert.equal(h.button.disabled, true);
    assert.equal(h.button.getAttribute('aria-busy'), 'true');
    assert.equal(h.status.getAttribute('role'), 'status');
    assert.equal(h.status.getAttribute('aria-live'), 'polite');
    assert.match(h.status.textContent, /Verifying/);
    await h.submit();
    fire(7000);
    assert.match(h.status.textContent, /Nothing has been sent/);
    await sleep(15);
    h.cb('before-interactive-callback');
    assert.equal(h.status.textContent, PROMPT);
    h.cb('after-interactive-callback');
    assert.equal(h.button.textContent, 'Verifying…');
    assert.equal(count, 0);
    h.mock.response = 'fresh';
    const { method, body } = await started.promise;
    assert.equal(method, 'POST');
    assert.equal(body.get('sms_consent'), 'no');
    assert.equal(h.button.textContent, 'Sending request…');
    assert.match(h.status.textContent, /Sending your request/);
    assert.equal(spins, motion ? 2 : 0);
    const controls = [h.button, h.email, h.consent, ...choices];
    assert.ok(controls.every((el) => el.disabled));
    await h.submit();
    assert.equal(count, 1);
    fire(7000);
    assert.match(h.status.textContent, /Still waiting for confirmation/);
    if (outcome === 'timeout') fire(30000);
    else reply.resolve(json(503, { ok: false, message: 'Please try again.' }));
    await pending;
    assert.equal(count, 1);
    assert.equal(h.status.getAttribute('role'), 'alert');
    assert.match(h.status.textContent, outcome === 'timeout' ? /Check Leads before trying again/ : /Please try again/);
    assert.equal(h.button.textContent, h.label);
    assert.equal(h.button.getAttribute('aria-busy'), 'false');
    assert.ok(controls.every((el) => !el.disabled));
    assert.ok(choices[1].checked);
    assert.equal(timers.size, 0);
    h.mock.response = 'retry';
    await h.submit();
    assert.equal(count, 2);
    assert.equal(timers.size, 0);
  });
}

test('required text preference focuses an unanswered group and rejects edits while Turnstile waits', async () => {
  let focused = false;
  const yes = element({ value: 'yes', checked: false });
  yes.focus = () => { focused = true; };
  const no = element({ value: 'no', checked: false });
  const choices = [yes, no];
  const h = requestHarness(choices);
  await h.submit();
  assert.ok(focused);
  assert.equal(h.status.getAttribute('role'), 'alert');
  assert.match(h.status.textContent, /Choose Yes or No/);
  for (const el of choices) assert.equal(el.getAttribute('aria-invalid'), 'true');
  yes.checked = true;
  await yes.fire('change');
  for (const el of choices) assert.equal(el.getAttribute('aria-invalid'), null);
  assert.equal(h.status.textContent, '');
  await h.focus();
  await flush();
  const pending = h.submit();
  await flush();
  yes.checked = false;
  no.checked = true;
  h.mock.response = 'local';
  await pending;
  assert.match(h.status.textContent, /nothing was sent/i);
  assert.equal(h.calls.length, 0);
  h.mock.response = 'fresh';
  await h.submit();
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].token, 'fresh');
});

for (const field of ['email', 'consent']) {
  test('changing ' + field + ' during the interactive check requires a fresh submission', async () => {
    const h = tsHarness();
    await h.focus();
    await flush();
    const pending = h.submit();
    await flush();
    if (field === 'email') h.email.value = 'correction@example.com';
    else h.consent.checked = false;
    h.mock.response = 'local';
    await pending;
    assert.equal(h.calls.length, 0);
    assert.equal(h.button.disabled, false);
    assert.match(h.status.textContent, /nothing was sent/i);
    assert.equal(h.status.getAttribute('role'), 'alert');
    h.consent.checked = true;
    h.mock.response = 'fresh';
    await h.submit();
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].token, 'fresh');
  });
}

test('Turnstile: an interactive check that appears before submit keeps its prompt after submit', async () => {
  const h = tsHarness();
  await h.focus();
  await sleep(20);
  h.cb('before-interactive-callback');
  assert.equal(h.status.textContent, PROMPT);
  const pending = h.submit();
  await sleep(30);
  assert.equal(h.calls.length, 0, 'nothing is sent before the check is solved');
  assert.equal(h.status.textContent, PROMPT, 'the status asks the user to complete the check');
  assert.equal(h.button.textContent, 'Verifying…', 'T38: the button shows it is waiting on the check');
  assert.equal(h.button.disabled, true);
  h.mock.response = 'tok-interactive';
  await sleep(250);
  await pending;
});

test('Turnstile: while the interactive check waits, the prompt stays, and submission continues when the token arrives', async () => {
  const h = tsHarness();
  await h.focus();
  await sleep(20);
  h.cb('before-interactive-callback');
  const pending = h.submit();
  await sleep(30);
  await sleep(20);
  assert.equal(h.status.textContent, PROMPT, 'the status asks the user to complete the check');
  assert.equal(h.calls.length, 0);
  h.cb('after-interactive-callback');
  h.mock.response = 'tok-solved';
  await sleep(250);
  await pending;
  assert.equal(h.calls.length, 1, 'submission continues automatically once the token arrives');
  assert.equal(h.calls[0].token, 'tok-solved', 'the Turnstile token is sent with the signup');
});

for (const name of ['error-callback', 'expired-callback', 'timeout-callback']) {
  test('Turnstile: ' + name + ' while submitting restores the button and shows an error', async () => {
    const h = tsHarness();
    // Replay the production case: the widget shows its interactive check before submit,
    // the visitor submits, and the check stays unsolved (no token) until it fails or expires.
    await h.focus();
    await sleep(20);
    h.cb('before-interactive-callback');
    assert.ok(h.mock.opts, 'the Turnstile widget is rendered');
    const pending = h.submit();
    await sleep(30);
    assert.equal(h.mock.response, '', 'no token yet: the check is unsolved');
    assert.equal(h.status.textContent, PROMPT, 'the status asks the user to complete the check');
    assert.equal(h.button.disabled, true);
    assert.equal(h.calls.length, 0, 'nothing is sent while the check is unsolved');
    h.cb(name);
    await flush();
    assert.equal(h.button.textContent, h.label, 'the original button label comes back');
    assert.equal(h.button.disabled, false, 'the button is re-enabled');
    assert.equal(h.button.getAttribute('aria-busy'), 'false', 'aria-busy is cleared');
    assert.equal(h.status.getAttribute('role'), 'alert', 'an error is shown');
    assert.notEqual(h.status.textContent, 'Requesting…');
    assert.equal(h.calls.length, 0, 'nothing is sent without a token');
    await pending;
  });
}

// greenput/T38 (F31): while an interactive Turnstile challenge is pending after submit, the disabled
// button reads "Verifying…"; when the token arrives it moves to "Requesting…" without a second click.
test('T38: a pending interactive challenge shows "Verifying…" on the disabled button, then "Requesting…" once solved', async () => {
  const h = tsHarness();
  await h.focus();
  await sleep(20);
  h.cb('before-interactive-callback');
  const pending = h.submit();
  await sleep(30);
  assert.equal(h.button.textContent, 'Verifying…', 'the button says it is waiting on the check');
  assert.equal(h.button.disabled, true);
  assert.equal(h.button.getAttribute('aria-busy'), 'true');
  assert.equal(h.status.textContent, PROMPT);
  assert.equal(h.status.getAttribute('role'), 'status', 'the helper text is polite');
  assert.equal(h.calls.length, 0, 'nothing is sent while the check is unsolved');
  h.cb('after-interactive-callback');
  h.mock.response = 'tok-solved';
  await sleep(250);
  await pending;
  assert.equal(h.calls.length, 1, 'submission continues automatically once the token arrives');
  assert.equal(h.status.textContent, 'Requesting…', 'the polite status moved from the helper text to Requesting… once the token arrived');
  assert.equal(h.button.textContent, h.label, 'the idle label comes back after success replaces the form');
});

test('T38: the idle signup button keeps its plain label markup, and no Subscribing label remains', () => {
  const { src, label } = clientScript();
  assert.ok(!label.includes('<'), 'the idle label is plain text');
  assert.ok(!src.includes('Subscribing'), 'no Subscribing label remains in the client script');
  assert.ok(src.includes("'Verifying…'") && src.includes("'Requesting…'"), 'the client script has the Verifying… and Requesting… states');
});
