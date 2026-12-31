// Shared pure utility functions
export {
  formatDate,
  formatDateTime,
  isExpired,
  daysBetween,
  startOfDay,
  toRelativeTime,
} from './date';

export {
  bindPhoneInput,
  phoneInputSource,
  normalizePhone,
  formatPhone,
  toE164,
  optionalE164,
  normalizeUsMobile,
  maskPhone,
} from './phone';

// The API imports workspace-slug directly. Browser and wildcard consumers
// need only the format helpers and the existing hostname refusal policy.
export {
  generateSlug,
  isValidSlug,
  RESERVED_SUBDOMAINS,
  isReservedSlug,
} from './slug';

export { clampPage, buildMeta, parseListParams } from './pagination';
export type { PaginationMeta, ListParams } from './pagination';

export { formatCurrency, parseCurrency } from './currency';

export { displayTrade } from './trade';

export {
  ACCEPT_INVITE_PATH,
  DEPOSIT_PATH,
  INVOICE_PATH,
  PROPOSAL_PATH,
  QUOTE_PATH,
  appDocumentHref,
  inviteShareLink,
  invoiceShareLink,
  isPublicDocumentPath,
  proposalShareLink,
  publicSiteOrigin,
  referenceTenantOrigin,
  tenantDomainForEnvironment,
  tenantDomainForHostname,
} from './share-links';
export type {
  InviteShareContext,
  InvoiceShareContext,
  ProposalShareContext,
  PublicSiteSource,
  TenantDomain,
} from './share-links';

export {
  isBookable,
  resolveAvailabilityForDate,
  weekdayOf,
} from './availability';
export type {
  AvailabilitySource,
  DatedHours,
  OpeningHours,
  ResolvedDay,
  WeekdayHours,
} from './availability';
