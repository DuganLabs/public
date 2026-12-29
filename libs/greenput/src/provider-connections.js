// Declarative, read-only provider connection policy. The caller must supply
// a server-authorized workspace, reviewed normalized evidence and current time.
// This never authorizes a send, charge, connection, export or provider access.
const rules = Object.freeze({
  stripe: { capability: 'merchant-payments', modes: ['direct'], needs: ['merchant-verified', 'payments-ready'] },
  twilio: { capability: 'messaging', modes: ['direct', 'at-cost'], needs: ['sender-verified', 'consent-ready'] },
  ads: { capability: 'advertising', modes: ['direct'], needs: ['delegation-verified', 'catalog-published'] },
  gtm: { capability: 'tag-management', modes: ['direct'], needs: ['delegation-verified', 'consent-ready'] },
  ga: { capability: 'analytics', modes: ['direct'], needs: ['delegation-verified', 'consent-ready'] },
  business_profile: { capability: 'business-profile', modes: ['direct'], needs: ['delegation-verified', 'business-verified'] },
});
const modeDetails = Object.freeze({
  direct: { payer: 'business', control: 'Business owns compatible provider account and billing.',
    tradeoff: 'Provider bills the business; business manages provider fees and account portability.' },
  'at-cost': { payer: 'greenput', control: 'Tenant-specific eligible account managed by GreenPut.',
    tradeoff: 'Consolidated metering where permitted; actual provider cost only, separately disclosed GreenPut fees, portability subject to provider terms.' },
});
const token = s => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,96}$/.test(s);
const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
const record = (x, keys) => !!x && Object.getPrototypeOf(x) === Object.prototype &&
  Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x, k));
const revision = x => Number.isSafeInteger(x) && x > 0;
const amount = x => Number.isSafeInteger(x) && x >= 0;
const timestamp = x => typeof x === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(x) &&
  Number.isFinite(Date.parse(x)) && new Date(x).toISOString().slice(0,19) === x.slice(0,19);
const day = 86400000;
function check(ok) { if (!ok) throw new TypeError('Invalid provider configuration or evidence scope'); }
function unique(values) { return new Set(values).size === values.length; }
function list(x) { return Array.isArray(x) && x.length <= Object.keys(rules).length; }

