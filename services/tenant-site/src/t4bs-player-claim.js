// The exact original invitation grant is the shared play/history key.
// Never infer ownership from a browser identifier or an unrelated role.
export async function invitedPlayerClaim(env, identity) {
  if (!env.GREENPUT_DB?.prepare || identity?.verified !== true || identity.owner === true ||
      !identity.memberships?.some(m => m.siteId === 't4bs' && m.role === 'player' && m.active === true)) return null;
  const grant = await env.GREENPUT_DB.prepare(
    `SELECT i.claim_id FROM (
       SELECT claim_id, accepted_at, approved_by, accepted_by FROM tenant_invitations
       WHERE site_id='t4bs' AND role='player' AND accepted_by=? AND status='accepted'
       ORDER BY accepted_at, id LIMIT 1
     ) i JOIN tenant_memberships m ON m.consumer_id=i.accepted_by
       AND m.granted_at=i.accepted_at AND m.granted_by=i.approved_by
     JOIN consumer_accounts a ON a.id=m.consumer_id
     WHERE m.site_id='t4bs' AND m.role='player' AND m.source='invitation'
       AND m.revoked_at IS NULL AND m.granted_at<=? AND a.email_verified_at IS NOT NULL`
  ).bind(identity.subject, Date.now()).first();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(grant?.claim_id)
    ? grant.claim_id : null;
}
