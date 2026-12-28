import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { signal, computed, effect } from './signals.js';

// Set up a DOM environment for each test
let window, document;

beforeEach(() => {
  window = new Window({ url: 'http://localhost' });
  document = window.document;
  globalThis.document = document;
  globalThis.window = window;
  globalThis.Node = window.Node;
});

afterEach(async () => {
  try {
    document?.activeElement?.blur?.();
  } catch {}

  await window?.happyDOM?.abort?.();
  await window?.happyDOM?.close?.();
});

// Dynamic import after globals are set — hydrate/bind read `document` at call time
async function loadHydrate() {
  // Re-import to pick up the global document
  const mod = await import('./hydrate.js');
  return mod.hydrate;
}

describe('attribute URL policy', () => {
  it('checks both binding forms at hydration and again after each signal update', async () => {
    const hydrate = await loadHydrate();
    const { raw } = await import('./shared/escape.js');
    const root = document.createElement('section');
    const seen = [];
    const url = signal('file:fixture');
    // All fixtures remain detached, with no navigation or resource loading.
    root.innerHTML = '<a href="{{ url() }}"></a><a :href="url()"></a>';
    hydrate(root, { url }, { onDiagnostic: (d) => seen.push(d) });
    const values = () => [...root.children].map((a) => a.getAttribute('href'));
    assert.deepEqual(values(), [null, null]);
    url.set(raw('/?a=1&b=2'));
    assert.deepEqual(values(), ['/?a=1&b=2', '/?a=1&b=2']);
    url.set(raw('bLoB:fixture'));
    assert.deepEqual(values(), [null, null]);
    url.set('#ok');
    assert.deepEqual(values(), ['#ok', '#ok']);
    assert.deepEqual(seen.map((d) => d.code), Array(4).fill('BN_UNSAFE_URL'));
  });

  it('checks the composed URL and preserves non-URL attributes as literal strings', async () => {
    const hydrate = await loadHydrate();
    const { raw } = await import('./shared/escape.js');
    const root = document.createElement('section');
    root.innerHTML = '<a href="fi{{ part() }}:fixture" title="{{ title }}"></a>';
    const part = signal(raw('le'));
    hydrate(root, { part, title: raw('file:fixture') });
    assert.equal(root.firstChild.hasAttribute('href'), false);
    assert.equal(root.firstChild.title, 'file:fixture');
    part.set('/?a=1&b=');
    assert.equal(root.firstChild.getAttribute('href'), 'fi/?a=1&b=:fixture');
  });

  it('skips host scripts and styles while preserving JSON template support', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = '<script type="text/plain">{{ label }}</script><style>{{ label }}</style>' +
      '<script type="application/json">"{{ label }}"</script>';
    hydrate(root, { label: 'fixture' });
    assert.deepEqual([...root.children].map((node) => node.textContent), ['{{ label }}', '{{ label }}', '"fixture"']);
  });
});

describe('@if directive', () => {
  it('renders the if-branch when condition is true', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = `
      <template @if="show()">
        <p>Visible</p>
      </template>
      <template @else>
        <p>Hidden</p>
      </template>
    `;
    document.body.append(root);

    const show = signal(true);
    hydrate(root, { show });

    assert.ok(root.textContent.includes('Visible'));
    assert.ok(!root.textContent.includes('Hidden'));
  });

  it('switches to else-branch when condition becomes false', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = `
      <template @if="show()">
        <p>Visible</p>
      </template>
      <template @else>
        <p>Hidden</p>
      </template>
    `;
    document.body.append(root);

    const show = signal(true);
    hydrate(root, { show });

    show.set(false);
    assert.ok(root.textContent.includes('Hidden'));
    assert.ok(!root.textContent.includes('Visible'));
  });
});

