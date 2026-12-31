import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {mkdirSync} from 'node:fs';
import {loadFlattenedSeed, readFixture} from '../../../apps/greenput-platform/workspace/libs/shared/pricing/src/seed-loader.ts';

// Site publication and provider approval are separate. This is the same
// portfolio session that prepared the host. All storage is in-memory.
export async function tradeQualification(x, site) {
  const db = x.account.db;
  const grant = db.prepare(`SELECT tenant_id,workspace_id,user_id FROM site_management_grants
    WHERE site_id=? AND apex_host=? AND revoked_at IS NULL`).get(site.slug, site.domain);
  expect(grant).toMatchObject({workspace_id:'portfolio',user_id:'subject'});
  const before = await site.state();
  expect(before.visibility).toBe('public');
  // Independent synthetic clients retain their own Worker request budgets.
  const request = (command) => x.call('/api/intake/vertical', {
    headers:{'content-type':'application/json','cf-connecting-ip':'198.51.100.9'},
    ...(command ? {method:'POST',body:JSON.stringify(command)} : {}),
  });
  const read = async command => {
    const response = await request(command);
    const result = await response.json();
    expect(response.status, JSON.stringify(result.error)).toBe(200);
    return result.data;
  };
  expect((await request()).status).toBe(403);
  db.prepare(`INSERT INTO consumer_data_businesses(workspace_id,tenant_id,contractor_id,source,access_limit_per_minute)
    VALUES (?,?,1,?,10)`).run(grant.workspace_id,grant.tenant_id,site.slug);
  db.prepare(`UPDATE workspaces SET timezone='UTC',booking_lead_hours=1,booking_horizon_days=3,
    travel_buffer_minutes=30 WHERE id=?`).run(grant.workspace_id);
  for (let day=0;day<7;day++) {
    db.prepare(`INSERT INTO workspace_availability(id,workspace_id,weekday,opens_at,closes_at)
      VALUES (?,?,?,'08:00','17:00')`).run('week-'+day,grant.workspace_id,day);
  }
  const directory = fileURLToPath(new URL('../../../apps/greenput-platform/workspace/seeds/pricing/',import.meta.url));
  const {machines,rateCard} = loadFlattenedSeed(directory);
  const fixture = readFixture(directory+'fixtures/12-troubleshoot-diagnostic.json');
  const service = machines.find(m=>m.slug===fixture.machine);
  db.exec("INSERT INTO rate_cards(id,name) VALUES('default','Template')");
  db.prepare("INSERT INTO rate_card_versions(id,rate_card_id,version_number,rates_json,status) VALUES ('base','default',1,?,'published')").run(JSON.stringify(rateCard));
  db.prepare("INSERT INTO pricing_fsms(id,slug,vertical,name,current_version_id) VALUES ('shared',?,?,?,'service-1')").run(service.slug,service.vertical,service.name);
  db.prepare("INSERT INTO pricing_fsm_versions(id,fsm_id,version_number,graph_json,status) VALUES ('service-1','shared',1,?,'published')").run(JSON.stringify(service));
  const catalog = await read();
  expect(catalog.subscriptions).toHaveLength(0);
  const rates = await read({action:'rates',templateId:catalog.template.id,expectedVersion:0,hourlyCents:14000,
    minimumCents:21000,tripCents:6500,tripPolicy:'diagnostic_only',markupPercent:15,materialCents:{},
    confirmTemplateAndOverrides:true});
  const subscription = await read({action:'subscribe',fsmVersionId:catalog.services[0].fsmVersionId,
    rateCardVersionId:rates.id,serviceZips:['78704'],qualifiedUntil:new Date(Date.now()+86400000*30).toISOString(),
    confirmQualificationAndRates:true});
  const answers = {...fixture.answers};
  for(const key of ['first_name','last_name','email','phone','preferred_contact']) delete answers[key];
  const qualify = {action:'qualify',subscriptionId:subscription.id,answers};
  const quote = await read(qualify);
  expect(quote).toMatchObject({committed:false,service:service.slug,fsmVersionId:'service-1',
    rateCardVersionId:rates.id,result:{status:'quote',durationMinutes:180,terminal:'T_diagnostic_visit'}});
  expect(quote.result.high).toBeGreaterThanOrEqual(quote.result.low);
  const slot = quote.offer.slots[0];
  expect(Date.parse(slot.endUtc)-Date.parse(slot.startUtc)).toBe(180*60000);
  if (process.env.VERTICAL_BROWSER === '1') await inspectPanel(x,service,answers);
  // A proposed slot is not a committed booking. No reviewed consumer grant
  // or policy exists here. The host must not inherit HiPower's mappings.
  expect((await site.read('/services')).status).toBe(404);
  expect((await request({action:'book',subscriptionId:subscription.id,slot})).status).toBe(400);
  for(const table of ['consumer_data_grants','consumer_service_requests','consumer_service_bookings',
    'consent_records','jobs','job_slots','leads','payments']) {
    expect(db.prepare('SELECT COUNT(*) AS n FROM '+table).get().n,table).toBe(0);
  }
  await exerciseBookingEngine(x.account, grant.workspace_id, quote, fixture.answers);
  await read({action:'withdraw',subscriptionId:subscription.id});
  expect((await request(qualify)).status).toBe(404);
  expect((await site.state()).generation).toBe(before.generation);
}