// These are reviewed account references, not raw provider account IDs or keys.
// Explicitly distinct metadata and evidence are necessary: a customer billing
// ID (Stripe) is not proof of a corresponding merchant account.
export function integrationChoices(provider) {
  check(own(rules, provider));
  return rules[provider].modes.map(mode => ({ mode, ...modeDetails[mode] }));
}
export function projectProviderConnections({ scope, configuration, evidence = [], now = Date.now() }) {
  check(record(scope, ['siteId', 'workspaceId', 'kind']) && token(scope.siteId) &&
    ['merchant', 'informational'].includes(scope.kind) &&
    (scope.kind === 'merchant' ? token(scope.workspaceId) : scope.workspaceId === null) &&
    Number.isFinite(now) && list(evidence));
  check(record(configuration, ['schemaVersion', 'siteId', 'workspaceId', 'revision', 'connections']) &&
    configuration.schemaVersion === 1 && configuration.siteId === scope.siteId &&
    configuration.workspaceId === scope.workspaceId && revision(configuration.revision) &&
    list(configuration.connections));
  const configs = new Map(), refs = new Set();
  for (const row of configuration.connections) {
    check(record(row, ['provider', 'mode', 'accountRef', 'requested']) && own(rules, row.provider) &&
      rules[row.provider].modes.includes(row.mode) && token(row.accountRef) &&
      typeof row.requested === 'boolean' && !configs.has(row.provider) && !refs.has(row.accountRef));
    refs.add(row.accountRef);
    configs.set(row.provider, row);
  }
  check(scope.kind === 'merchant' || (configs.size === 0 && evidence.length === 0));
  const receipts = new Map();
  for (const row of evidence) {
    const config = configs.get(row?.provider);
    check(record(row, ['siteId', 'workspaceId', 'revision', 'provider', 'accountRef', 'mode', 'state',
      'observedAt', 'eligibility', 'checks', 'spend']) &&
      row.siteId === scope.siteId && row.workspaceId === scope.workspaceId &&
      row.revision === configuration.revision && config && config.accountRef === row.accountRef &&
      config.mode === row.mode && !receipts.has(row.provider) &&
      ['pending', 'verified', 'revoked'].includes(row.state) &&
      ['unknown', 'eligible', 'ineligible'].includes(row.eligibility) &&
      timestamp(row.observedAt) && Date.parse(row.observedAt) <= now &&
      Array.isArray(row.checks) && unique(row.checks) &&
      row.checks.every(x => rules[row.provider].needs.includes(x)));
    const spend = row.spend;
    check(spend === null || (record(spend, ['source', 'providerCostMinor', 'fundingMinor', 'greenputFeeMinor']) &&
      ['invoice', 'receipt', 'confirmed-meter', 'estimate', 'funding'].includes(spend.source) &&
      (spend.source === 'funding' ? spend.providerCostMinor === null && amount(spend.fundingMinor)
        : amount(spend.providerCostMinor) && spend.fundingMinor === null) &&
      (spend.greenputFeeMinor === null || amount(spend.greenputFeeMinor))));
    receipts.set(row.provider, row);
  }
  return Object.entries(rules).map(([provider, rule]) => {
    const config = configs.get(provider), receipt = receipts.get(provider);
    const stale = !!receipt && now - Date.parse(receipt.observedAt) > day;
    let status = scope.kind === 'informational' ? 'not-applicable' : !config?.requested ? 'off' :
      receipt?.state === 'revoked' ? 'revoked' : !receipt || stale ? 'unknown' :
      receipt.eligibility === 'ineligible' ? 'ineligible' :
      receipt.state === 'verified' && receipt.eligibility === 'eligible' &&
        rule.needs.every(k => receipt.checks.includes(k)) ? 'ready-for-review' : 'pending-review';
    const cost = receipt?.spend;
    const actual = cost && ['invoice', 'receipt', 'confirmed-meter'].includes(cost.source);
    return {
      provider, capability: rule.capability, status, operationAuthorized: false,
      choices: integrationChoices(provider), selected: config ? { mode: config.mode, ...modeDetails[config.mode] } : null,
      observedAt: receipt?.observedAt ?? null, stale,
      checksMissing: rule.needs.filter(k => !receipt?.checks.includes(k)),
      cost: {
        currency: 'USD', actualProviderMinor: actual ? cost.providerCostMinor : null,
        estimatedProviderMinor: cost?.source === 'estimate' ? cost.providerCostMinor : null,
        fundingMinor: cost?.source === 'funding' ? cost.fundingMinor : null,
        passThroughMinor: actual && config.mode === 'at-cost' ? cost.providerCostMinor : null,
        businessDirectMinor: actual && config.mode === 'direct' ? cost.providerCostMinor : null,
        greenputFeeMinor: actual ? cost.greenputFeeMinor : null,
      },
    };
  });
}

// A control-plane reconciliation must check the whole reviewed connection set,
// not just one view. Ref uniqueness does not prove the underlying provider
// identity; the server adapter must canonicalize it before generating refs.
export function validateProviderConnectionSet(entries) {
  check(Array.isArray(entries) && entries.length <= 10000);
  const sites = new Set(), workspaces = new Set(), accounts = new Set();
  for (const entry of entries) {
    projectProviderConnections(entry);
    const { scope, configuration } = entry;
    check(!sites.has(scope.siteId) && (scope.workspaceId === null || !workspaces.has(scope.workspaceId)));
    sites.add(scope.siteId);
    if (scope.workspaceId !== null) workspaces.add(scope.workspaceId);
    for (const row of configuration.connections) {
      const key = row.provider + ':' + row.accountRef;
      check(!accounts.has(key));
      accounts.add(key);
    }
  }
  return true;
}