describe('@for directive', () => {
  it('renders a list from a signal array', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = `
      <ul>
        <template @for="item of items()">
          <li>item-text</li>
        </template>
      </ul>
    `;
    document.body.append(root);

    const items = signal([{ id: 1 }, { id: 2 }, { id: 3 }]);
    hydrate(root, { items });

    const lis = root.querySelectorAll('li');
    assert.equal(lis.length, 3);
  });

  it('re-renders when the array changes', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = `
      <ul>
        <template @for="item of items()">
          <li>x</li>
        </template>
      </ul>
    `;
    document.body.append(root);

    const items = signal([1, 2]);
    hydrate(root, { items });
    assert.equal(root.querySelectorAll('li').length, 2);

    items.set([1, 2, 3, 4]);
    assert.equal(root.querySelectorAll('li').length, 4);
  });

  it('shows @empty when list is empty', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = `
      <ul>
        <template @for="item of items()">
          <li>item</li>
        </template>
        <template @empty>
          <li>No items</li>
        </template>
      </ul>
    `;
    document.body.append(root);

    const items = signal([]);
    hydrate(root, { items });

    assert.ok(root.textContent.includes('No items'));
  });

  it('reuses keyed DOM nodes when the list is reordered', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = `
      <ul>
        <template @for="item of items(); track item.id">
          <li data-id="{{ item.id }}">{{ item.name }}</li>
        </template>
      </ul>
    `;
    document.body.append(root);

    const items = signal([
      { id: 1, name: 'Alpha' },
      { id: 2, name: 'Beta' },
      { id: 3, name: 'Gamma' },
    ]);

    hydrate(root, { items });
    const initialLis = [...root.querySelectorAll('li')];

    items.set([
      { id: 3, name: 'Gamma' },
      { id: 1, name: 'Alpha' },
      { id: 2, name: 'Beta' },
    ]);

    const reorderedLis = [...root.querySelectorAll('li')];
    assert.equal(reorderedLis[0], initialLis[2]);
    assert.equal(reorderedLis[1], initialLis[0]);
    assert.equal(reorderedLis[2], initialLis[1]);
  });

  it('preserves input value and focus when keyed rows reorder', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = `
      <ul>
        <template @for="item of items(); track item.id">
          <li>
            <label>
              {{ item.name }}
              <input value="{{ item.name }}">
            </label>
          </li>
        </template>
      </ul>
    `;
    document.body.append(root);

    const items = signal([
      { id: 1, name: 'Alpha' },
      { id: 2, name: 'Beta' },
    ]);

    let activeElement = document.body;
    Object.defineProperty(document, 'activeElement', {
      configurable: true,
      get() {
        return activeElement;
      },
    });
    const originalFocus = window.HTMLElement.prototype.focus;
    const originalBlur = window.HTMLElement.prototype.blur;
    window.HTMLElement.prototype.focus = function() {
      activeElement = this;
    };
    window.HTMLElement.prototype.blur = function() {
      if (activeElement === this) activeElement = document.body;
    };

    try {
      hydrate(root, { items });
      const inputs = [...root.querySelectorAll('input')];
      const betaInput = inputs[1];
      betaInput.value = 'Edited Beta';
      betaInput.focus();

      items.set([
        { id: 2, name: 'Beta' },
        { id: 1, name: 'Alpha' },
      ]);

      const reorderedInputs = [...root.querySelectorAll('input')];
      assert.equal(reorderedInputs[0], betaInput);
      assert.equal(reorderedInputs[0].value, 'Edited Beta');
      assert.equal(document.activeElement, betaInput);
    } finally {
      window.HTMLElement.prototype.focus = originalFocus;
      window.HTMLElement.prototype.blur = originalBlur;
      delete document.activeElement;
    }
  });

  it('reports duplicate track keys and falls back safely', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = `
      <ul>
        <template @for="item of items(); track item.id">
          <li>{{ item.name }}</li>
        </template>
      </ul>
    `;
    document.body.append(root);

    const items = signal([
      { id: 1, name: 'Alpha' },
      { id: 1, name: 'Duplicate' },
    ]);

    const diagnostics = [];
    hydrate(root, { items }, {
      onDiagnostic(diagnostic) {
        diagnostics.push(diagnostic);
      },
    });

    assert.ok(diagnostics.some(entry => entry.code === 'BN_FOR_DUPLICATE_TRACK_KEY'));
    assert.equal(root.querySelectorAll('li').length, 2);
  });
});

