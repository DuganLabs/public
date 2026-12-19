import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import {
  renderAlert,
  renderBadge,
  renderButton,
  renderDialog,
  renderTable,
} from '../src/lib/bn-components.js';

const require_ = createRequire(import.meta.url);

describe('BaseNative 3.x component helpers (pendingbusiness-app)', () => {
  it('runs against @basenative/components 3.x', () => {
    const pkg = JSON.parse(
      readFileSync(
        resolve(dirname(require_.resolve('@basenative/components')), '../package.json'),
        'utf8',
      ),
    );
    expect(pkg.version).toMatch(/^3\./);
  });

  it('delegates alert role and emits 3.x-backed component markup hooks', () => {
    expect(renderAlert('Failed', { variant: 'error' })).toContain('role="alert"');
    expect(renderAlert('Saved', { variant: 'success' })).toContain('role="status"');
    expect(renderAlert('Check this', { variant: 'warning' })).toContain('role="alert"');
    expect(renderAlert('Failed', { variant: 'danger' })).toContain('role="alert"');
    expect(renderButton('Save', { variant: 'primary' })).toContain('data-bn="button"');
    expect(renderBadge('Active', { variant: 'success' })).toContain('data-bn="badge"');
    expect(renderDialog({ id: 'c1', title: 'Confirm', description: 'Sure?' })).toContain(
      'aria-modal="true"',
    );
    expect(
      renderTable({ columns: [{ key: 'k', label: 'K' }], rows: [], emptyContent: '<em>None</em>' }),
    ).toContain('<em>None</em>');
  });

  it('migrated styles.css off retired --bn-* declarations', () => {
    const raw = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8');
    const noComments = raw.replace(/\/\*[\s\S]*?\*\//g, '');
    expect(noComments).not.toMatch(/--bn-[a-z0-9-]+\s*:/);
  });
});
