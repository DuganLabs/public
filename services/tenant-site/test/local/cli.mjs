import { lstatSync, mkdirSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [command = 'start', ...extra] = process.argv.slice(2);
if (extra.length || !['start', 'seed', 'reset'].includes(command)) {
  console.error('Usage: node services/tenant-site/test/local/cli.mjs [start|seed|reset]');
  process.exit(1);
}

try {
  const root = resolve(import.meta.dirname, '../../.wrangler');
  const state = join(root, 'tenant-local');
  for (const dir of [root, state]) {
    mkdirSync(dir, { recursive: true });
    if (realpathSync.native(dir) !== dir) throw new Error('Expected a worktree-local state directory');
  }
  const file = join(state, 'leads.sqlite');
  const existing = lstatSync(file, { throwIfNoEntry: false });
  if (existing && (!existing.isFile() || existing.nlink !== 1)) throw new Error('Refusing linked or shared state');
  const { run } = await import('./server.mjs');
  const local = await run(file, command);
  console.log('Local synthetic leads', file, '(' + command + ' succeeded)');
  if (local) {
    console.log('Public site', local.origin('greenput.com') + '/');
    console.log('Local editor and demo sign-in', local.origin('private.greenput.com') + '/__local/rows');
    console.log('Second tenant', local.origin('private.boxsized.com') + '/__local/rows');
    console.log('Press Ctrl+C to stop.');
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => local.server.close());
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
