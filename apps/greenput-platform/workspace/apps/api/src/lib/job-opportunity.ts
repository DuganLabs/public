import { error } from './response';
import { WEBSITE_BOOKING_RECEIPT } from '@greenput/shared/scheduling';

// Both manual forms collect a specific interval. A sales stage alone
// supplies neither a start time nor permission to reserve capacity.
export function manualAppointment(body: Record<string, unknown>) {
  const { scheduledStart, scheduledEnd } = body;
  if (
    typeof scheduledStart !== 'string' ||
    typeof scheduledEnd !== 'string' ||
    !(Date.parse(scheduledStart) < Date.parse(scheduledEnd))
  ) {
    return error(
      'Choose a start time and a later end time for this job.',
      400,
      'INVALID_SCHEDULE',
    );
  }
  return { scheduledStart, scheduledEnd };
}

// The CRM stage is editable. Only an actual quote-session link establishes
// ownership by the FSM booking flow, including quotes attached to estimates.
export const FSM_QUOTE_LINK = [
  'EXISTS (SELECT 1 FROM pricing_quote_sessions s WHERE s.workspace_id = o.workspace_id AND s.lead_id = o.lead_id)',
  'EXISTS (SELECT 1 FROM estimates e JOIN pricing_quote_sessions s ON s.id = e.quote_session_id AND s.workspace_id = e.workspace_id WHERE e.workspace_id = o.workspace_id AND e.opportunity_id = o.id)',
].join(' OR ');

// A null id in the job's required opportunity FK aborts the whole batch
// if the opportunity was removed or linked to a quote after preflight.
export const MANUAL_JOB_OPPORTUNITY = [
  'SELECT o.id FROM opportunities o WHERE o.id = ? AND o.workspace_id = ?',
  'AND NOT (' + FSM_QUOTE_LINK + ')',
].join(' ');

// Scope each receipt to the job. Only the tenant website's completed quote
// with a matching creation receipt has the existing self-service route.
export const JOB_SCHEDULE_AUTHORITY = `
  CASE WHEN EXISTS (SELECT 1 FROM consumer_service_bookings b WHERE b.job_id = j.id) THEN 'review'
    WHEN EXISTS (
      SELECT 1 FROM opportunities o WHERE o.id = j.opportunity_id
        AND o.workspace_id = j.workspace_id AND (${FSM_QUOTE_LINK})
    ) THEN CASE WHEN EXISTS (
      SELECT 1 FROM opportunities o
      JOIN pricing_quote_sessions s ON s.workspace_id = o.workspace_id AND s.lead_id = o.lead_id
      WHERE o.id = j.opportunity_id AND o.workspace_id = j.workspace_id
        AND ${WEBSITE_BOOKING_RECEIPT}
    ) THEN 'quote' ELSE 'review' END
    ELSE 'manual'
  END`;

export const fsmBookingRequired = () =>
  error(
    'Schedule this quote through its booking flow. If it is already booked, open the existing job.',
    409,
    'FSM_BOOKING_REQUIRED',
  );

export function refusedJobOpportunity(err: unknown): boolean {
  return (
    err instanceof Error &&
    err.message.includes('NOT NULL constraint failed: jobs.opportunity_id')
  );
}
