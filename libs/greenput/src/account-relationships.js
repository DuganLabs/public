// Adapt the verified, unscoped account overview to BaseNative. A grant can
// still be revoked after the business is no longer a current connection.
import { bnRelationship } from '@duganlabs/basenative/relationship';

const fieldLabels = {
  firstName: 'First name', lastName: 'Last name', email: 'Email address', phone: 'Verified phone',
};
const actions = {
  grant: 'Permission granted', revoke: 'Access revoked', read: 'Information accessed',
  deny: 'Access denied', erase: 'Saved information erased', rate_limit: 'Access limit reached',
};
const when = new Intl.DateTimeFormat('en', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC',
});
const time = (value) => when.format(value) + ' UTC';
const sentence = (s) => /[.!?]$/.test(s.trim()) ? s.trim() : s.trim() + '.';
const labelList = (fields) => (fields || []).map((field) => fieldLabels[field]).join(', ');
const mode = (entry) => entry.mode === 'grant_keep' ? 'Grant & Keep' : 'Grant';

function duration(ms) {
  for (const [period, unit] of [[86400000, 'day'], [3600000, 'hour'], [60000, 'minute'], [1000, 'second'], [1, 'millisecond']]) {
    if (ms % period === 0) return (ms / period) + ' ' + unit + (ms === period ? '' : 's');
  }
}

export function accountRelationships(data, { token, invalidPolicy, now = Date.now(), action = '/actions', serviceSummary }) {
  if (!token) throw new TypeError('Missing account form token');
  const { grants, connections, transactions, history, policies, retention } = data;
  const names = new Map(connections.map((c) => [c.workspaceId, c.name]));
  const byId = new Map(grants.map((g) => [g.grantId, g]));
  const name = (id) => names.get(id) || 'Former connection';
  const active = grants.filter((g) => ['active', 'restricted'].includes(g.status));
  const decisions = policies.filter((p) => !active.some((g) => g.policyId === p.policyId));
  const grantForms = [];
  for (const policy of decisions) {
    const { workspaceId, policyId, version, retentionMs, retentionTrigger, accessMs, fields } = policy;
    let requiredChoice;
    if (retentionTrigger === 'job_completed') {
      const eligible = transactions.filter((job) => job.workspaceId === workspaceId
        && ['completed', 'invoiced', 'paid'].includes(job.status)
        && Date.parse(job.completedAt) <= now
        && Date.parse(job.completedAt) + retentionMs > now + accessMs);
      if (!eligible.length) continue;
      requiredChoice = {
        name: 'jobId', label: 'Completed job (required)',
        help: 'Choose one job. The retention period starts when that job was completed.',
        options: eligible.map((job) => ({
          value: job.jobId, label: 'Job ' + job.jobNumber + ' · ' + time(Date.parse(job.completedAt)),
        })),
      };
    }
    const retentionCopy = retentionMs
      ? 'A copy of the selected information can be kept for ' + duration(retentionMs)
        + (requiredChoice ? ' after job completion.' : ' from this decision.') + ' Later profile changes stay private.'
      : 'The business can read updates during this period. This permission excludes keeping a copy.';
    grantForms.push({
      title: name(workspaceId) + ' · ' + policy.purpose,
      description: sentence(policy.explanation) + ' Access lasts ' + duration(accessMs) + '. ' + retentionCopy
        + ' Choose at least one field. Policy ' + version + '.',
      values: { workspaceId, policyId, version },
      invalid: policyId === invalidPolicy,
      requiredChoice, choices: fields.map((value) => ({ value, label: fieldLabels[value] })),
      name: 'fields', multiple: true, button: mode(policy), command: 'grant',
    });
  }
  const sections = [{
    title: 'Sharing permissions',
    description: active.length
      ? 'Revoking stops access. Records subject to retention requirements may remain restricted.'
      : 'No active permissions. Sharing is optional and limited to the purpose you approve.',
    forms: active.map((g) => ({
      title: name(g.workspaceId) + ' · ' + g.purpose,
      description: mode(g) + ' · ' + g.status + ' · ' + labelList(g.fields)
        + '. Access ends ' + time(g.expiresAt) + '. ' + g.explanation,
      command: 'revoke', button: 'Revoke access', variant: 'ghost',
      values: { grantId: g.grantId, workspaceId: g.workspaceId },
    })),
  }];
  if (grantForms.length) sections.push({
    title: 'Choose what to share',
    description: 'Each decision applies to one business. Neither choice permits resale or marketing.',
    forms: grantForms,
  });
  const retained = grants.filter((g) => g.retainUntil && !g.erasedAt);
  if (retained.length || retention.length) sections.push({
    title: 'Retained information',
    items: [
      ...retained.map((g) => ({
        title: name(g.workspaceId) + ' · ' + g.purpose,
        detail: labelList(g.fields) + ' · Retention review on ' + time(g.retainUntil),
      })),
      ...retention.map((entry) => ({
        title: name(byId.get(entry.grantId)?.workspaceId),
        detail: entry.explanation + (entry.retainUntil ? ' Until ' + time(entry.retainUntil) + '.' : ''),
      })),
    ],
  });
  sections.push({
    title: 'Jobs and appointments',
    description: transactions.length ? '' : 'No jobs or appointments are linked to this account.',
    items: transactions.map((job) => ({
      title: name(job.workspaceId) + ' · Job ' + job.jobNumber,
      detail: job.status.replaceAll('_', ' ') + ' · ' + (Number.isFinite(Date.parse(job.scheduledStart))
        ? time(Date.parse(job.scheduledStart)) : job.scheduledStart),
    })),
  }, {
    title: 'Recent activity',
    description: history.length ? 'Up to 100 recent entries.' : 'Your permission changes and access history will appear here.',
    items: history.map((event) => {
      const grant = byId.get(event.grantId);
      return {
        title: actions[event.action] + ' · ' + name(grant.workspaceId),
        detail: [grant.purpose, labelList(event.fields), time(event.occurredAt)].filter(Boolean).join(' · '),
      };
    }),
  });
  const sidebar = [];
  const businesses = {
    title: 'Connected businesses',
    description: connections.length ? '' : 'No businesses connected yet.',
    items: connections.map(c => {
      if (!serviceSummary || c.workspaceId !== serviceSummary.workspaceId || c.source !== serviceSummary.source) {
        return { title: c.name };
      }
      const { href, label, pending } = serviceSummary;
      return { title: c.name, href, rel: 'noreferrer',
        detail: label + (pending ? ' · ' + pending + ' without an appointment' : '') };
    }),
  };
  // The sidebar follows up to 100 activity entries on a narrow screen.
  if (serviceSummary) sections.unshift(businesses);
  else sidebar.push(businesses);
  return bnRelationship({ sections, sidebar, token, action });
}
