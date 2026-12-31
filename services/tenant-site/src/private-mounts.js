// Browser-safe entry points shared by the owner hub and product routers.
// These describe URL space only. The serving application still authorizes
// every request, including each child route, on the original private origin.
function mount(origin, path) {
  return Object.freeze({
    origin, path,
    contains: url => url.origin === origin && url.pathname.startsWith(path),
  });
}

// The trailing slash is significant. Bare /play is the existing game
// resume and ?play= preview route. Docs already ships its own /docs/ tree.
export const privateMounts = Object.freeze({
  t4bs: mount('https://private.t4bs.com', '/play/'),
  basenative: mount('https://private.basenative.com', '/docs/'),
});
