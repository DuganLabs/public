// Keep one real HTTP cache. Playwright request interception would disable it.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { bnPickerSource, PICKER_CSS } from '../../libs/basenative/src/picker.js';
import { GLASS_CSS, GLASS_FONTS } from '../../libs/basenative/src/liquid-glass.js';
import { APP_APPEARANCE_CSS } from '../../libs/basenative/src/standalone-appearance.js';
import { bnAppearanceSource } from '../../libs/basenative/src/appearance.js';

const { chromium }=createRequire(new URL('../audit/package.json',import.meta.url))('playwright');
const platform='apps/greenput-platform/workspace/apps/platform/';
const config=readFileSync(platform+'vite.config.ts','utf8');
assert.match(config,/assets\/bn-appearance-\$\{hash\}\.\$\{ext\}/);
assert.ok(config.includes('bnAppearanceSource() + bnPickerSource()')
  && config.includes('GLASS_FONTS + APP_APPEARANCE_CSS + GLASS_CSS + PICKER_CSS'));
const rules=readFileSync(platform+'public/_headers','utf8');
assert.match(rules,/\/assets\/\*\s+Cache-Control: [^\n]*immutable/);
assert.match(rules,/\/index.html\s+Cache-Control: no-cache, must-revalidate/);
const assets=new Map([['/bn-appearance.js','window.legacy=true'],['/bn-appearance.css','body{color:black}']]);
function asset(ext,bytes) {
  const path='/assets/bn-appearance-'+createHash('sha256').update(bytes).digest('hex').slice(0,16)+'.'+ext;
  assets.set(path,bytes);
  return path;
}
const js=asset('js',bnAppearanceSource()+bnPickerSource());
const css=asset('css',GLASS_FONTS+APP_APPEARANCE_CSS+GLASS_CSS+PICKER_CSS);
let current=false;
const reads=new Map();
const server=createServer((req,res)=>{
  const path=req.url;
  if(assets.has(path)){
    reads.set(path,(reads.get(path)??0)+1);
    res.writeHead(200,{'Cache-Control':'public, max-age=31536000, immutable',
      'Content-Type':path.endsWith('.js')?'text/javascript':'text/css'}).end(assets.get(path));
  }else if(path==='/index.html'){
    res.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-cache, must-revalidate',
      'Content-Security-Policy':"default-src 'self'"}).end('<link rel="stylesheet" href="'+(current?css:'/bn-appearance.css')+
      '"><label>Method<select name="mode"><option>One</option></select></label><input type="date" aria-label="Day">'+
      '<script src="'+(current?js:'/bn-appearance.js')+'"></script>');
  }else res.writeHead(404).end();
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try {
  browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  const page=await browser.newPage({hasTouch:true,viewport:{width:390,height:844}});
  const url='http://127.0.0.1:'+server.address().port+'/index.html';
  for (const upgraded of [false,false,true,true]){
    current=upgraded;
    await page.goto(url);
    assert.equal(await page.evaluate(()=>!!window.legacy),!current);
    if(current){
      assert.equal(await page.locator('[data-bn-picker-trigger]:visible').count(),2);
      assert.equal(await page.locator('select:visible,input[type=date]:visible').count(),0);
    }
  }
  for(const path of assets.keys()) assert.equal(reads.get(path),1,path);
  console.log('Synthetic Chromium warm upgrade passed with one fetch per asset');
} finally {
  await browser?.close();
  server.close();
}