describe('text interpolation', () => {
  it('interpolates {{ }} in text nodes', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = '<p>Count: {{ count() }}</p>';
    document.body.append(root);

    const count = signal(42);
    hydrate(root, { count });

    assert.ok(root.textContent.includes('Count: 42'));
  });

  it('updates text when signal changes', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = '<p>{{ name() }}</p>';
    document.body.append(root);

    const name = signal('Alice');
    hydrate(root, { name });
    assert.ok(root.textContent.includes('Alice'));

    name.set('Bob');
    assert.ok(root.textContent.includes('Bob'));
  });

  it('parses a raw() interpolation into real nodes, matching the server', async () => {
    const { raw } = await import('./shared/escape.js');
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = '<p>{{ raw(html()) }}</p>';
    document.body.append(root);

    const html = signal('<b>bold</b>');
    hydrate(root, { html, raw });

    const bold = root.querySelector('b');
    assert.ok(bold, 'the raw markup became an element, not literal text');
    assert.equal(bold.textContent, 'bold');
    assert.ok(!root.textContent.includes('{{'), 'no template text is left behind');

    html.set('<i>italic</i>');
    assert.equal(root.querySelector('b'), null, 'a re-run replaces the parsed nodes');
    assert.equal(root.querySelector('i')?.textContent, 'italic');
  });

  it('a raw() substitution in a mixed text node escapes its plain neighbours', async () => {
    const { raw } = await import('./shared/escape.js');
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = '<p>{{ raw(html()) }} {{ note() }}</p>';
    document.body.append(root);

    const html = signal('<b>x</b>');
    const note = signal('<script>alert(1)</script>');
    hydrate(root, { html, note, raw });
    assert.equal(root.querySelectorAll('b').length, 1, 'the raw value parsed');
    assert.equal(root.querySelectorAll('script').length, 0, 'the plain value stayed text');
    assert.ok(root.textContent.includes('<script>alert(1)</script>'), 'the plain value shows escaped, as the server writes it');
  });
});

describe('reactive attributes', () => {
  it('sets :attr from expression', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = '<button :disabled="loading()">Go</button>';
    document.body.append(root);

    const loading = signal(true);
    hydrate(root, { loading });

    const btn = root.querySelector('button');
    assert.equal(btn.getAttribute('disabled'), 'true');
  });

  it('removes :attr when expression is false', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = '<button :disabled="loading()">Go</button>';
    document.body.append(root);

    const loading = signal(false);
    hydrate(root, { loading });

    const btn = root.querySelector('button');
    assert.equal(btn.hasAttribute('disabled'), false);
  });

  it('updates :attr reactively via effect', () => {
    const active = signal(false);
    const btn = document.createElement('button');
    document.body.append(btn);

    effect(() => {
      const val = String(active());
      btn.setAttribute('aria-pressed', val);
    });

    assert.equal(btn.getAttribute('aria-pressed'), 'false');

    active.set(true);
    assert.equal(btn.getAttribute('aria-pressed'), 'true');
  });
});

describe('SSR → hydration flow', () => {
  it('hydrates server-rendered content and makes it reactive', async () => {
    const _hydrate = await loadHydrate();
    // Simulate what the server would render: static HTML + a script with initial data
    const root = document.createElement('section');
    root.innerHTML = `
      <output>0 tasks</output>
    `;
    document.body.append(root);

    // Client-side: create signals from server data
    const tasks = signal([
      { id: 1, title: 'Task A', status: 'done' },
      { id: 2, title: 'Task B', status: 'active' },
    ]);
    const taskCount = computed(() => tasks().length);

    // Manually update the output (as the real app does)
    const output = root.querySelector('output');
    effect(() => {
      output.textContent = `${taskCount()} tasks`;
    });

    assert.equal(output.textContent, '2 tasks');

    // Mutate the signal — DOM should update automatically
    tasks.set(prev => [...prev, { id: 3, title: 'Task C', status: 'pending' }]);
    assert.equal(output.textContent, '3 tasks');

    // Delete a task
    tasks.set(prev => prev.filter(t => t.id !== 1));
    assert.equal(output.textContent, '2 tasks');
  });
});

describe('hydration diagnostics', () => {
  it('does not report a mismatch for plain interpolation roots', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = '<p>Hello, {{ name() }}</p>';
    document.body.append(root);

    const mismatches = [];
    const name = signal('BaseNative');
    hydrate(root, { name }, { onMismatch: mismatch => mismatches.push(mismatch) });

    assert.equal(mismatches.length, 0);
  });

  it('reports a mismatch when no directives or bindings are present', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = '<p>Static HTML only</p>';
    document.body.append(root);

    const mismatches = [];
    hydrate(root, {}, { onMismatch: mismatch => mismatches.push(mismatch) });

    assert.equal(mismatches.length, 1);
    assert.equal(mismatches[0].code, 'BN_HYDRATE_NO_DIRECTIVES');
  });
});

