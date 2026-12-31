import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { launchBrowser } from '../../../tools/audit/visual-qa.mjs';
import { bnPickerSource, PICKER_CSS } from '../src/picker.js';
import { bnField } from '../src/components.js';
import { iconSprite, pickerIcons } from '../src/icons.js';

const { chromium } = createRequire(new URL('../../../tools/audit/package.json', import.meta.url))('playwright');

test('one BaseNative picker host for markup and mounted forms with CSP enforced', async t => {
  const browser = process.env.CHROMIUM_PATH ?
    await chromium.launch({ executablePath: process.env.CHROMIUM_PATH }) : await launchBrowser(chromium);
  t.after(() => browser.close());
  for (const fallback of [false, true]) for (const colorScheme of ['light','dark']) {
    await t.test((fallback ? 'viewport layout without anchors or popovers' : 'supported top layer') + ' - ' + colorScheme, async () => {
      const page = await browser.newPage({ offline: true, bypassCSP: false, hasTouch: true,
        viewport: { width: fallback ? 320 : 1024, height: 740 }, colorScheme, locale:'en-US', timezoneId: 'America/Los_Angeles' });
      page.setDefaultTimeout(3500);
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      const setup = fallback ? `
        Object.defineProperty(HTMLElement.prototype,'showPopover',{value:undefined});
        const supports = CSS.supports.bind(CSS);
        CSS.supports = (...args) => !args.join(' ').includes('anchor') && supports(...args);
      ` : '';
      await page.setContent(`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-test'; script-src 'nonce-test'">
        <style nonce="test">${PICKER_CSS}</style>
        <form>
          <label><span>Delivery</span><select name="method" required aria-controls="note">
            <option value="">Select a method</option>
            <optgroup label="Unavailable" disabled><option>Air</option></optgroup>
            <optgroup label="Available"><option>Boat</option><option>Rail</option></optgroup>
          </select></label>
          <button type="button" id="next">Next</button>
          <select multiple aria-label="Multiple"><option>X</option></select>
          <input type="date" aria-label="Day" aria-describedby="note" value="2096-02-28" name="day" required>
          <span id="note"></span>
        </form>${iconSprite(pickerIcons)}
        <script nonce="test">${setup}
        window.events=[];
        for (const type of ['input','change']) document.addEventListener(type,e=>events.push(e.target.name+':'+type));
        ${bnPickerSource()}</script>`);
      const method = page.locator('select[name="method"]');
      const select = page.getByRole('combobox', { name:'Delivery' });
      const list = page.getByRole('listbox', { name:'Delivery' });
      assert.equal(await page.locator('[multiple][data-bn-picker-control]').count(), 0);
      assert.equal(await method.evaluate(el => el.validity.valueMissing && el.inert && el.tabIndex === -1), true);
      assert.equal(await method.evaluate(el => el.getClientRects().length), 0, 'no rendered native wheel target');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Alt+ArrowDown');
      await list.waitFor();
      assert.equal(await list.getAttribute('data-placement'), fallback ? 'viewport' : 'anchor');
      assert.equal(await list.evaluate(n => n.hasAttribute('popover') && n.matches(':popover-open')), !fallback);
      assert.equal(await select.getAttribute('aria-controls'), await list.getAttribute('id'));
      assert.equal(await select.getAttribute('aria-expanded'), 'true');
      assert.ok(await select.evaluate(el => el.matches(':focus-visible')));
      await page.keyboard.press('ArrowDown');
      assert.equal(await select.evaluate(el => document.getElementById(el.getAttribute('aria-activedescendant')).textContent), 'Boat');
      await page.keyboard.press('Escape');
      assert.equal(await method.inputValue(), '');
      assert.equal(await select.getAttribute('aria-controls'), 'note');
      assert.equal(await select.getAttribute('aria-expanded'), 'false');
      await page.keyboard.press('r');
      await page.keyboard.press('Enter');
      assert.equal(await method.inputValue(), 'Rail');
      assert.deepEqual(await page.evaluate(() => window.events), ['method:input','method:change']);
      await method.evaluate(el => { el.value = 'Boat'; });
      assert.equal(await select.textContent(), 'Boat');
      await method.evaluate(el => { el.selectedIndex = 3; });
      assert.equal(await select.textContent(), 'Rail');
      await page.getByText('Delivery', { exact: true }).tap();
      await list.waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await method.inputValue(), 'Rail');
      await page.evaluate(() => {
        document.addEventListener('pointerdown', e => {
          if(e.pointerType==='touch') window.tapCancelled=e.defaultPrevented;
        }, { once:true });
      });
      await select.tap();
      assert.equal(await page.evaluate(() => window.tapCancelled), false, 'WebKit needs the compatibility click');
      assert.ok(await list.locator('use').evaluate(el => el.getBBox().width > 0));
      await list.getByRole('option', {name:'Boat'}).tap();
      await select.tap();
      await page.keyboard.press('Tab');
      assert.equal(await list.count(), 0);
      assert.equal(await page.evaluate(() => document.activeElement.id), 'next');
      async function checkTemporal(control, open) {
        assert.equal(await control.getAttribute('aria-expanded'), null);
        assert.equal(await control.getAttribute('aria-haspopup'), 'dialog');
        assert.equal(await control.getAttribute('aria-keyshortcuts'), 'Alt+ArrowDown');
        assert.equal(await control.evaluate(el => el.hasAttribute('data-bn-picker-open')), open);
        const id = open ? await page.getByRole('dialog').getAttribute('id') : null;
        assert.equal(await control.getAttribute('aria-controls'), id);
      }
      const day = page.getByRole('button',{name:'Day',exact:true});
      const dayValue = page.locator('input[name="day"]');
      async function oneTemporalFace(input, control) {
        assert.deepEqual(await input.evaluate(el => [getComputedStyle(el).display, el.getClientRects().length, el.inert]), ['none',0,true]);
        assert.equal(await control.evaluate(el => el.parentElement.querySelectorAll('[data-bn-picker-trigger]').length),1);
        assert.ok((await control.boundingBox()).height>=44);
      }
      await oneTemporalFace(dayValue, day);
      assert.equal(await day.innerText(), 'February 28, 2096');
      assert.deepEqual(await day.evaluate(el=>el.getAttribute('aria-describedby').split(' ').map(id=>{
        const node=document.getElementById(id);return [node.textContent,node.hidden];
      })), [['February 28, 2096',false],['Required',true],['',false]]);
      assert.equal(await day.getAttribute('aria-required'),null);
      await dayValue.evaluate(el=>{el.lang='fr'});
      await page.waitForFunction(()=>document.querySelector('input[name="day"]').parentElement.querySelector('button').innerText==='28 février 2096');
      await dayValue.evaluate(el=>{el.lang='en-US'});
      await checkTemporal(day, false);
      await day.tap();
      const dialog = page.getByRole('dialog', {name:'Day'});
      await dialog.waitFor();
      const dayPreview = dialog.getByRole('status', {name:'Selected value preview'});
      assert.equal(await dayPreview.innerText(), await day.innerText());
      await checkTemporal(day, true);
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      const pendingDay = await dayPreview.innerText();
      await dialog.getByRole('button', {name:'Apply'}).tap();
      await checkTemporal(day, false);
      assert.equal(await day.innerText(), pendingDay);
      assert.deepEqual(await page.evaluate(() => Object.fromEntries(new FormData(document.forms[0]))),
        {method:'Boat',day:'2096-02-29'});
      await dayValue.evaluate(el=>{el.value=''});
      assert.equal(await day.innerText(),'Choose a date');
      assert.equal(await dayValue.evaluate(el=>el.reportValidity()),false);
      assert.equal(await day.getAttribute('aria-invalid'),'true');
      assert.equal(await day.evaluate(el=>el===document.activeElement),true);
      assert.ok(await page.locator('[data-bn-picker-error]').textContent());
      await dayValue.evaluate(el=>{el.valueAsDate=new Date(Date.UTC(2096,3,1))});
      assert.equal(await day.innerText(),'April 1, 2096');
      assert.equal(await day.getAttribute('aria-invalid'),null);
      assert.equal(await page.locator('[data-bn-picker-error]').count(),0);
      await dayValue.evaluate(el=>el.stepUp());
      assert.equal(await day.innerText(),'April 2, 2096');
      await dayValue.evaluate(el=>{el.disabled=true});
      assert.equal(await day.isDisabled(), true);
      await dayValue.evaluate(el=>{el.disabled=false});
      assert.equal(await day.isEnabled(), true);
      await page.evaluate(() => {
        const time = document.createElement('input');
        time.type='time';time.name='hour';time.setAttribute('aria-label','Hour');
        document.forms[0].append(time);
      });
      const time=page.getByRole('button',{name:'Hour',exact:true});
      const hourValue=page.locator('input[name="hour"]');
      await oneTemporalFace(hourValue, time);
      assert.equal(await time.innerText(),'Choose a time');
      await hourValue.evaluate(el=>{el.placeholder='Choose an arrival time'});
      assert.equal(await time.innerText(),'Choose an arrival time');
      await hourValue.evaluate(el=>{el.valueAsNumber=(13*60+45)*60000});
      assert.equal(await hourValue.inputValue(),'13:45');
      assert.match(await time.innerText(),/^1:45\s*PM$/);
      await time.tap();
      const timeDialog = page.getByRole('dialog', {name:'Hour'});
      const timePreview = timeDialog.getByRole('status', {name:'Selected value preview'});
      assert.equal(await timePreview.innerText(), await time.innerText());
      await checkTemporal(time, true);
      await timeDialog.getByRole('radio', {name:'AM'}).tap();
      assert.match(await timePreview.innerText(), /^1:45\s*AM$/);
      assert.equal(await hourValue.inputValue(), '13:45');
      await page.mouse.click(2,2);
      await checkTemporal(time, false);
      assert.equal(await hourValue.inputValue(), '13:45');
      await hourValue.evaluate(el=>{el.setAttribute('data-bn-hour-cycle','h23');});
      assert.equal(await time.innerText(), '13:45');
      assert.equal(await page.getByRole('dialog').count(),0);
      await select.tap();
      await page.evaluate(() => document.forms[0].reset());
      assert.equal(await list.count(),0);
      assert.equal(await method.inputValue(),'');
      // Responsive tabs temporarily remove the select itself, not its face.
      const chooser=await method.elementHandle();
      await chooser.evaluate(el=>el.remove());
      assert.equal(await page.locator('[data-bn-picker-host]:not(:has(input,select))').count(),0);
      await chooser.evaluate(el=>document.querySelector('label').append(el));
      assert.equal(await select.evaluate(el=>el.parentElement.querySelectorAll(':scope > svg').length),1);
      await select.tap();
      await list.waitFor();
      await page.keyboard.press('Escape');

      // Test the same typeahead on a mounted field with and without the
      // top layer. Search, navigation and cancellation never submit changes.
      const people=bnField({name:'person',label:'Byline',id:'byline',type:'select',options:[
        {label:'Choose a profile',value:''},
        {label:'Writer 1',value:'one',secondaryLabel:'one'},
        {label:'Writer 19',value:'first',secondaryLabel:'first'},
        {label:'Writer 19',value:'second',secondaryLabel:'second'},
        {label:'Lloyd',value:'lloyd'}, {label:'Laura',value:'laura'},
        {label:'Winter',value:'winter'},
        {label:'Lee & "L" '+ 'x'.repeat(72),value:'internal',secondaryLabel:'public-profile'},
      ]});
      await page.evaluate(markup=>document.forms[0].insertAdjacentHTML('beforeend',markup),String(people));
      const byline=page.getByRole('combobox',{name:'Byline'});
      const peopleList=page.getByRole('listbox',{name:'Byline'});
      const activeName=()=>peopleList.locator('[data-active]').evaluate(el=>el.getAttribute('aria-label')||el.textContent);
      const person=page.locator('select[name="person"]');
      await person.evaluate(el=>{el.options[2].disabled=true});
      await byline.focus();
      await page.keyboard.type('WRiter 19');
      assert.equal(await activeName(),'Writer 19 (second)');
      assert.equal(await person.inputValue(),'');
      assert.equal(await peopleList.getByRole('option',{name:'Writer 19 (first)'}).getAttribute('aria-disabled'),'true');
      assert.ok(await peopleList.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await page.keyboard.press('Escape');
      await page.keyboard.type('ww');
      assert.equal(await activeName(),'Writer 19 (second)');
      await page.keyboard.press('Tab');
      assert.equal(await peopleList.count(),0);
      await byline.press('l');
      await page.keyboard.type('loyd');
      assert.equal(await activeName(),'Lloyd');
      await page.keyboard.press('ArrowDown');
      assert.deepEqual(await page.evaluate(()=>events.filter(x=>x.startsWith('person:'))),[]);
      await page.keyboard.press('Space');
      assert.equal(await person.inputValue(),'laura');
      await byline.press('Space');
      await page.keyboard.press('End');
      assert.ok((await activeName()).startsWith('Lee & "L" '));
      assert.ok((await activeName()).includes('public-profile') && !(await activeName()).includes('internal'));
      await page.keyboard.press('Escape');
      assert.equal(await byline.evaluate(el=>new FormData(el.form).get('person')),'laura');
      assert.deepEqual(await page.evaluate(()=>events.filter(x=>x.startsWith('person:'))),['person:input','person:change']);

      // A six-row month can put the selected date below the scrollport.
      // Exercise both initial focus in landscape and a viewport that shrinks
      // later while the user is editing the clock.
      await page.evaluate(() => {
        const slot=document.createElement('input');
        slot.type='datetime-local';slot.name='release';slot.value='2025-03-31T14:22';
        slot.setAttribute('aria-label','Release');
        document.forms[0].prepend(slot);
      });
      const release=page.getByRole('button',{name:'Release',exact:true});
      const calendar=page.getByRole('dialog',{name:'Release'});
      const releaseValue=page.locator('input[name="release"]');
      await oneTemporalFace(releaseValue, release);
      await releaseValue.evaluate(el=>{el.value=''});
      assert.equal(await release.innerText(),'Choose a date and time');
      await releaseValue.evaluate(el=>{el.valueAsNumber=Date.UTC(2025,2,31,14,22)});
      assert.match(await release.innerText(),/^March 31, 2025 at 2:22\s*PM$/);
      assert.equal(await releaseValue.inputValue(),'2025-03-31T14:22');
      assert.deepEqual(await releaseValue.evaluate(el=>{
        try{el.valueAsDate=new Date(0)}catch(error){return [error.name,el.value]}
      }),['InvalidStateError','2025-03-31T14:22']);
      const landscape={width:568,height:320}, narrow={width:500,height:300};
      const painted=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      const checkFocus=async selector=>{
        await page.waitForFunction(selector=>{
          const node=document.activeElement;
          if(!node.matches(selector) || getComputedStyle(node).outlineStyle==='none')return false;
          const panel=node.closest('[role="dialog"]');
          const rect=node.getBoundingClientRect(), bounds=panel.getBoundingClientRect();
          return rect.top>=bounds.top && rect.bottom<=bounds.bottom && bounds.bottom<=innerHeight &&
            bounds.left>=0 && bounds.right<=innerWidth;
        },selector,{timeout:2000});
        assert.equal(await page.evaluate(()=>scrollY),0,'only the picker should scroll');
      };
      await page.setViewportSize(landscape);
      await painted();
      await release.press('Alt+ArrowDown');
      await checkTemporal(release, true);
      await checkFocus('[data-day="2025-03-31"]');
      assert.equal(await calendar.getByRole('status', {name:'Selected value preview'}).innerText(), await release.innerText());
      assert.ok(await calendar.evaluate(el=>el.scrollHeight<=el.clientHeight+1),'both columns fit');
      await page.setViewportSize(narrow);
      await painted();
      await checkFocus('[data-day="2025-03-31"]');
      assert.ok(await calendar.evaluate(el=>el.scrollTop>0 && el.scrollHeight>el.clientHeight));
      await calendar.evaluate(el=>{el.scrollTop=el.scrollHeight});
      await page.evaluate(()=>document.dispatchEvent(new Event('scroll')));
      await painted();
      assert.ok(await calendar.evaluate(el=>el.scrollTop+el.clientHeight>=el.scrollHeight-1),'allow manual scrolling past focus');
      await page.keyboard.press('Escape');
      assert.ok(await release.evaluate(el=>el===document.activeElement));
      await release.tap();
      await calendar.waitFor();
      assert.equal(await calendar.locator('[data-keyboard-open]').count(),0);
      await calendar.getByRole('button',{name:'Cancel'}).tap();
      await release.press('Alt+ArrowDown');
      await checkFocus('[data-day="2025-03-31"]');
      await page.keyboard.press('Escape');
      await page.setViewportSize({width:568,height:840});
      await painted();
      await release.press('Alt+ArrowDown');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await checkFocus('[role="spinbutton"]');
      await page.setViewportSize(narrow);
      await checkFocus('[role="spinbutton"]');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('input[name="release"]').inputValue(),'2025-03-31T14:22');
      assert.ok(await release.evaluate(el=>el===document.activeElement));
      assert.deepEqual(errors,[]);
      await page.close();
    });
  }
  await t.test('leaves the native field and label intact without the picker stylesheet', async () => {
    const page=await browser.newPage({offline:true,bypassCSP:false});
    try {
      await page.setContent(`<form><label for="plain-day">Plain date</label><input id="plain-day" name="plain-day" type="date" value="2025-03-31"></form>
        <script>document.getElementById('plain-day').focus();${bnPickerSource()}</script>`);
      const plain=page.locator('#plain-day');
      assert.equal(await page.locator('[data-bn-picker-trigger]').count(),0);
      assert.deepEqual(await plain.evaluate(el=>[
        el.getClientRects().length,el.inert,el.labels[0].htmlFor,new FormData(el.form).get(el.name),el===document.activeElement,
      ]),[1,false,'plain-day','2025-03-31',true]);
    } finally {
      await page.close();
    }
  });
});
