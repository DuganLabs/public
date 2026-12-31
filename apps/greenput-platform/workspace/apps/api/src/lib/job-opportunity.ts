import { error } from './response';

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