// Separate, in-memory contract check. Only the isolated form fixture supplies
// contact details and intake consent. This is not a production grant or route.
async function exerciseBookingEngine(account,workspaceId,quote,answers) {
  const {DB:db,db:store}=account;
  const {accountQuoteId,createSession,completeSession,loadFlowByVersion,loadPublicSession} =
    await import('../../../apps/greenput-platform/workspace/libs/shared/pricing/src/store.ts');
  const {evaluate}=await import('../../../apps/greenput-platform/workspace/libs/shared/pricing/src/evaluate.ts');
  const {prepareQuoteLead}=await import('../../../apps/greenput-platform/workspace/libs/shared/pricing/src/lead.ts');
  const {prepareConsent,CONSENT_TEXT_INTAKE_V1}=await import('../../../apps/greenput-platform/workspace/libs/shared/consent/src/consent.ts');
  const {bookQuotedJob,offerSlots,findBookedJob}=await import('../../../apps/greenput-platform/workspace/apps/tenant-site/src/booking.ts');
  const flow=await loadFlowByVersion(db,quote.fsmVersionId,quote.rateCardVersionId);
  expect(flow.rateCardVersion.id).toBe(quote.rateCardVersionId);
  const env={in_service_area:true,rate_card_tuned:true};
  const result=evaluate(flow.machine,flow.rateCard,answers,env);
  const {terminal,low,high,durationMinutes}=quote.result;
  expect(result).toMatchObject({kind:'quote',terminal,low,high});
  const now=new Date();
  const offered=await offerSlots(db,workspaceId,result,now);
  const slot=quote.offer.slots.find(s=>offered.slots.some(o=>o.startUtc===s.startUtc && o.endUtc===s.endUtc));
  expect(slot).toBeDefined();
  expect(offered.durationMinutes).toBe(durationMinutes);
  const newId=()=>crypto.randomUUID();
  const session=await createSession(db,{id:accountQuoteId(),workspaceId,flow,env});
  expect(await loadPublicSession(db,session.id)).toBeNull();
  const completed=await completeSession(db,session,result);
  const prepared=await prepareQuoteLead({db,session:completed,machine:flow.machine,answers,result,newId});
  const consent=prepareConsent({db,newId,workspaceId,now:now.toISOString(),leadId:prepared.lead.leadId,
    consumerEmail:prepared.lead.email,fields:['name','email','phone','job_details'],
    source:'intake_quote',consentText:CONSENT_TEXT_INTAKE_V1});
  await db.batch([...prepared.statements,consent.statement]);
  const linked={...completed,lead_id:prepared.lead.leadId};
  const reserve=()=>bookQuotedJob({db,session:linked,flow,result,startUtc:slot.startUtc,durationMinutes,newId,now});
  expect(await reserve()).toMatchObject({kind:'cannot_receive',code:'CARD_REQUIRED'});
  expect(await findBookedJob(db,linked)).toBeNull();
  // Existing provider billing prerequisite in an isolated DB. No payment
  // adapter, queue, approved account relationship or network request.
  store.prepare("UPDATE workspaces SET stripe_customer_id='cus_fixture' WHERE id=?").run(workspaceId);
  expect(store.prepare('SELECT COUNT(*) n FROM opportunities').get().n).toBe(0);
  const booked=await reserve();
  expect(booked).toMatchObject({kind:'booked',scheduledStart:slot.startUtc,scheduledEnd:slot.endUtc});
  expect((await findBookedJob(db,linked)).id).toBe(booked.jobId);
  expect(await reserve()).toMatchObject({kind:'taken'});
  expect(store.prepare('SELECT count(*) n FROM jobs').get().n).toBe(1);
  expect((await offerSlots(db,workspaceId,result,now)).slots.some(s=>s.startUtc===slot.startUtc)).toBe(false);
  expect(store.prepare('SELECT count(*) n FROM job_slots WHERE job_id=?').get(booked.jobId).n).toBe(durationMinutes/30);
  expect(store.prepare('SELECT status FROM lead_meter_events').all()).toEqual([{status:'pending'}]);
  expect(store.prepare('SELECT count(*) n FROM payments').get().n).toBe(0);
  expect(store.prepare("SELECT count(*) n FROM jobs WHERE workspace_id<>?").get(workspaceId).n).toBe(0);
}

