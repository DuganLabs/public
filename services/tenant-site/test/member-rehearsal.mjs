// In-process only. Neither the API nor any Worker mounts this transport.
// One reviewed product owner, one verified synthetic account and a local inbox.
import { registrationDb } from '../../../libs/greenput/test/registration-d1.mjs';
import { TENANT_EXPERIENCES, canAccessExperience } from '@duganlabs/greenput/experiences';
import { createRegistrationStore } from '@duganlabs/greenput/invitations';
import { t4bsEnrollment } from '../src/t4bs-enrollment.js';
import { invitedPlayerClaim } from '../src/t4bs-player-claim.js';

export async function memberRehearsal(t) {
  const portal=registrationDb(t,['053-tenant-handoffs']);
  const player=portal.account('t4bs-player');
  const peer=portal.account('another-player');
  const tenant=TENANT_EXPERIENCES.t4bs;
  const owner={subject:'fixture-product-owner',verified:true,owner:true,
    memberships:[{siteId:'t4bs',role:'owner',active:true}]};
  const recipientKey=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256',length:256},false,['sign']);
  let now=Date.now()-1000;
  const store=createRegistrationStore(portal.DB,{recipientKey,clock:()=>now,
    canInvite:async(site,email)=>site===tenant.siteId && email===player.email});
  const inbox=[];
  const scope={siteId:tenant.siteId,role:tenant.registrationRole};
  const audit=()=>store.list(tenant,owner);
  let review;
  const refuse=()=>new Response(null,{status:403});
  // No platform-wide authority implied. The second input models a separately
  // reviewed capability, never a value accepted from the request.
  const grant={siteId:'t4bs',role:'player',capability:'members:invite',
    subject:owner.subject,administrator:'operator',expiresAt:now+3600000};
  async function action(body,approval) {
    if(!approval || approval!==grant || approval.capability!=='members:invite' || approval.subject!==owner.subject || approval.expiresAt<=now ||
        approval.siteId!==scope.siteId || approval.role!==scope.role ||
        body.siteId!==scope.siteId || body.role!==scope.role || body.recipient!==player.email ||
        !portal.db.prepare('SELECT 1 FROM consumer_accounts WHERE id=? AND email=? AND email_verified_at IS NOT NULL').get(player.subject,player.email))return refuse();
    const latest=async()=>(await audit()).sort((a,b)=>b.created_at-a.created_at)[0];
    let row=await latest();
    const {command}=body;
    if(command!=='review'){
      const pending=review;
      review=null;
      if(!pending || pending.expires<=now || pending.proof!==body.confirmation ||
          pending.id!==row?.id || pending.status!==row?.status || !pending.actions.includes(command))return refuse();
      if(command==='end'){
        const confirm=await store.reviewPlayer(tenant,owner,player.email);
        if(confirm.id!==row.id)return refuse();
        await store.endPlayer(tenant,owner,confirm.id,confirm.confirmation);
      }
      if(command==='revoke' || command==='resend')await store.revoke(tenant,owner,row.id);
      if(command==='issue' || command==='resend'){
        now++;
        const [candidate]=await store.review(tenant,owner,{emails:[player.email]});
        if(!candidate)return refuse();
        inbox.push(await store.approve(tenant,owner,candidate.id,player.email));
      }
      row=await latest();
    }
    const state=row?.player_ended_at?'ended':row?.status;
    const [label,actions,when]=({
      approved:['Pending · expires',['resend','revoke'],row?.expires_at],
      accepted:['Accepted · membership active',['end'],row?.accepted_at],
      revoked:['Revoked',['issue'],row?.revoked_at],
      expired:['Expired',['issue'],row?.expires_at],
      ended:['Access ended',[],row?.player_ended_at],
    })[state]??['Verified recipient',['issue']];
    review={id:row?.id,status:row?.status,proof:crypto.randomUUID(),expires:now+300000,actions};
    return Response.json({state:label,reference:row?.id.slice(0,8),when,actions,proof:review.proof});
  }
  async function access(who=player){
    const actor=await store.principal(tenant,who);
    return {claim:await invitedPlayerClaim({GREENPUT_DB:portal.DB},actor),
      play:canAccessExperience(tenant,'play.t4bs.com',actor),
      admin:canAccessExperience(tenant,'admin.t4bs.com',actor),
      other:canAccessExperience(TENANT_EXPERIENCES.basenative,'account.basenative.com',actor)};
  }
  return {portal,player,peer,inbox,scope,action,grant,audit,access,
    advance(ms){now+=ms;},
    accept:(identity,token)=>store.accept(tenant,identity,token),
    join:request=>t4bsEnrollment(request,{portal,store,registry:TENANT_EXPERIENCES}),
  };
}
