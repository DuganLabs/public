// duganlabs T18 / brief F16: public entry of @duganlabs/usage (read-only usage-meter collector).
export { SCHEMA, METERS, REASONS, CREDENTIAL_ENV, UNATTRIBUTED, collectUsage, buildReport, credentialState } from './collect.js';
export { renderJson, renderMarkdown } from './report.js';
export { redact, redactDeep, hasSensitive } from './redact.js';
export {
  LOCAL_MODEL_SCHEMA,
  LOCAL_EVAL_SCHEMA,
  READ_ONLY_COMMANDS,
  RECORDED_EVAL_SUMMARY,
  parseOllamaPs,
  parseOllamaList,
  parseNvidiaSmi,
  parseOsMemory,
  collectLocalModelSnapshot,
  renderLocalModelReport,
} from './local-models.js';
