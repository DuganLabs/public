import type { Job } from '@greenput/shared/models';

/**
 * A job has one recorded work interval. Keep it when reopening or resuming
 * the job. A direct finish can have no start, and adding one on reopen
 * would place it after the original finish.
 */
export function jobTransition(
  action: 'start' | 'finish',
  job: Pick<Job, 'actualStart' | 'actualEnd'>,
  now: Date = new Date(),
): Partial<Job> {
  if (action === 'start') {
    return job.actualStart || job.actualEnd
      ? { status: 'in_progress' }
      : { status: 'in_progress', actualStart: now.toISOString() };
  }
  return job.actualEnd
    ? { status: 'completed' }
    : { status: 'completed', actualEnd: now.toISOString() };
}
