import { privateMounts } from "../../../../../services/tenant-site/src/private-mounts.js";
import { routes } from "./route-table.js";

/* Pages owns the private game's documents. Keep their public addresses
   distinct from the local game paths the router and boot policy use.
   Only the declared game documents move. /owner, APIs, shares, assets
   and the independent invitation site retain their existing addresses. */
function gameRoutes(mounted) {
  const mount = privateMounts.t4bs;
  const paths = new Map(routes.map(({ path }) => [
    path, mounted ? mount.path + (path === "/play" ? "preview" : path.slice(1)) : path,
  ]));
  const href = path => paths.get(path) ?? path;
  const documents = routes.map(({ path, name }) => ({ path: href(path), name }));
  const localPath = pathname => {
    if (!mounted) return pathname;
    for (const [local, external] of paths) {
      if (pathname === external || (local !== "/" && pathname === external + "/")) return local;
    }
    return null;
  };
  return { mounted, href, documents, localPath };
}

const original = gameRoutes(false);
const nested = gameRoutes(true);
export function gameRouting(url) {
  return privateMounts.t4bs.contains(url) ? nested : original;
}