// Optional local proof using a clean, offline browser context and the actual
// portal bundle. Fulfill only the compiled assets and local Worker requests.
async function inspectPanel(x,service,answers) {
  const {platformAssets}=await import('./_service-authoring.mjs');
  const {assets,csp}=platformAssets();
  const {chromium}=createRequire(new URL('../../../tools/audit/package.json',import.meta.url))('playwright');
  const browser=await chromium.launch({headless:true,channel:process.env.VISUAL_QA_BROWSER_CHANNEL||undefined});
  const dir=new URL('../../../dist/audit/shared-service/',import.meta.url);
  mkdirSync(dir,{recursive:true});
  try{
    for(const width of [390,1440]) for(const colorScheme of ['light','dark']){
      const ip = '198.51.100.' + ((width===390?10:12)+(colorScheme==='dark'?1:0));
      const page=await browser.newPage({viewport:{width,height:900},offline:true,serviceWorkers:'block',colorScheme});
      page.setDefaultTimeout(4000);
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url());
        if (url.origin==='https://app.greenput.com' && req.method()==='GET'){
          if(url.pathname==='/settings')return route.fulfill({...assets.get('/index.html'),headers:{'content-security-policy':csp}});
          if(assets.has(url.pathname))return route.fulfill(assets.get(url.pathname));
        }
        if(url.origin==='https://api.greenput.com'){
          const result=await x.call(url.pathname+url.search,{method:req.method(),headers:{...await req.allHeaders(),'cf-connecting-ip':ip},body:req.postData()??undefined});
          return route.fulfill({status:result.status,headers:Object.fromEntries(result.headers),body:Buffer.from(await result.arrayBuffer())});
        }
        return route.abort();
      });
      await page.goto('https://app.greenput.com/settings?tab=services');
      const panel=page.getByTestId('vertical-services');
      await panel.getByRole('button',{name:'View shared services'}).click();
      await panel.getByRole('button',{name:'Try '+service.name}).click();
      for(let i=0;i<12;i++){
        await panel.locator('form, p').filter({hasText:/Continue|180 minutes/}).first().waitFor();
        const form=panel.locator('form');
        if(!await form.count())break;
        for(const field of await form.locator('input,select').all()){
          const key=await field.getAttribute('name');
          if(await field.evaluate(n=>n.tagName==='SELECT')){
            const label=await field.locator('option[value="'+answers[key]+'"]').innerText();
            await field.locator('..').getByRole('combobox').click();
            await page.getByRole('listbox').getByRole('option',{name:label,exact:true}).click();
          }
          else await field.fill(String(answers[key]));
        }
        const prior=await form.elementHandle();
        await form.getByRole('button',{name:'Continue'}).click();
        await page.waitForFunction(node=>!node.isConnected,prior);
      }
      await panel.getByText(/180 minutes/).waitFor();
      expect(await panel.innerText()).toContain('First available time');
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      expect(errors).toEqual([]);
      await panel.screenshot({path:fileURLToPath(new URL(width+'-'+colorScheme+'.png',dir))});
      await page.close();
    }
  }finally{await browser.close();}
}
