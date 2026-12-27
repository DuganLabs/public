import * as persist from "@basenative/persist";

/* Only the server supplies an opaque player scope. The unscoped keys on
   older installations have no owner and must never be read or migrated.
   Private guests have a separate round pointer only. The server checks
   its anonymous cookie before returning the round. */
export function playerProgress(identity, hostname, storage = persist) {
  const scope = Promise.resolve(identity).then(user => {
    if (user === null && hostname === "private.t4bs.com") return "guest";
    const value = user?.progress;
    return typeof value === "string" && /^[0-9a-f]{64}$/.test(value) ? value : null;
  }).catch(() => null);

  async function run(kind, operation, ...args) {
    const key = await scope;
    if (key === "guest" && kind !== "session") return null;
    return key ? storage[operation]("t4bs:" + kind + ":" + key, ...args) : null;
  }

  return {
    loadStats: () => run("stats", "loadPersisted"),
    saveStats: stats => run("stats", "savePersisted", stats),
    loadSession: () => run("session", "loadPersisted"),
    saveSession: sessionId => run("session", "savePersisted", { sessionId }, 12 * 3600),
    clearSession: () => run("session", "clearPersisted"),
  };
}

/* A restored document carries a previous session's signals and board.
   Reboot from the server instead of reusing that in-memory identity. */
export function reloadRestoredGame(target) {
  target.addEventListener("pageshow", event => {
    if (event.persisted) target.location.reload();
  });
}

/* More than one mounted play view can observe the same final response.
   Share the in-flight work, including with a tap on Share. Failed mints
   can be retried on a later explicit request. */
export function oncePerRound(task, retryEmpty = false) {
  const pending = new Map();
  return (id, ...args) => {
    if (!id) return Promise.resolve(null);
    if (!pending.has(id)) {
      const result = Promise.resolve(task(...args));
      pending.set(id, result);
      result.then(value => {
        if (retryEmpty && !value) pending.delete(id);
      }, () => pending.delete(id));
    }
    return pending.get(id);
  };
}
