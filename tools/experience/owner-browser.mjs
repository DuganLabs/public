import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
import { d1 } from '../../services/leads/test/_d1.mjs';
import { buildSeedSql } from '../greenput/seed-all-domains.mjs';
import { signOwnerSession, OWNER_SESSION_COOKIE } from '../../libs/basenative/src/index.js';
import { createTenantSiteWorker } from '../../services/tenant-site/src/index.js';
import { sourceStatement } from './record.mjs';

const { chromium } = createRequire(new URL('../audit/package.json',import.meta.url))('playwright');
const {db,DB}=d1();
db.exec(buildSeedSql());
db.exec(readFileSync('tools/experience/portfolio.sql','utf8'));
const graph=JSON.parse(readFileSync(process.env.EI_FILE,'utf8'));
const insert=sourceStatement(graph,graph.snapshot.source);
db.prepare(insert.sql).run(...insert.params);
const worker=createTenantSiteWorker();
const env={
  DB, OWNER_AUTH_SECRET:crypto.randomUUID(), OWNER_EMAILS:'owner@example.com',
  LEADS:{fetch:async url=>String(url).endsWith('/scorecard')
    ? Response.json([{domain:'duganlabs.com',sent:1,confirmed:1,firstSendAt:new Date(Date.now()-86400000).toISOString()}])
    : Response.json({leads:[],stats:{total:1,last7:1,last1:1,sources:1},sourceList:[]})},
};
const token=await signOwnerSession(env.OWNER_EMAILS,env.OWNER_AUTH_SECRET);
const origin='https://private.duganlabs.com';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
const out='dist/ei/screens';
mkdirSync(out,{recursive:true});
try {
  for(const width of [390,1440]) for(const colorScheme of ['light','dark']){
    const page=await browser.newPage({viewport:{width,height:width===390?844:900},colorScheme,deviceScaleFactor:width===390?3:1});
    page.setDefaultTimeout(5000);
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if (url.origin!==origin) return route.abort();
      const response=await worker.fetch(new Request(url,{headers:{cookie:OWNER_SESSION_COOKIE+'='+token}}),env);
      await route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
    });
    async function check(name) {
      await page.evaluate(()=>document.fonts.ready);
      const size=await page.evaluate(()=>document.documentElement.scrollWidth);
      assert.ok(size<=width,name+' at '+width+' overflow '+size);
      assert.equal(await page.locator('main h1').count(),1);
      await page.screenshot({path:out+'/'+name+'-'+width+'-'+colorScheme+'.png',scale:'css'});
    }
    const nav=page.getByRole('navigation',{name:'Owner navigation'});
    const go=async name=>{
      const item=nav.getByRole('link',{name,exact:true});
      await item.focus();
      await page.keyboard.press('Enter');
      await nav.getByRole('link',{name,exact:true}).and(page.locator('[aria-current=page]')).waitFor();
    };
    await page.goto(origin+'/');
    await check('hub');
    await go('PM Boards');
    await check('boards');
    await go('Experience Intelligence');
    await go('Email scorecard');
    await page.reload();
    await page.getByText('Insufficient history',{exact:true}).waitFor();
    await check('scorecard');
    await page.locator('details[data-bn="record"]').first().locator('summary').click();
    await check('details');
    await page.goBack();
    await page.getByRole('heading',{name:'Experience Intelligence',exact:true}).waitFor();
    await check('overview');
    await go('Hub');
    await go('Experience Intelligence');
    await page.getByRole('link',{name:/^t4bs\.com/}).click();
    await check('domain');
    await page.getByRole('link',{name:/^private\.t4bs\.com\/play\/preview t4bs\/play/}).click();
    await page.getByRole('heading',{name:'private.t4bs.com/play/preview',exact:true}).waitFor();
    await check('route');
    await page.getByRole('link',{name:'Overview',exact:true}).click();
    await page.getByRole('link',{name:/regression signatures/}).click();
    await check('findings');
    await page.getByRole('link',{name:/^Delivery history/}).click();
    await page.getByRole('link',{name:'Delivery',exact:true}).click();
    assert.equal(new URL(page.url()).searchParams.get('revision'),graph.snapshot.source);
    await page.goBack();
    await page.goBack();
    await page.getByRole('link',{name:/^Picker/}).click();
    await check('issue');
    for(const [name,query] of [['code','view=code'],['tokens','layer=token'],['history','view=history'],['delivery','view=delivery'],['definition','definition=primitive:kit/bnField']]){
      await page.goto(origin+'/pm/ei?'+query);
      await check(name);
      if(name==='delivery'){await page.reload();await page.getByRole('heading',{name:'Delivery',exact:true}).waitFor();}
    }
    console.log(width,colorScheme,'passed');
    await page.close();
  }
} finally {
  await browser.close();
  db.close();
}
