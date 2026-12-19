// duganlabs T21 / brief F19: public entry of @duganlabs/gtm.
export {
  CONSENT_TYPES,
  CONSENT_TRIGGERS,
  CONSENT_UPDATE_EVENT,
  ENVIRONMENTS,
  GtmError,
  canonicalJson,
  findLeaks,
  generateAll,
  generateContainer,
  loadSources,
  validateContainerVersion,
} from './generate.js';
export { diffContainers, formatDiff } from './diff.js';
export { CREDENTIAL_ENV, PROMOTION, executePlan, missingCredentials, planPublish, planRollback, redact, versionNotes } from './publish.js';
export {
  BUILTIN_TRIGGERS,
  DRIFT_EXIT,
  READONLY_CREDENTIAL_ENV,
  VOLATILE_KEYS,
  compareContainer,
  detectDrift,
  executeAutoRevert,
  formatDriftReport,
  missingReadCredentials,
  normalizeContainer,
  renderDriftJson,
  sanitizeReport,
  snapshotEntries,
} from './drift.js';
