import type { ApiClient } from '@basenative/fetch';
import type { ServiceDefinition } from '@greenput/shared/models';

export interface ServiceRevision {
  id: string;
  revision: number;
  slug: string;
  definition: ServiceDefinition;
  publishedAt: string | null;
  withdrawnAt: string | null;
  publishedRevisionId: string | null;
  publishedRevision: number | null;
  publishedName: string | null;
  publishedHourlyRateCents?: number | null;
  publishedDurationMinutes?: number | null;
}
export interface ServiceListing {
  latest: ServiceRevision[];
  eligible: { id: string; slug: string; revision: number; name: string }[];
}
export interface ServicePreview {
  low: number;
  high: number;
  /** Older APIs return a price only. The priced minutes are not a booking length. */
  appointmentMinutes?: number | null;
}
export type ServiceChange =
  | { action: 'stage'; definition: ServiceDefinition; expectedRevision: number }
  | { action: 'publish' | 'withdraw'; revisionId: string };

export function createServicesApi(api: ApiClient) {
  const path = '/api/services';
  return {
    list: () => api.get<{ data: ServiceListing }>(path),
    preview: (definition: ServiceDefinition) =>
      api.post<{ data: ServicePreview }>(path, {
        action: 'preview',
        definition,
      }),
    change: (command: ServiceChange) =>
      api.post<{
        data: {
          id: string;
          revision: number;
          status: 'staged' | 'published' | 'withdrawn';
        };
      }>(path, command),
  };
}
