import assert from 'node:assert/strict';
import leads from '../../leads/src/index.js';
import { editorialFixture } from './_editorial-collections.mjs';

const sample = { slug:'sample', title:'Sample project', author:'Example author', category:'Examples',
  summary:'Local example.',body:'Synthetic source note.',collection:'project',subjectDate:'2025-01-01',source:'https://example.org/sample' };
const domain='warrendugan.com', page=domain+'/inquiries/sample', ownerPage='admin.'+domain+'/inquiries';

export async function inquiryFixture(t) {
  const x=await editorialFixture(t,'warrendugan');
  const calls=[]; let pauseDuringCheck=false;
  const check = {success:true,hostname:domain,action:'project_inquiry'};
  t.mock.method(globalThis,'fetch', async url => {
    assert.equal(url,'https://challenges.cloudflare.com/turnstile/v0/siteverify');
    calls.push('mock-check');
    if (pauseDuringCheck) assert.equal((await x.send('pause')).status,303);
    return Response.json(check);
  });
  const data = {DB:x.env.DB, WARRENDUGAN_INQUIRIES_ENABLED:'true', TURNSTILE_SECRET_KEY:'fixture',
    CONSENT_ENC_KEY:btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))),
    DSAR_EXPORT_SECRET:crypto.randomUUID(),DSAR_SIGNING_SECRET:crypto.randomUUID(),
    IP_SALT:crypto.randomUUID(), SUPPRESSION_SALT:crypto.randomUUID(),CONSENT_SUBJECT_SALT:crypto.randomUUID()};
  Object.assign(x.env,{GREENPUT_OWNER_ID:'synthetic-primary',WARRENDUGAN_INQUIRIES_ENABLED:'true',TURNSTILE_SITE_KEY:'fixture',
    LEADS:{fetch:(url,init)=>leads.fetch(new Request(url,init),data,{waitUntil:()=>assert.fail('Unexpected background delivery')})}});
  assert.equal((await x.article(sample)).status,303);
  const first=await x.publish(); await x.launch();
  const article=await x.run(domain+'/articles/sample');
  assert.equal(article.status,200);
  assert.match(await article.text(),/Ask a question about this project/);
  async function open() {
  const form=await x.run(page); assert.equal(form.status,200);
  const markup=await form.text();
  assert.match(markup,/Submit for review/);
  const cookie=form.headers.get('set-cookie').split(';')[0];
  const values=Object.fromEntries([...markup.matchAll(/<input type="hidden"[^>]*name="([^"]+)" value="([^"]+)"/g)].map(([,k,v])=>[k,v]));
  const submit=(email='reader@example.org',question='Example question')=>x.run(page,{ method:'POST', headers:{ cookie, origin:'https://'+domain,'cf-connecting-ip':'192.0.2.7'},
    body:new URLSearchParams({...values,email,question, consent:'yes','cf-turnstile-response':'fixture'}) });
  return submit;
  }
  return {x,data,open,calls,first,pause:()=>{pauseDuringCheck=true;}};
}
