import { test, expect } from '@playwright/test';
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { render } from '../../packages/server/src/render.js';
import { validateTemplate } from '../../packages/validate/src/validate.js';

// Unlike screenshot fixtures, this test must use actual browser CSP.
test.use({ bypassCSP: false,
  launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {} });

const origin = 'https://generated-policy.example.test';
const nonce = 'cG9saWN5Zml4dHVyZQ==';
const fragment = '<a href="{{ url() }}" title="{{ label }}">Read</a><a :href="url()">More</a>';
const allowed = '/guide?a=1&b=2';
const disallowed = 'file:fixture'; // inert fixture; never navigated to or loaded

test('generated fragment validation and both URL binding forms agree under browser-enforced CSP', async ({ page }) => {
  expect(validateTemplate(fragment,{context:{url:()=>allowed,label:'Guide'}}).valid).toBe(true);
  // Direct trusted host rendering remains separate from validation of generated markup.
  const unsupported = '<iframe title="Fixture"></iframe>';
  expect(validateTemplate(unsupported).valid).toBe(false);
  expect(render(unsupported,{})).toBe(unsupported); // trusted render is not a sanitizer
  const ssr = render(fragment,{url:()=>allowed,label:'Guide'});
  const blockedSsr = render(fragment,{url:()=>disallowed,label:'Guide'});
  expect(blockedSsr).not.toContain('href=');
  const bundle = await build({
    stdin: { resolveDir:fileURLToPath(new URL('../../packages/runtime/src/',import.meta.url)),
      sourcefile:'generated-policy-fixture.js', loader:'js', contents:`
        import { hydrate, signal } from './index.js';
        const url=signal(${JSON.stringify(allowed)}), diagnostics=[];
        hydrate(document.getElementById('client'), {url,label:'Guide'}, {onDiagnostic:d=>diagnostics.push(d.code)});
        window.policyFixture={update:value=>url.set(value), diagnostics};
      ` },
    bundle:true,write:false,platform:'browser',format:'esm',
  });
  const blockedRequests = [];
  await page.route('**/*',async route=>{
    const request=route.request(), url=new URL(request.url());
    if(url.origin!==origin||request.method()!=='GET'){
      blockedRequests.push(url.origin);
      return route.abort();
    }
    if(url.pathname==='/fixture.js')return route.fulfill({contentType:'text/javascript',body:bundle.outputFiles[0].text});
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',
      headers:{'content-security-policy':`default-src 'none'; script-src 'nonce-${nonce}'; style-src 'none'; object-src 'none'; base-uri 'none'; connect-src 'none'; frame-src 'none'`},
      body:`<!doctype html><html lang="en"><meta charset="utf-8"><title>Generated fragment fixture</title>
        <main><section id="server">${ssr}</section><section id="client">${fragment}</section></main>
        <script>window.unapprovedHostScriptRan=true</script>
        <script nonce="${nonce}" type="module" src="/fixture.js"></script></html>`});
    return route.fulfill({status:404,body:''});
  });
  const response=await page.goto(origin+'/');
  expect(response.headers()['content-security-policy']).toContain("script-src 'nonce-");
  await page.waitForFunction(()=>!!window.policyFixture);
  expect(await page.evaluate(()=>window.unapprovedHostScriptRan)).toBeUndefined();
  const hrefs = selector => page.locator(selector+' a').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')));
  expect(await hrefs('#server')).toEqual([allowed,allowed]);
  expect(await hrefs('#client')).toEqual([allowed,allowed]);
  await page.evaluate(value=>window.policyFixture.update(value),disallowed);
  expect(await hrefs('#client')).toEqual([null,null]);
  expect(await page.evaluate(()=>window.policyFixture.diagnostics)).toEqual(['BN_UNSAFE_URL','BN_UNSAFE_URL']);
  await page.evaluate(value=>window.policyFixture.update(value),allowed);
  expect(await hrefs('#client')).toEqual([allowed,allowed]);
  expect(blockedRequests).toEqual([]);
});
