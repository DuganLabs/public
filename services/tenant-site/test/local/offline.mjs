// Load first in the dedicated replica process, before either Worker can
// capture fetch. Unbound services must never fall back to the public network.
globalThis.fetch = async () => { throw new Error('External fetch disabled in local replica'); };
