import { test } from 'node:test';
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';

// Nx runs these through cmd.exe on Windows. A single quote becomes part
// of the glob there and Node can report success after discovering zero tests.
test('root Node test targets do not single-quote globs on Windows', () => {
  const projects = globSync(['apps/*/private/project.json', 'libs/*/project.json', 'services/*/project.json']);
  assert.ok(projects.length, 'run from the workspace root');
  for (const path of projects) {
    const command = JSON.parse(readFileSync(path, 'utf8')).targets?.test?.options?.command;
    if (command?.includes('node --test')) {
      assert.doesNotMatch(command, /'[^']*\*[^']*'/, path + ' must use double quotes around test globs');
    }
  }
});
