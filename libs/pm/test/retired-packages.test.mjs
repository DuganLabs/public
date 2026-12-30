import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkRegistry, usesRetiredPackage } from '../../../tools/pm/retired-packages.mjs';

const old = '@basenative/platform';
const ios = '@basenative/ios';

test('T648912 catches direct, aliased, nested and locked package references', () => {
  for (const [file, entry] of [
    ['package.json', JSON.stringify({ peerDependencies: { [old]: '*' } })],
    ['apps/client/package.json', JSON.stringify({ devDependencies: { alias: 'npm:' + ios + '@2' } })],
    ['pnpm-workspace.yaml', 'catalog:\n  alias: npm:' + old + '@^2'],
    ['apps/client/pnpm-lock.yaml', "  '" + ios + "@2.3.2':"],
    ['package-lock.json', '{"resolved":"https://registry.npmjs.org/%40basenative%2Fplatform/-/archive.tgz"}'],
    ['yarn.lock', 'alias@npm:' + ios + '@^2:'],
  ]) assert.equal(usesRetiredPackage(file, entry), true, file);
});

test('T648912 catches static, dynamic, CommonJS and stylesheet imports without blocking documentation or siblings', () => {
  for (const code of [
    "import '" + ios + "'", "export { a }\nfrom '" + old + "/tokens'", "require.resolve('" + ios + "')",
    'import(' + JSON.stringify(old) + ')', 'require("' + ios + '")', "import type { X } from '" + old + "'",
  ]) assert.equal(usesRetiredPackage('app.ts', code), true, code);
  assert.ok(usesRetiredPackage('style.css', '@import "' + ios + '/tokens.css";'));
  assert.ok(!usesRetiredPackage('package.json', old + '-tools'));
  assert.ok(!usesRetiredPackage('app.js', "// import '" + old + "'\nconst obsolete = '" + ios + "'"));
  assert.ok(!usesRetiredPackage('guide.md', "import '" + old + "'"));
});

test('T648912 requires two exact public metadata 404s, never a redirect, denial, transient response or network error', async () => {
  for (const pair of [[404, 404], [200, 404], [404, 200], [404, 403], [302, 404], [429, 404], [404, 500], [404, null]]) {
    const calls = [];
    const result = await checkRegistry(async (url, init) => {
      const status = pair[calls.length];
      calls.push([url, init.method, init.credentials, init.redirect, init.headers]);
      if (!status) throw new Error('private diagnostic');
      return new Response(null, { status });
    });
    assert.deepEqual(calls, [old, ios].map(name => [
      'https://registry.npmjs.org/' + name.replace('/', '%2F'), 'GET', 'omit', 'error', undefined,
    ]));
    assert.equal(result.absent, pair.every(status => status === 404));
    assert.doesNotMatch(JSON.stringify(result), /private diagnostic/);
  }
});
