import { execFileSync } from 'node:child_process';

export const DERIVED_INDEX_FILES = Object.freeze([
  'repo-index/INDEX.md', 'repo-index/apps.md', 'repo-index/routes.md',
  'repo-index/secrets.md', 'repo-index/basenative.md',
  'repo-index/index.json', 'repo-index/symbols.tsv',
]);
const derived = new Set(DERIVED_INDEX_FILES);
export function isDerivedIndexPath(path) {
  return derived.has(path.replaceAll('\\', '/'));
}
export function assertDerivedUntracked(root) {
  const tracked = execFileSync('git', ['ls-files', '-z', '--', ...DERIVED_INDEX_FILES], { cwd: root, encoding: 'utf8' })
    .split('\0').filter(Boolean);
  if (tracked.length) throw new Error('Derived repo index files must not be tracked: ' + tracked.join(', '));
}
const NAME = /^[A-Z][A-Z0-9_]*$/;
function assertNames(names, description) {
  if (!Array.isArray(names) || names.some((name) => typeof name !== 'string' || !NAME.test(name))) {
    // Do not repeat a bad value: it could be a secret.
    throw new Error('Expected name-only entries in ' + description);
  }
  if (new Set(names).size !== names.length) throw new Error('Duplicate names in ' + description);
}
export function validateIndexData(data, symbols, inventory) {
  if (data.version !== 1 || !data.projects.length || !data.basenativePackages.length || !symbols.length) {
    throw new Error('Incomplete repository index');
  }
  const projects = new Set(data.projects.map((p) => p.name));
  if (projects.size !== data.projects.length || projects.has(undefined)) throw new Error('Invalid project inventory');
  if (data.routes.some((r) => !projects.has(r.project) || !r.pattern)) throw new Error('Route without indexed project');
  assertNames(data.secrets.secrets, 'secret index');
  assertNames(data.secrets.vars, 'variable index');
  const allSecrets = new Set();
  const allVars = new Set();
  for (const [project, names] of Object.entries(data.secrets.byProject)) {
    if (project !== '_repo' && !projects.has(project)) throw new Error('Secret names without indexed project');
    assertNames(names.secrets, 'project secrets');
    assertNames(names.vars, 'project variables');
    names.secrets.forEach((name) => allSecrets.add(name));
    names.vars.forEach((name) => allVars.add(name));
    if (names.secrets.some((n) => !data.secrets.secrets.includes(n)) ||
        names.vars.some((n) => !data.secrets.vars.includes(n))) throw new Error('Incomplete secret-name rollup');
  }
  if (allSecrets.size !== data.secrets.secrets.length || allVars.size !== data.secrets.vars.length) throw new Error('Incomplete secret-name rollup');
  for (const project of data.projects) {
    if (project.deploy?.secrets) {
      assertNames(project.deploy.secrets, 'deployment secrets');
      if (project.deploy.secrets.some((name) => !data.secrets.byProject[project.name]?.secrets.includes(name))) {
        throw new Error('Deployment secret name missing from index');
      }
    }
    if (project.wrangler?.vars) assertNames(project.wrangler.vars, 'Worker variables');
  }
  const seen = new Set();
  for (const row of symbols) {
    if (!row.name || !row.kind || !inventory.has(row.file) || !Number.isSafeInteger(row.line) || row.line < 1 ||
        [row.name, row.kind, row.file].some((s) => /[\t\r\n]/.test(s))) throw new Error('Invalid symbol reference');
    const key = [row.name, row.kind, row.file, row.line].join('\t');
    if (seen.has(key)) throw new Error('Duplicate symbol reference');
    seen.add(key);
  }
}
