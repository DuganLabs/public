import assert from 'node:assert/strict';
// Chromium can skip route interception after a 303; CDP handles each real
// local Worker response separately, including fragments, cookies and CSP.
export async function interceptRenewal(page,site,{owner,failures},handle){
  const session=await page.context().newCDPSession(page);
  await session.send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
  session.on('Fetch.requestPaused',async({requestId,request,resourceType})=>{
    let icon=false;
    try{
      const url=new URL(request.url);assert.ok((Array.isArray(owner)?owner:[owner]).includes(url.origin),'unexpected host');
      const req=new Request(url,{headers:new Headers(request.headers),method:request.method,body:request.postData});
      let response;
      if(req.method==='GET'&&!url.search&&/^\/favicon(?:\.ico|\.svg|-(?:light|dark)\.png)$/.test(url.pathname)){
        response=await site.worker.fetch(req,site.env);assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/^image\//);icon=true;
      }else if(resourceType==='Font'&&req.method==='GET'&&!url.search&&/^\/_bn\/fonts\/[a-z-]+\.woff2$/.test(url.pathname)){
        response=await site.worker.fetch(req,site.env);assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'font/woff2');
      }else response=await handle(req,url);
      await session.send('Fetch.fulfillRequest',{requestId,responseCode:response.status,responseHeaders:[...response.headers].map(([name,value])=>({name,value})),body:Buffer.from(await response.arrayBuffer()).toString('base64')});
    }catch(error){if(icon&&error.message.includes('Invalid InterceptionId'))return;if(!page.isClosed())failures.push(error.message);await session.send('Fetch.failRequest',{requestId,errorReason:'BlockedByClient'}).catch(()=>{});}
  });
}
