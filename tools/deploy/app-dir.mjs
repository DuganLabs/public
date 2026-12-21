// Resolve an app (Nx project) name to its directory. Names never change; only paths move.
//   leads -> services/leads, duganlabs -> apps/duganlabs/www, duganlabs-private -> apps/duganlabs/private,
//   a moved app whose Nx project name has not been renamed yet (T47) -> found by its project.json name,
//     e.g. t4bs-game -> apps/t4bs/private, pendingbusiness-app -> apps/pendingbusiness/private,
//   everything not yet moved -> apps/<name>.
// CLI: node tools/deploy/app-dir.mjs <app>   (prints the directory, exits 1 if none)
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const marks = (d, root) => ['deploy.json', 'content.json', 'project.json'].some((f) => existsSync(`${root}/${d}/${f}`));
const dirs = (d, root) => (existsSync(`${root}/${d}`) ? readdirSync(`${root}/${d}`).filter((x) => statSync(`${root}/${d}/${x}`).isDirectory()) : []);

export function appDir(app, root = '.') {
  const c = [`apps/${app}`, `services/${app}`, `apps/${app}/www`, `services/tenant-site/tenants/${app}`];
  for (const stem of dirs('apps', root)) for (const sub of dirs(`apps/${stem}`, root)) if (`${stem}-${sub}` === app) c.push(`apps/${stem}/${sub}`);
  // Path-only moves (ADR 0009, F27) keep the Nx project name until T47, so a moved app is also found by the name in its project.json.
  for (const stem of dirs('apps', root)) for (const sub of dirs(`apps/${stem}`, root)) {
    const p = `${root}/apps/${stem}/${sub}/project.json`;
    try { if (existsSync(p) && JSON.parse(readFileSync(p, 'utf8')).name === app) c.push(`apps/${stem}/${sub}`); } catch { /* unreadable project.json: not this app */ }
  }
  // Also resolve services/<name> by project.json name (e.g. tenant-site-worker -> services/tenant-site).
  for (const svc of dirs('services', root)) {
    const p = `${root}/services/${svc}/project.json`;
    try { if (existsSync(p) && JSON.parse(readFileSync(p, 'utf8')).name === app) c.push(`services/${svc}`); } catch { /* unreadable project.json: not this app */ }
  }
  const hit = c.find((d) => marks(d, root));
  if (!hit) throw new Error(`no directory for app "${app}"`);
  return hit;
}

/** Names of every coming-soon site (a content.json at apps/<n>, apps/<n>/www, or services/tenant-site/tenants/<n>). */
export function siteNames(root = '.') {
  const fromApps = dirs('apps', root).filter((n) => existsSync(`${root}/apps/${n}/content.json`) || existsSync(`${root}/apps/${n}/www/content.json`));
  const fromTenants = dirs('services/tenant-site/tenants', root).filter((n) => existsSync(`${root}/services/tenant-site/tenants/${n}/content.json`));
  return [...new Set([...fromApps, ...fromTenants])].sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try { console.log(appDir(process.argv[2])); } catch (e) { console.error(e.message); process.exit(1); }
}
