import { effect } from '@basenative/runtime';
import { renderInspector } from './inspector.js';

const TAG = 'bn-builder-inspector';

function coerce(prop, raw) {
  if (prop.kind === 'number') {
    if (raw === '' || raw == null) return undefined;
    const n = Number(raw);
    return Number.isNaN(n) ? undefined : n;
  }
  if (prop.kind === 'boolean') {
    return Boolean(raw);
  }
  return raw === '' ? undefined : raw;
}

export class BnBuilderInspector extends HTMLElement {
  constructor() {
    super();
    this.state = null;
    this.palette = null;
    this._effect = null;
    this._enumControl = null;
  }

  /**
   * The control an enum prop renders with. By default it is the
   * platform <select>; a host sets this to mount its own (the site
   * mounts the @basenative/components select). Called after each
   * render as fn(host, { id, label, value, options, onChoose }).
   */
  get enumControl() {
    return this._enumControl;
  }

  set enumControl(fn) {
    this._enumControl = typeof fn === 'function' ? fn : null;
    this._render();
  }

  connectedCallback() {
    /* display: contents lives in builder.css */
    this._wire();
    this._render();
    if (this.state && !this._effect) {
      this._bindEffect();
    }
  }

  disconnectedCallback() {
    if (this._effect) {
      this._effect.dispose();
      this._effect = null;
    }
  }

  attach(state, palette) {
    this.state = state;
    this.palette = palette;
    if (this.isConnected) {
      if (this._effect) this._effect.dispose();
      this._bindEffect();
    }
  }

  _bindEffect() {
    let previous;
    this._effect = effect(() => {
      this.state.tree();
      const id = this.state.selection();
      const node = id && this.state.getNode(id);
      if (node && previous?.id === node.id && previous.type === node.type) {
        this._syncFields(previous, node);
      } else {
        this._render();
      }
      previous = node;
    });
  }

  _syncFields(previous, node) {
    // Keep the browser's editing session (selection, composition and native
    // undo) intact. Only a changed enum needs the host's select mounted again.
    const def = this.palette.get(node.type);
    if (def?.props.some((p) => p.kind === 'enum' && previous.props[p.name] !== node.props[p.name])) {
      this._render();
      return;
    }
    for (const field of this.querySelectorAll('input[data-bn-prop]')) {
      const name = field.dataset.bnProp;
      const binding = field.dataset.bnBinding === 'true';
      const before = binding ? previous.bindings[name]?.ref : previous.props[name];
      const value = binding ? node.bindings[name]?.ref : node.props[name];
      if (before === value) continue;
      if (field.type === 'checkbox') {
        field.checked = Boolean(value);
        continue;
      }
      // A number or binding can have an in-progress spelling that already
      // represents the model value. Don't write it back on every input.
      const current = binding ? field.value.trim() : field.value;
      if (field.type === 'number' && field.valueAsNumber === value) continue;
      if (current !== String(value ?? '')) field.value = value ?? '';
    }
  }

  _render() {
    if (!this.state || !this.palette) {
      this.innerHTML = '';
      return;
    }
    /* A re-render replaces the fields; the focused one keeps focus. */
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const focusId = active && active !== this && this.contains(active) ? active.id : '';
    const enumControl = this._enumControl;
    this.innerHTML = renderInspector(this.state, this.palette, { enumHost: Boolean(enumControl) });
    /* Mounted after the render effect returns: a control's own signals
       (its open state, its value) must not become this effect's
       dependencies, or opening the control would re-render the panel. */
    if (enumControl) queueMicrotask(() => this._mountEnums(enumControl, focusId));
    if (focusId) document.getElementById(focusId)?.focus();
  }

  _mountEnums(enumControl, focusId = '') {
    for (const host of this.querySelectorAll('[data-bn-enum-host]')) {
      if (host.childElementCount > 1) continue;
      const nodeId = host.dataset.bnNode;
      const propName = host.dataset.bnEnumHost;
      const node = this.state.getNode(nodeId);
      const def = node && this.palette.get(node.type);
      const prop = def?.props.find((p) => p.name === propName);
      if (!prop) continue;
      const current = node.props[propName] ?? prop.default;
      const value = prop.options.includes(current) ? current : prop.options[0];
      const id = `bn-prop-${nodeId}-${propName}`;
      enumControl(host, {
        id,
        focus: id === focusId,
        label: prop.label || prop.name,
        value,
        options: prop.options.map((o) => ({ value: o, label: o || '—' })),
        onChoose: (choice) => this.state.updateProps(nodeId, { [propName]: coerce(prop, choice) }),
      });
    }
  }

  _wire() {
    if (this._wired) return;
    this._wired = true;
    // Preedit is transient. Commit only the final value to Builder history.
    this.addEventListener('input', (e) => {
      if (!e.isComposing) this._handleChange(e);
    });
    this.addEventListener('compositionend', (e) => this._handleChange(e));
    this.addEventListener('change', (e) => this._handleChange(e));
    this.addEventListener('submit', (e) => e.preventDefault());
    this.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-bn-action]');
      if (!btn || !this.state) return;
      const action = btn.dataset.bnAction;
      const id = btn.dataset.bnNode;
      if (action === 'remove') this.state.removeNode(id);
      else if (action === 'duplicate') this.state.duplicateNode(id);
    });
  }

  _handleChange(e) {
    const target = e.target.closest('[data-bn-prop]');
    if (!target || !this.state || !this.palette) return;
    const propName = target.dataset.bnProp;
    const nodeId = target.dataset.bnNode;
    const node = this.state.getNode(nodeId);
    if (!node) return;
    const def = this.palette.get(node.type);
    if (!def) return;
    const prop = def.props.find((p) => p.name === propName);
    if (!prop) return;

    if (target.dataset.bnBinding === 'true') {
      const ref = target.value.trim();
      this.state.setBinding(nodeId, propName, ref ? { ref } : null);
      return;
    }

    const raw = target.type === 'checkbox' ? target.checked : target.value;
    const value = coerce(prop, raw);
    this.state.updateProps(nodeId, { [propName]: value });
  }
}

if (typeof customElements !== 'undefined' && !customElements.get(TAG)) {
  customElements.define(TAG, BnBuilderInspector);
}