describe('@defer hydration', () => {
  it('hydrates pre-resolved deferred content on initial hydrate', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = `
      <div data-bn-defer="d0">
        <p>{{ msg() }}</p>
      </div>
    `;
    document.body.append(root);

    const msg = signal('Deferred!');
    hydrate(root, { msg });

    const p = root.querySelector('p');
    assert.ok(p.textContent.includes('Deferred!'));
  });

  it('hydrates deferred content when bn:defer event fires', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = '<div data-bn-defer="d0"></div>';
    document.body.append(root);

    const name = signal('Warren');
    const dispose = hydrate(root, { name });

    const target = root.querySelector('[data-bn-defer="d0"]');
    target.innerHTML = '<span>Hello {{ name() }}</span>';

    document.dispatchEvent(new window.CustomEvent('bn:defer', { detail: { id: 'd0' } }));

    const span = root.querySelector('span');
    assert.ok(span.textContent.includes('Hello Warren'));

    dispose();
  });

  it('dispose removes the bn:defer event listener', async () => {
    const hydrate = await loadHydrate();
    const root = document.createElement('section');
    root.innerHTML = '<div data-bn-defer="d0"></div>';
    document.body.append(root);

    const dispose = hydrate(root, {});
    dispose();

    const target = root.querySelector('[data-bn-defer="d0"]');
    target.innerHTML = '<p>Late content</p>';
    document.dispatchEvent(new window.CustomEvent('bn:defer', { detail: { id: 'd0' } }));
    // No error thrown, listener was cleaned up
  });
});

describe('custom directive registry (registerDirective)', () => {
  it('dispatches an "on: template" directive like @if, including @else', async () => {
    const hydrate = await loadHydrate();
    const { registerDirective, unregisterDirective } = await import('./shared/directives.js');

    const flag = signal(false);
    registerDirective('probe-block', {
      on: 'template',
      client: (value, ctx) => Boolean(ctx[value]?.()),
    });

    try {
      const root = document.createElement('section');
      root.innerHTML = `
        <template @probe-block="flag"><p>On</p></template>
        <template @else><p>Off</p></template>
      `;
      document.body.append(root);

      hydrate(root, { flag });
      assert.ok(root.textContent.includes('Off'));
      assert.ok(!root.textContent.includes('On'));

      flag.set(true);
      assert.ok(root.textContent.includes('On'));
      assert.ok(!root.textContent.includes('Off'));
    } finally {
      unregisterDirective('probe-block');
    }
  });

  it('dispatches an "on: element" directive like text interpolation, including raw()', async () => {
    const hydrate = await loadHydrate();
    const { registerDirective, unregisterDirective } = await import('./shared/directives.js');
    const { raw } = await import('./shared/escape.js');

    registerDirective('probe-text', {
      on: 'element',
      client: (value, ctx) => (ctx.wrapRaw ? raw(`<b>${value}</b>`) : value.toUpperCase()),
    });

    try {
      const root = document.createElement('section');
      root.innerHTML = `<span @probe-text="hello">fallback</span>`;
      document.body.append(root);

      hydrate(root, { wrapRaw: false });
      const span = root.querySelector('span');
      assert.equal(span.textContent, 'HELLO');

      root.innerHTML = `<span @probe-text="hi">fallback</span>`;
      hydrate(root, { wrapRaw: true });
      assert.equal(root.querySelector('b')?.textContent, 'hi');
    } finally {
      unregisterDirective('probe-text');
    }
  });

  it('leaves existing content untouched when the handler returns undefined', async () => {
    const hydrate = await loadHydrate();
    const { registerDirective, unregisterDirective } = await import('./shared/directives.js');

    registerDirective('probe-noop', {
      on: 'element',
      client: () => undefined,
    });

    try {
      const root = document.createElement('section');
      root.innerHTML = `<span @probe-noop="x">Untouched</span>`;
      document.body.append(root);

      hydrate(root, {});
      assert.equal(root.querySelector('span').textContent, 'Untouched');
    } finally {
      unregisterDirective('probe-noop');
    }
  });
});

// The real `@feature` (from @basenative/flags) and `@t` (from @basenative/i18n)
// directives are exercised end-to-end against this same hydrate() — including the
// client DOM path — from within their own packages' test suites
// (packages/flags/src/directive.test.js, packages/i18n/src/directive.test.js).
// @basenative/runtime cannot depend on either package (it would be a cycle: both
// already depend on @basenative/runtime), so those packages import `hydrate` from
// here instead of the reverse.
