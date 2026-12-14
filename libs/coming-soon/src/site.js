// Shim (ADR 0008 P3): the site Worker is BaseNative's createSite, hosted as a
// GreenPut tenant (lead flow, consent, booking, billing, leads view, passkey storage).
export { createTenant as createSite } from '@duganlabs/greenput/tenant';
export { favicon, faviconIco, withNoTransform, landingPath, relyingPartyId } from '@duganlabs/basenative/site';
